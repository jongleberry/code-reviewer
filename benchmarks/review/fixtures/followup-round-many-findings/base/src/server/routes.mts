import { register } from './register.mts'
import { health } from '../health.mts'

register('/health', health)
