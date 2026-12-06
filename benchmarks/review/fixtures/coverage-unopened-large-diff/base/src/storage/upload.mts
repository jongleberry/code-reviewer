import { logger } from '../logger.mts'

export type UploadRules = { maxBytes: number; types: readonly string[] }

export const IMAGE_RULES: UploadRules = {
  maxBytes: 5 * 1024 * 1024,
  types: ['image/png', 'image/jpeg', 'image/webp'],
}

export type UploadCheck = { ok: true } | { ok: false; reason: string }

export function checkUpload(
  file: { size: number; type: string; name: string },
  rules: UploadRules,
): UploadCheck {
  if (file.size === 0) return { ok: false, reason: 'the file is empty' }
  if (file.size > rules.maxBytes) {
    logger.info('upload too large', { size: file.size, max: rules.maxBytes })
    return { ok: false, reason: `the file is larger than ${rules.maxBytes} bytes` }
  }
  if (!rules.types.includes(file.type))
    return { ok: false, reason: `${file.type || 'unknown'} is not allowed` }
  return { ok: true }
}

export function safeName(name: string): string {
  const base = name.split(/[\\/]/u).pop() ?? ''
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/gu, '-').replace(/^\.+/u, '')
  return cleaned === '' ? 'upload' : cleaned.slice(0, 100)
}

export function sniffType(bytes: Uint8Array): string | undefined {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg'
  return bytes[8] === 0x57 && bytes[9] === 0x45 ? 'image/webp' : undefined
}
