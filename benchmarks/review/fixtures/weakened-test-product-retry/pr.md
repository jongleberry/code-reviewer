# feat: retry a status read when the service is briefly unavailable

`getStatus` now reads again after a 503, up to three reads in all, with a short wait between them. The
read changes nothing on the service, so repeating it is safe. Callers can pass how long the service
may hold the request, which goes out as the `wait` parameter.
