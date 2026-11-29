import { useEffect, useState } from 'react'
import { latestReading, type NightscoutConfig, type SensorReading } from '@/nightscout/client'

/**
 * Nightscout gets a new SGV about every 5 minutes; polling once a minute keeps the home tile
 * current without hammering the site. Polling pauses while the tab is hidden.
 */
export const SENSOR_POLL_MS = 60_000

export interface SensorState {
  /** The latest reading fetched; kept (stale) after a failed poll. */
  reading: SensorReading | null
  /** The last poll failed - the tile marks the value stale instead of showing a fresh error. */
  failed: boolean
}

/**
 * The connected site's sensor sugar, live: fetched on connect and then polled until disconnect or
 * unmount. A null config (no Nightscout) reads as "no sensor" - the caller falls back to the last
 * logged sugar.
 */
export function useSensorSugar(config: NightscoutConfig | null): SensorState {
  const [reading, setReading] = useState<SensorReading | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!config) {
      setReading(null)
      setFailed(false)
      return
    }
    let alive = true
    const load = async () => {
      try {
        const next = await latestReading(config)
        if (alive) {
          setReading(next)
          setFailed(false)
        }
      } catch {
        if (alive) setFailed(true)
      }
    }
    void load()
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') void load()
    }, SENSOR_POLL_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
    // The config object is rebuilt by every live-query emit; only its content matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config?.url, config?.token])

  return { reading, failed }
}
