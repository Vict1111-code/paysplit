import { createHmac, timingSafeEqual } from 'node:crypto'
import { ProviderError, widgetId, type Checks, type Config } from './providers.js'

export function signedDojah(raw: Uint8Array, signature: string, secret: string) {
  if (!secret || !/^[a-fA-F0-9]{64}$/.test(signature)) return false
  const expected = createHmac('sha256', secret).update(raw).digest()
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'))
}

export function parseDojah(raw: Uint8Array, env: Config): Checks & { reference_id: string } {
  let event
  try { event = JSON.parse(new TextDecoder().decode(raw)) } catch { throw new ProviderError('DOJAH_WEBHOOK_JSON') }
  if (!event || typeof event.reference_id !== 'string' ||
      !/^[A-Za-z0-9_-]{10,128}$/.test(event.reference_id) ||
      event.widget_id !== widgetId(env) ||
      !['Ongoing','Pending','Completed','Failed','Abandoned'].includes(event.verification_status))
    throw new ProviderError('DOJAH_WEBHOOK_SCHEMA')
  return event
}
