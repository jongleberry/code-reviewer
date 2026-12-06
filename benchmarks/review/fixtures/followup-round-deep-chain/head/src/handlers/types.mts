export type Request = {
  method: string
  path: string
  query: string
  auth: { tenantId: string; region: string }
}
export type Handler = (request: Request) => string
export type RouteOptions = { cache: 'none' | 'shared' }
