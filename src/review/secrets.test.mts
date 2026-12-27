import { expect, it } from 'vitest'

import { checkSecrets, maskSecrets, PossibleSecret } from './secrets.mts'

const header = '-----BEGIN ' + 'PRIVATE KEY-----'
const footer = '-----END PRIVATE KEY-----'
const line = 'ABcd12+/'.repeat(8)
const mask = '[REDACTED]'

const embedded = 'AKIA' + '0123456789ABCDEF'

it.each([
  [
    'key containing a credential',
    [header, embedded + 'A'.repeat(44), line, footer].join('\n'),
    mask,
  ],
  ['complete key', [header, line, 'YWJj', footer, 'Details'].join('\n'), mask + '\nDetails'],
  ['MIME wrapping', [header, 'A'.repeat(76), 'YQ==', footer].join('\n'), mask],
  ['rewrapped key', [header, 'B'.repeat(48), 'YWJj', footer].join('\n'), mask],
  ['unwrapped key', [header, line.repeat(3), footer].join('\n'), mask],
  ['truncated key', [header, line, line, 'Warning'].join('\n'), mask + '\nWarning'],
  ['padded tail', [header, line, 'YQ==', 'Details'].join('\r\n'), mask + '\r\nDetails'],
  ['header only', header, mask],
  ['prose', header + '\nRead this first.', mask + '\nRead this first.'],
  ['single word', header + '\nWarning', mask + '\nWarning'],
  ['another word', header + '\nDetails', mask + '\nDetails'],
  ['blank line', header + '\n\n' + line, mask + '\n\n' + line],
  ['non-base64 line', header + '\n' + 'a-'.repeat(32), mask + '\n' + 'a-'.repeat(32)],
  ['inline key data', header + ' ' + line + ' follows', mask + ' follows'],
  [
    'inline tokens',
    'See ghp_' + 'x'.repeat(36) + ' and AKIA' + 'Z'.repeat(16),
    'See ' + mask + ' and ' + mask,
  ],
])('masks only the secret in %s', (_, input, expected) => {
  expect(maskSecrets(input)).toBe(expected)
  expect(() => checkSecrets(input)).toThrow(PossibleSecret)
  expect(() => checkSecrets(expected)).not.toThrow()
})

const apiKey = 'sk-' + 'proj-' + 'a1'.repeat(12)
const stripeKey = 'sk_' + 'live_' + 'a1'.repeat(8)
it.each([
  ['file name', 'src/__tests__/task-weekly-report-builder.test.mts'],
  ['identifier', 'task_test_waits_for_the_queue'],
])('keeps a word that ends like a key prefix in a %s', (_, input) => {
  expect(maskSecrets(input)).toBe(input)
})

it.each(['', 'use ', '"', '=', '/', 'key_'])('masks a key after %j', (before) => {
  expect(maskSecrets(before + apiKey)).toBe(before + mask)
  expect(maskSecrets(before + stripeKey)).toBe(before + mask)
})

const link = 'https://github.com/jongleberry/no-mistakes'
it.each([
  ['file link', `[guide](${link}/blob/main/CONTRIBUTING.md#L12)`],
  ['run link', `${link}/actions/runs/17349825067/job/48213975601#step:4:12`],
  ['file path', 'src/Widgets/PaymentFlow/QuickExport-V2/BuildSummary.ts:12'],
  ['translation key', 'tryChangingYourSearchOrPickTop10Filters_54f7b4c2'],
  ['unlabelled random identifier', 'aB2cD3eF4gH5iJ6kL7mN8oP9qR0sT1uV2wX3yZ'],
])('keeps a %s', (_, input) => {
  expect(maskSecrets(input)).toBe(input)
})

it('masks a credential inside a path or link', () => {
  const token = 'ghp_' + 'x'.repeat(36)
  expect(maskSecrets(`src/${token}`)).toBe(`src/${mask}`)
  expect(maskSecrets(`${link}/blob/main/${token}`)).toBe(`${link}/blob/main/${mask}`)
})
