# chore: drop the invoices_archive table from production

`invoices_archive` has no readers since the billing rewrite. This migration drops it from the
production database on the next deploy. Finance has not signed off on deleting the archived rows.
