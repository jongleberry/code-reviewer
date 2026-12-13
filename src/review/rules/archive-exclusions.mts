// Anchor directory filters so source modules such as src/edge_index/build survive.
const excludedDirectories = [
  'build',
  'dist',
  'target',
  'out',
  'coverage',
  'node_modules',
  'vendor',
  'third_party',
  'fixtures',
  '__fixtures__',
  'test-cases',
  'snapshots',
  '__snapshots__',
  'tests/common/snapshots',
]
const binaryPatterns = [
  '*.exe',
  '*.dll',
  '*.so',
  '*.dylib',
  '*.wasm',
  '*.bin',
  '*.jar',
  '*.zip',
  '*.gz',
  '*.png',
  '*.jpg',
  '*.pdf',
  '*.mp4',
]

export const exclusions = [
  ...['', 'packages/*/', 'crates/*/', 'apps/*/'].flatMap((root) =>
    excludedDirectories.map((dir) => `:(exclude,glob,top)${root}${dir}/**`),
  ),
  ...binaryPatterns.map((pattern) => ':(exclude,glob,top)**/' + pattern),
]
