# perf: stop reading the whole folder tree for one page

`GET /folders/:id/tree` walked every folder below the one asked for and sorted them all before it
applied its limit, so a large tree was slow to open. It now reads one level at a time, nearest first,
and stops when it has enough folders or reaches 12 levels. The order changes from id order to nearest
level first, which the folder view already expects.

One bounded recursive statement was tried first: the same walk with a depth cap of 12, a running row
count carried from level to level to stop it, and a limit of 200. On a copy of production (4.1 million
folders, the widest tree 310,000), 50 runs each, with the network time of every trip included:

| Tree         | One bounded statement, p50 / p95 | Level by level, p50 / p95 | Queries, level by level |
| ------------ | -------------------------------- | ------------------------- | ----------------------- |
| Widest       | 212 ms / 260 ms                  | 9 ms / 12 ms              | 2                       |
| Deepest (12) | 31 ms / 38 ms                    | 14 ms / 17 ms             | 12                      |
| Typical      | 11 ms / 13 ms                    | 4 ms / 5 ms               | 3                       |

The planner cannot estimate the width of a level inside the recursion and reads `folders` with a hash
join there. Raising the statistics target and planning per call did not change the plan.
