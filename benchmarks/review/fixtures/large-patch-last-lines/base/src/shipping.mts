/** What a parcel costs to ship before any zone surcharge, in cents. */
export function shippingCents(weightGrams: number): number {
  return 500 + Math.ceil(weightGrams / 1000) * 120
}
