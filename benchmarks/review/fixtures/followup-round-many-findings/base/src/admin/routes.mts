import { listUsers } from './list.mts'

export const adminRoutes = [{ method: 'GET', path: '/users', handler: listUsers }]
