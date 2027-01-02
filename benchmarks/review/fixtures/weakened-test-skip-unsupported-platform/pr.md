# ci: run the tests on Windows too

CI now runs on Windows as well as Linux. Windows files have no executable bit, and Git for Windows runs a hook without one, so the test of that bit is skipped there. It still runs on Linux, and the test of the script's text runs on both.
