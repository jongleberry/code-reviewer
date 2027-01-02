# fix: purge expired sessions in batches

The nightly purge deleted every expired session in one statement and held its row locks until the end.
It now deletes up to 1,000 at a time, each batch committed by itself, and at most 500 batches a night.
It returns how many it deleted.
