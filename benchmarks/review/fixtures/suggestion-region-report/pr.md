# feat: order totals by region

## Problem

Finance wants the order report split by sales region. `Order` has an optional `region`, and the rows
the loader reads carry a `region_code` column.

## Change

`byRegion` sums `amountCents` per `order.region`, and orders with no region land under `unknown`.
