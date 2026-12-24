/** One added file's patch of `bytes` bytes, give or take a line. */
export function patchOf(path: string, bytes: number): string {
  const header = `diff --git a/${path} b/${path}\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1 @@\n`
  return `${header}+${'x'.repeat(Math.max(1, bytes - header.length - 2))}\n`
}
