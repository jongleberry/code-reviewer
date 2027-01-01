# perf: stop reading the whole folder tree for one page

`GET /folders/:id/tree` walked every folder below the one asked for and sorted them all before it
applied its limit, so a large tree was slow to open. It now reads one level at a time, nearest first,
and stops when it has enough folders or reaches 12 levels. The order changes from id order to nearest
level first, which the folder view already expects. Each level is one indexed query.
