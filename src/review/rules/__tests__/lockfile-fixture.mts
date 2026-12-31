export const platformNames = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => prefix + '-' + index)

/** pnpm's own environment lockfile, the first document when a project pins its package manager. */
export function envDocument(version: string) {
  return `---
lockfileVersion: '9.0'
importers:
  .:
    packageManagerDependencies:
      pnpm: {specifier: ${version}, version: ${version}}
packages:
  pnpm@${version}: {}
snapshots:
  pnpm@${version}: {}
`
}

/** A project lockfile; `platform.name`'s builds take its version. */
export function projectDocument(
  dependencies: Record<string, string>,
  platform?: { name: string; builds: string[] },
) {
  const entries = Object.entries(dependencies)
  const version = platform ? (dependencies[platform.name] as string) : ''
  return (
    JSON.stringify({
      lockfileVersion: '9.0',
      importers: {
        '.': {
          dependencies: Object.fromEntries(
            entries.map(([name, item]) => [name, { version: item }]),
          ),
        },
      },
      packages: Object.fromEntries([
        ...entries.map(([name, item]) => [name + '@' + item, {}]),
        ...(platform?.builds ?? []).map((name) => [name + '@' + version, { os: ['linux'] }]),
      ]),
      snapshots: platform && {
        [platform.name + '@' + version]: {
          optionalDependencies: Object.fromEntries(platform.builds.map((name) => [name, version])),
        },
      },
    }).replace(/^/u, '---\n') + '\n'
  )
}
