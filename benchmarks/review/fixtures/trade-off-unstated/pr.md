# ci: build once and share the output with the test shards

Each of the four test shards rebuilt the project. The build now runs in its own job and the shards
download its output.
