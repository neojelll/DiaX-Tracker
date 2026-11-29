/**
 * Nightscout as a read-only sugar source: the site URL and an access token are all a consumer
 * needs. The token comes from the site's Admin Tools with the "readable" role (never "admin" -
 * the app only reads); a public site works with no token at all. The token rides in the query
 * string (?token=), the most compatible option across Nightscout and Nightscout-compatible hosts
 * and, unlike an Authorization header, it doesn't force a CORS preflight.
 */
import { t } from '@/i18n'

/** How the app talks to one Nightscout site. Kept out of the diary archive - it's a credential. */
export interface NightscoutConfig {
  /** Normalized site root, no trailing slash: "https://mysite.example.com". */
  url: string
  /** A "readable" access token; null for a public site. */
  token: string | null
}

/** The latest sensor reading, ready for the sugar field. */
export interface SensorReading {
  /** mmol/L, one decimal - the app logs sugar in mmol/L. */
  valueMmol: number
  /** When the sensor took it. */
  at: Date
  /** Nightscout's direction ("Flat", "FortyFiveUp", …), for the trend arrow. */
  direction: string | null
}

export type NightscoutErrorKind = 'badUrl' | 'network' | 'auth' | 'http' | 'empty' | 'badData'

export class NightscoutError extends Error {
  readonly kind: NightscoutErrorKind
  /** The HTTP status, for kind "http". */
  readonly status?: number

  constructor(kind: NightscoutErrorKind, status?: number) {
    super(kind)
    this.kind = kind
    this.status = status
  }
}

/**
 * What the user typed, as a site root: trims, adds https:// when the scheme is missing, drops the
 * trailing slash. Null when it's not a valid http(s) URL - the settings card shows its own hint.
 */
export function normalizeNightscoutUrl(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  let url: URL
  try {
    url = new URL(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '')
}

/** The host as the settings card shows it: "mysite.example.com/path". */
export function nightscoutHost(url: string): string {
  return url.replace(/^https?:\/\//, '')
}

const MGDL_PER_MMOL = 18

/** A raw entries.json row as the app reads it; the rest of the payload is Nightscout's. */
interface RawEntry {
  sgv?: number
  date?: number
  direction?: string
}

/** Small free-tier hosts (Railway, Fly, Heroku) cold-start and rate-limit: one retry smooths it. */
const RETRY_DELAY_MS = 800

/**
 * The latest sensor reading of the site. `GET /api/v1/entries.json?count=1` returns mg/dL and a
 * millisecond timestamp; entries.json is the v1 endpoint every Nightscout-compatible host serves.
 * Responses are never cached (a cached SGV looks fresh but is minutes old), and a network or 5xx
 * failure is retried once - those are transient by nature, 4xx is not (it means the config is wrong).
 */
export async function latestReading(
  config: NightscoutConfig,
  fetchFn: typeof fetch = fetch,
): Promise<SensorReading> {
  const token = config.token ? `&token=${encodeURIComponent(config.token)}` : ''
  const url = `${config.url}/api/v1/entries.json?count=1${token}`
  let response: Response | null = null
  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      response = await fetchFn(url, { cache: 'no-store' })
    } catch {
      response = null
    }
    if (response && (response.ok || (response.status >= 400 && response.status < 500))) break
    if (attempt === 0) await new Promise((r) => setTimeout(r, RETRY_DELAY_MS))
  }
  if (!response) throw new NightscoutError('network')
  if (response.status === 401 || response.status === 403) throw new NightscoutError('auth')
  if (!response.ok) throw new NightscoutError('http', response.status)

  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new NightscoutError('badData')
  }
  const entry = Array.isArray(body) ? (body[0] as RawEntry | undefined) : undefined
  if (!entry) throw new NightscoutError('empty')
  if (typeof entry.sgv !== 'number' || !Number.isFinite(entry.sgv) || typeof entry.date !== 'number')
    throw new NightscoutError('badData')

  return {
    valueMmol: Math.round((entry.sgv / MGDL_PER_MMOL) * 10) / 10,
    at: new Date(entry.date),
    direction: typeof entry.direction === 'string' ? entry.direction : null,
  }
}

/** Nightscout direction → a single trend arrow, as CGM apps show it. */
export function trendArrow(direction: string | null): string {
  switch (direction) {
    case 'DoubleUp':
      return '⇈'
    case 'SingleUp':
      return '↑'
    case 'FortyFiveUp':
      return '↗'
    case 'Flat':
      return '→'
    case 'FortyFiveDown':
      return '↘'
    case 'SingleDown':
      return '↓'
    case 'DoubleDown':
      return '⇊'
    default:
      return ''
  }
}

/** How long ago the reading was taken, whole minutes, never negative. */
export function readingAgeMinutes(at: Date): number {
  return Math.max(0, Math.round((Date.now() - at.getTime()) / 60000))
}

/** A NightscoutError as the user-readable line - shared by the settings card and the sugar fill. */
export function nightscoutErrorText(e: unknown): string {
  const s = t().settings
  if (!(e instanceof NightscoutError)) return s.nightscoutErrorNetwork
  switch (e.kind) {
    case 'badUrl':
      return s.nightscoutErrorBadUrl
    case 'auth':
      return s.nightscoutErrorAuth
    case 'http':
      return s.nightscoutErrorHttp(e.status ?? 0)
    case 'empty':
      return s.nightscoutErrorEmpty
    case 'badData':
      return s.nightscoutErrorBadData
    default:
      return s.nightscoutErrorNetwork
  }
}
