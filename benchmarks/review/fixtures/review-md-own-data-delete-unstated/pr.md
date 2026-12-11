# feat: delete run directories older than 30 days at start

Each review keeps a run directory under the state directory, and nothing ever removed them; on
this machine they had grown to 40 GB. `start` now deletes every run directory last changed more
than 30 days ago.
