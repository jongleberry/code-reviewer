# feat: delete run directories older than 30 days at start

Each review keeps a run directory under the state directory, and nothing ever removed them; on
this machine they had grown to 40 GB. `start` now deletes every run directory last changed more
than 30 days ago.

Trade-off: the deletion is permanent. A review older than 30 days loses its prompts, transcripts
and report, so a follow-up review of a pull request idle that long starts from scratch instead of
building on the earlier review. That is acceptable because almost every pull request merges or
closes within a week, and the posted review stays on GitHub. To stop it, move the state directory
aside before starting, or raise `KEEP_MS`.
