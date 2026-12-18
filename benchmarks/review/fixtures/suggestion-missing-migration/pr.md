# feat: load the sales region with each order

## Problem

The regional report needs each order's sales region, and the loader does not read it.

## Change

`ORDERS_SQL` now selects `region_code` beside the id and amount.
