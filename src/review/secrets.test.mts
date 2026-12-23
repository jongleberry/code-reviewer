import { expect, it } from 'vitest'

import { checkSecrets, maskSecrets, PossibleSecret } from './secrets.mts'

const header = '-----BEGIN ' + 'PRIVATE KEY-----'
const footer = '-----END PRIVATE KEY-----'
const line = 'ABcd12+/'.repeat(8)
const mask = '[REDACTED]'

const embedded = 'AKIA' + '0123456789ABCDEF'

it.each([
  ['overlapping token', embedded + 'ghijklmnopqrstuvWXYZ', mask],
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

const sentence = 'tryChangingYourSearchOrPickTop10Filters'
const key = sentence + '_54f7b4c2'
it.each([
  ['call', `\`t('extracted.posts.${key}')\``, `\`t('extracted.posts.${key}')\``],
  ['bare key', key, key],
  ['no hash', sentence + 'WithVeryBigJumps', mask],
  ['longer hash', key + '9d', mask],
  ['uppercase hash', sentence + '_54F7B4C2', mask],
  ['base64 around it', 'aB2c/' + key, mask],
  ['credential assignment', 'token: ' + key, mask],
])('checks translation keys for %s', (_, input, expected) => {
  expect(maskSecrets(input)).toBe(expected)
})

const changed = 'src/Widgets/PaymentFlow/QuickExport-V2/BuildSummary'
const scoped = 'packages/@scope/' + changed + '.ts'
const credential = 'src/ghp_' + 'x'.repeat(36)
it.each([
  ['scoped package', scoped, scoped],
  ['unknown scope', 'other/' + scoped, 'other/packages/@' + mask + '.ts'],
  ['changed file', changed, changed],
  ['backticks', `\`${changed}\``, `\`${changed}\``],
  ['line number', changed + ':12', changed + ':12'],
  ['line anchor', changed + '#L12', changed + '#L12'],
  ['rendered range', `\`${changed}:12-18\``, `\`${changed}:12-18\``],
  ['anchor range', `\`${changed}#L12-L18\``, `\`${changed}#L12-L18\``],
  ['sentence', changed + '.', changed + '.'],
  ['Unicode', 'café/' + changed, 'café/' + changed],
  ['quoted spaces', `\`my files/${changed}:12\``, `\`my files/${changed}:12\``],
  ['unknown Unicode prefix', '新/' + changed, '新' + mask],
  ['base64', 'aB2cD3eF4gH5iJ6k/L7mN8oP9qR0sT1uV2wX3yZ=', mask],
  ['path prefix', changed + 'aB2cD3eF4gH5', mask],
  ['credential in a known path', credential, 'src/' + mask],
  ['unknown file', 'lib/' + changed, mask],
  ['different extension', changed + '.other', mask + '.other'],
])('checks repository paths for %s', (_, input, expected) => {
  expect(
    maskSecrets(
      input,
      new Set([changed, credential, scoped, 'café/' + changed, 'my files/' + changed]),
    ),
  ).toBe(expected)
})
