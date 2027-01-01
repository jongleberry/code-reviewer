# feat(lint): flag direct calls to the wall clock outside lib/

Code outside `lib/` must take the time from a request context, not from `now()` in `lib/clock.mjs`. `scripts/check-clock.mjs` fails the build on a call to `now`. It follows renamed imports, re-exports and `export *`. A name it cannot trace, such as one built by a call, is not reported.
