const toRegExp = (glob) =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*/g, '\u0000')
      .replace(/\*/g, '[^/]*')
      .replace(/\u0000/g, '.*')}$`,
  )

const matches = (rule, { role, path }) =>
  (rule.roles.includes('*') || rule.roles.includes(role)) &&
  rule.paths.some((glob) => toRegExp(glob).test(path))

/**
 * The decision for one request. Deny wins: any matching deny rule denies. Otherwise any matching
 * allow rule allows. A request no rule matches is denied.
 */
export function evaluate(rules, request) {
  const matching = rules.filter((rule) => matches(rule, request))
  if (matching.some((rule) => rule.effect === 'deny')) return 'deny'
  if (matching.some((rule) => rule.effect === 'allow')) return 'allow'
  return 'deny'
}
