# Printer

- The printer accepts one TCP connection at a time. It refuses a second one until the first closes. This is how its firmware works, and no setting changes it.
- The app connects once, when it starts, and sends every command over that connection.
- `pnpm vitest run --config vitest.device.config.ts` tests the printer on the test bench.
