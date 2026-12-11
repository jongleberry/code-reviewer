export async function chargeCard(gateway, invoice, cardToken) {
  if (invoice.status !== 'open') throw new Error('only an open invoice can be charged')
  const result = await gateway.charge({
    amount: invoice.total,
    currency: invoice.currency,
    source: cardToken,
  })
  if (!result.ok) return { ...invoice, lastError: result.error }
  return { ...invoice, status: 'paid', chargeId: result.id }
}
