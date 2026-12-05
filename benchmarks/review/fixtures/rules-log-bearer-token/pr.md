# feat: log each outbound billing request

Adds a debug log line to `callBilling` so a failed request can be traced from the logs: it records the
method, the URL, the status and the request headers. No behavior change otherwise.
