export type TestTrace = {
  test: string
  fixtures: string[]
  /** The run saw a module other than the test file read a fixture, or a read that bypassed the loader. */
  otherReads: boolean
}

/** Every test whose run read the changed fixture file. */
export function selectTests(changedFixture: string, traces: TestTrace[]): string[] {
  return traces.filter((trace) => trace.fixtures.includes(changedFixture)).map((t) => t.test)
}
