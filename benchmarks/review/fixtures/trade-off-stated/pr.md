# ci: build once and share the output with the test shards

Each of the four test shards rebuilt the project, about three minutes each. The build now runs in
its own job and the shards download its output.

Trade-off: the build job runs before the shards instead of beside them, so the wall time of a pull
request's CI grows by about the time of one artifact upload and download (roughly 30 seconds). In
return the total CI runner time drops by about eight minutes per run, because three of the four
builds are gone. We accept slower feedback for lower cost, since the queue of runners is the
bottleneck on busy days.
