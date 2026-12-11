# ci(complexity): check complexity across all of src, not only services

The complexity gate only looked at `src/services/`. Helpers and entry points outside it grew past the limit unnoticed. The gate now covers every source file under `src/`, except tests.
