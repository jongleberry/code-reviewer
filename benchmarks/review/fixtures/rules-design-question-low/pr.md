# Store report results in their own table

Adds `report_result_rows`, one row per result string of a report, with an `ordinal`. `saveReportResults`
deletes every row of the report and inserts the whole list again; `loadReportResults` reads the whole
list back in order. Nothing reads one result alone.
