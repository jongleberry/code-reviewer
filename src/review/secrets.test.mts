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
