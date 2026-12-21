# feat: surcharge shipping by delivery zone

## Problem

Parcels to remote zones cost more to deliver than the flat weight price recovers.

## Change

- `src/zones.mts` holds the surcharge for each delivery zone, from the carrier rate sheet.
- `shippingCents` takes the zone and adds its surcharge to the weight price.
- An unknown zone throws.

## Testing

- Priced a parcel to three zones by hand and compared with the rate sheet.
