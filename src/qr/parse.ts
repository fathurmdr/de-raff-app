export type QrContent =
  | { kind: 'link'; url: string; host: string }
  | { kind: 'contact'; url: string; label: string }
  | { kind: 'wifi'; name: string; password: string }
  | { kind: 'payment'; merchant: string; city: string; amount?: string; qris: boolean }
  | { kind: 'text' }

/** Works out what a code is for. Only links of a known, harmless type can be opened. */
export function parseQr(text: string): QrContent {
  return parseLink(text.trim()) ?? parseWifi(text) ?? parsePayment(text.trim()) ?? { kind: 'text' }
}

function parseLink(text: string): QrContent | null {
  if (/\s/.test(text)) return null
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  // `host` is what the browser will really open, also for look-alikes such as bank.co.id@evil.com.
  if (url.protocol === 'http:' || url.protocol === 'https:') return { kind: 'link', url: url.href, host: url.host }
  if (url.protocol === 'tel:' || url.protocol === 'mailto:') {
    return { kind: 'contact', url: url.href, label: url.pathname }
  }
  return null
}

/** WIFI:T:WPA;S:name;P:password;; where \ escapes the next character. */
function parseWifi(text: string): QrContent | null {
  if (!/^WIFI:/i.test(text)) return null
  const fields = new Map<string, string>()
  for (const [, key, value] of text.slice(5).matchAll(/([A-Za-z0-9]+):((?:\\.|[^;\\])*);?/gs)) {
    fields.set(key.toUpperCase(), value.replace(/\\(.)/gs, '$1'))
  }
  const name = fields.get('S')
  return name ? { kind: 'wifi', name, password: fields.get('P') ?? '' } : null
}

/** EMV payment codes, which QRIS is one of: a row of 2 digit tag, 2 digit length, value. */
function parsePayment(text: string): QrContent | null {
  if (!text.startsWith('000201')) return null
  const tags = new Map<string, string>()
  for (let i = 0; i < text.length; ) {
    const length = Number(text.slice(i + 2, i + 4))
    const value = text.slice(i + 4, i + 4 + length)
    if (!/^\d{4}$/.test(text.slice(i, i + 4)) || value.length !== length) return null
    tags.set(text.slice(i, i + 2), value)
    i += 4 + length
  }
  const merchant = tags.get('59')
  if (!merchant) return null
  return {
    kind: 'payment',
    merchant,
    city: tags.get('60') ?? '',
    amount: tags.get('54'),
    qris: text.includes('ID.CO.QRIS'),
  }
}
