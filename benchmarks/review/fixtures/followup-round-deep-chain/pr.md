# perf: serve the catalog from the shared cache

The catalog route is hot and rarely changes within a minute, so it now uses the `shared` cache setting instead of `none`.
Only the route's config entry changes; the cache layer and the handlers are as they were.
