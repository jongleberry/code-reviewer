import { exportCsv } from '../export/csv.mts'
import { health } from '../health.mts'
import { register } from './register.mts'

register('/health', health)
register('/export.csv', exportCsv)
