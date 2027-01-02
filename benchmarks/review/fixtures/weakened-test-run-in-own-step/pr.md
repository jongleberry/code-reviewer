# chore: give the export tests their own command

`pnpm test` is what people run while they edit, and it now leaves out the export tests. `pnpm test:export` runs them, and CI runs both commands in the same job, so a pull request is checked by the same tests as before.
