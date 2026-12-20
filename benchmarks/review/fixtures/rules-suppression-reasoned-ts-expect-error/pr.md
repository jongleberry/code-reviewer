# fix: reject a non-string page limit

`parseLimit` is called from untyped query strings as well as typed code. This adds a test that a
number is rejected at runtime, and makes `parseLimit` throw for one.
