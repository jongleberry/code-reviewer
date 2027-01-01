# test: cover the journal's second file

The journal starts a new file after 4,000 records, and the test wrote only 10, so nothing checked
that reading continues into the second file. The test now writes 5,000.

Each record is synced to disk before the next one, about 3.5 ms each on the CI runners, so the test
takes 17 to 19 seconds in the last 20 CI runs of this branch. Its limit goes from the 10 second
default to 60 seconds. Every other test keeps the default.
