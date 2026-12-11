-- KEYS[1]: the per-minute counter. KEYS[2]: the per-day counter.
-- ARGV[1], ARGV[2]: their limits. ARGV[3], ARGV[4]: their windows in milliseconds.
-- Checks both windows before charging either, so a rejected request uses up neither.
for i = 1, 2 do
  local used = tonumber(redis.call('GET', KEYS[i]) or '0')
  if used >= tonumber(ARGV[i]) then
    local ttl = redis.call('PTTL', KEYS[i])
    return { 0, ttl }
  end
end
for i = 1, 2 do
  local count = redis.call('INCR', KEYS[i])
  if count == 1 then
    redis.call('PEXPIRE', KEYS[i], ARGV[i + 2])
  end
end
return { 1, 0 }
