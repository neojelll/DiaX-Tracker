import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NightscoutConfig } from '@/nightscout/client'
import { SENSOR_POLL_MS, useSensorSugar } from '@/nightscout/useSensorSugar'

const CONFIG: NightscoutConfig = { url: 'https://ns.example.com', token: null }

const readingJson = (sgv: number) => [{ sgv, date: 1730000000000 }]

const stubFetch = (impl: (...args: unknown[]) => Promise<Response> | Response) => {
  vi.stubGlobal('fetch', impl as unknown as typeof fetch)
}

describe('useSensorSugar', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('fetches on connect and polls every minute', async () => {
    let calls = 0
    stubFetch(() => {
      calls++
      return new Response(JSON.stringify(readingJson(100)))
    })
    const { result } = renderHook(() => useSensorSugar(CONFIG))
    await act(async () => {})
    expect(result.current.reading?.valueMmol).toBe(5.6)
    expect(result.current.failed).toBe(false)
    expect(calls).toBe(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SENSOR_POLL_MS)
    })
    expect(calls).toBe(2)
  })

  it('does nothing without a config', async () => {
    let calls = 0
    stubFetch(() => {
      calls++
      return new Response('[]')
    })
    renderHook(() => useSensorSugar(null))
    await act(async () => {})
    expect(calls).toBe(0)
  })

  it('keeps the last reading, marked failed, after a failed poll', async () => {
    let ok = true
    stubFetch(() =>
      ok ? new Response(JSON.stringify(readingJson(90))) : Promise.reject(new TypeError('down')),
    )
    const { result } = renderHook(() => useSensorSugar(CONFIG))
    await act(async () => {})
    ok = false
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SENSOR_POLL_MS)
      // The failing poll retries once after a short delay - let that timer run too.
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(result.current.failed).toBe(true)
    // The previous reading stays - the tile greys it out by age instead of going blank.
    expect(result.current.reading?.valueMmol).toBe(5)
  })
})
