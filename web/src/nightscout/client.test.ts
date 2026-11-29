import { describe, expect, it } from 'vitest'
import {
  latestReading,
  NightscoutError,
  nightscoutHost,
  normalizeNightscoutUrl,
  trendArrow,
  type NightscoutConfig,
} from '@/nightscout/client'

const CONFIG: NightscoutConfig = { url: 'https://ns.example.com', token: null }

const jsonResponse = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })

const fetchWith = (body: unknown, status = 200): typeof fetch =>
  (() => Promise.resolve(jsonResponse(body, status))) as unknown as typeof fetch

describe('normalizeNightscoutUrl', () => {
  it('adds https:// when the scheme is missing and drops the trailing slash', () => {
    expect(normalizeNightscoutUrl('mysite.example.com/')).toBe('https://mysite.example.com')
  })

  it('keeps the scheme and a path', () => {
    expect(normalizeNightscoutUrl('https://mysite.example.com/ns/')).toBe('https://mysite.example.com/ns')
  })

  it('keeps http for local installs', () => {
    expect(normalizeNightscoutUrl('http://192.168.1.10:1337')).toBe('http://192.168.1.10:1337')
  })

  it('rejects junk and non-http schemes', () => {
    expect(normalizeNightscoutUrl('')).toBeNull()
    expect(normalizeNightscoutUrl('   ')).toBeNull()
    expect(normalizeNightscoutUrl('ftp://mysite.example.com')).toBeNull()
  })
})

describe('latestReading', () => {
  it('reads the newest entry, mg/dL → mmol/L with one decimal', async () => {
    const reading = await latestReading(
      CONFIG,
      fetchWith([{ sgv: 117, date: 1730000000000, direction: 'Flat' }]),
    )
    expect(reading.valueMmol).toBe(6.5)
    expect(reading.at).toEqual(new Date(1730000000000))
    expect(reading.direction).toBe('Flat')
  })

  it('sends the token in the query string', async () => {
    let called = ''
    const fetchFn = (async (url: string) => {
      called = url
      return jsonResponse([{ sgv: 90, date: 1 }])
    }) as unknown as typeof fetch
    await latestReading({ url: 'https://ns.example.com', token: 'tok-123 abc' }, fetchFn)
    expect(called).toBe('https://ns.example.com/api/v1/entries.json?count=1&token=tok-123%20abc')
  })

  it('omits the token when there is none', async () => {
    let called = ''
    const fetchFn = (async (url: string) => {
      called = url
      return jsonResponse([{ sgv: 90, date: 1 }])
    }) as unknown as typeof fetch
    await latestReading(CONFIG, fetchFn)
    expect(called).toBe('https://ns.example.com/api/v1/entries.json?count=1')
  })

  it('maps 401/403 to auth', async () => {
    for (const status of [401, 403]) {
      const error = await latestReading(CONFIG, fetchWith({}, status)).catch((e) => e)
      expect(error).toBeInstanceOf(NightscoutError)
      expect((error as NightscoutError).kind).toBe('auth')
    }
  })

  it('maps other statuses to http with the code', async () => {
    const error = await latestReading(CONFIG, fetchWith({}, 502)).catch((e) => e)
    expect((error as NightscoutError).kind).toBe('http')
    expect((error as NightscoutError).status).toBe(502)
  })

  it('maps a failed request to network', async () => {
    const fetchFn = (() => Promise.reject(new TypeError('failed to fetch'))) as unknown as typeof fetch
    const error = await latestReading(CONFIG, fetchFn).catch((e) => e)
    expect((error as NightscoutError).kind).toBe('network')
  })

  it('maps an empty list to empty and junk to badData', async () => {
    const empty = await latestReading(CONFIG, fetchWith([])).catch((e) => e)
    expect((empty as NightscoutError).kind).toBe('empty')
    const junk = await latestReading(CONFIG, fetchWith([{ foo: 'bar' }])).catch((e) => e)
    expect((junk as NightscoutError).kind).toBe('badData')
  })
})

describe('trendArrow', () => {
  it('maps Nightscout directions', () => {
    expect(trendArrow('DoubleUp')).toBe('⇈')
    expect(trendArrow('Flat')).toBe('→')
    expect(trendArrow('FortyFiveDown')).toBe('↘')
    expect(trendArrow(null)).toBe('')
    expect(trendArrow('NOT_COMPUTABLE')).toBe('')
  })
})

describe('nightscoutHost', () => {
  it('strips the scheme for display', () => {
    expect(nightscoutHost('https://mysite.example.com/ns')).toBe('mysite.example.com/ns')
  })
})

describe('latestReading retries', () => {
  it('a transient failure is retried once and recovers', async () => {
    let calls = 0
    const fetchFn = (() => {
      calls++
      return calls === 1
        ? Promise.reject(new TypeError('cold start'))
        : Promise.resolve(jsonResponse([{ sgv: 108, date: 1 }]))
    }) as unknown as typeof fetch
    const reading = await latestReading(CONFIG, fetchFn)
    expect(reading.valueMmol).toBe(6)
    expect(calls).toBe(2)
  })

  it('a 5xx is retried once, a 4xx is not', async () => {
    let calls500 = 0
    const fetch500 = (() => {
      calls500++
      return Promise.resolve(jsonResponse({}, 500))
    }) as unknown as typeof fetch
    await latestReading(CONFIG, fetch500).catch(() => {})
    expect(calls500).toBe(2)

    let calls401 = 0
    const fetch401 = (() => {
      calls401++
      return Promise.resolve(jsonResponse({}, 401))
    }) as unknown as typeof fetch
    const error = await latestReading(CONFIG, fetch401).catch((e) => e)
    expect((error as NightscoutError).kind).toBe('auth')
    expect(calls401).toBe(1)
  })

  it('asks for an uncached response', async () => {
    let init: RequestInit | undefined
    const fetchFn = ((_url: string, i?: RequestInit) => {
      init = i
      return Promise.resolve(jsonResponse([{ sgv: 90, date: 1 }]))
    }) as unknown as typeof fetch
    await latestReading(CONFIG, fetchFn)
    expect(init?.cache).toBe('no-store')
  })
})
