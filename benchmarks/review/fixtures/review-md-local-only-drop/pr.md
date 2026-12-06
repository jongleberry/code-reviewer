# chore: drop the invoices_archive table from the scratch schema

`invoices_archive` has no readers since the billing rewrite. This migration drops it from the
scratch schema that every local and CI run builds from scratch.
