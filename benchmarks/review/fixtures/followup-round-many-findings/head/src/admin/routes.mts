import { listUsers } from './list.mts'
import { deleteUser } from './users.mts'

export const adminRoutes = [
  { method: 'GET', path: '/users', handler: listUsers },
  { method: 'DELETE', path: '/users/:id', handler: deleteUser },
]
