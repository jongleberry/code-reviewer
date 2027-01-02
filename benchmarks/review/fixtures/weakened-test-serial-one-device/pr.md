# test: run the printer tests one at a time

The tests in `test/device` use the real printer on the test bench, which accepts one connection at a time (see `docs/printer.md`). There were two test files, each in its own process, so the second was refused whenever the first was still connected. They now run one after the other. The app holds one connection, and the other tests still run in parallel.
