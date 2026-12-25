# Agents

- Node 24, TypeScript run directly. Tests use Vitest and live next to the code as `*.test.mts`.
- Clients cache order responses under the number in `api/version.json`. A pull request that changes
  a response type under `src/schemas/` raises that number once, in the same pull request.
- `src/money.mts` is the only file that turns cents into text. No other file divides or multiplies
  an amount by 100.
