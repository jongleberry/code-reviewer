# feat: limit invites to 5 a minute and 50 a day per user

One account sent 4,000 invites in an hour last week. `sendInvite` now admits an invite only when
both the user's per-minute and per-day windows have room. Otherwise it throws `RateLimited` with
the seconds until the full window resets.

The check and the charge are one Lua script, so concurrent requests cannot both pass, and a
request the minute window rejects does not use up the day window. Each counter's TTL is set in the
script when the key is created, so the window comes from the server's clock.

We run a single Valkey node today.
