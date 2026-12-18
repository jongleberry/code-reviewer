# chore: drop the orders_import table from staging

`orders_import` is the staging-only table the QA team loaded replayed orders into. The import tooling is gone.
This migration drops it from the staging database on the next staging deploy. Production has no `orders_import` table, and the QA team has said the replayed rows can go.
