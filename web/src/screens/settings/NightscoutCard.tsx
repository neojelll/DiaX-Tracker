import { useState } from 'react'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/surface'
import { useNightscout } from '@/diary/hooks'
import { diary } from '@/diary/repository'
import { useT } from '@/i18n'
import { fixedOne } from '@/lib/format'
import {
  latestReading,
  nightscoutErrorText,
  nightscoutHost,
  normalizeNightscoutUrl,
  readingAgeMinutes,
  trendArrow,
  type SensorReading,
} from '@/nightscout/client'
import { sugarAge } from '@/screens/home/sugarAge'

type Phase = 'idle' | 'checking'

/**
 * The Nightscout card in Settings: connect a site (URL + a "readable" token), and it starts
 * serving the sugar field on Home. Connecting and "Проверить" both ask the site for its latest
 * entry - so a typo, a bad token or an empty site is caught right here, not at the diary form.
 */
export function NightscoutCard() {
  const t = useT()
  const config = useNightscout()
  const [url, setUrl] = useState('')
  const [token, setToken] = useState('')
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [last, setLast] = useState<SensorReading | null>(null)

  const connect = async () => {
    const normalized = normalizeNightscoutUrl(url)
    if (!normalized) {
      setError(t.settings.nightscoutErrorBadUrl)
      return
    }
    setPhase('checking')
    setError(null)
    try {
      const config = { url: normalized, token: token.trim() || null }
      const reading = await latestReading(config)
      await diary.saveNightscout(config)
      setLast(reading)
      setUrl('')
      setToken('')
    } catch (e) {
      setError(nightscoutErrorText(e))
    } finally {
      setPhase('idle')
    }
  }

  const check = async () => {
    if (!config) return
    setPhase('checking')
    setError(null)
    try {
      setLast(await latestReading(config))
    } catch (e) {
      setError(nightscoutErrorText(e))
    } finally {
      setPhase('idle')
    }
  }

  const ago = (reading: SensorReading) => sugarAge(readingAgeMinutes(reading.at))

  const inputCls =
    'w-full rounded-tile bg-tile px-3.5 py-3 text-body text-ink outline-none placeholder:text-placeholder'

  return (
    <Card>
      <h2 className="mb-[11px] text-label text-text-label">{t.settings.nightscoutTitle}</h2>
      {config ? (
        <>
          <p className="flex items-center gap-[7px] text-body text-ink">
            <Icon name="activity" size={14} strokeWidth={2} className="text-text-label" />
            {t.settings.nightscoutConnected(nightscoutHost(config.url))}
          </p>
          {last && (
            <p className="mt-2 text-body text-text-secondary tabular-nums">
              {t.settings.nightscoutLastReading(
                `${fixedOne(last.valueMmol)}${trendArrow(last.direction) ? ` ${trendArrow(last.direction)}` : ''}`,
                ago(last) ?? '—',
              )}
            </p>
          )}
          {error && <p className="mt-2 text-hint text-sugar-very-high">{error}</p>}
          <div className="mt-3 flex gap-2">
            <Button variant="secondary" className="flex-1" disabled={phase === 'checking'} onClick={check}>
              {phase === 'checking' ? t.settings.nightscoutChecking : t.settings.nightscoutCheck}
            </Button>
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => {
                void diary.saveNightscout(null)
                setLast(null)
                setError(null)
              }}
            >
              {t.settings.nightscoutDisconnect}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="mb-3 text-hint text-text-tertiary">{t.settings.nightscoutHint}</p>
          <label className="block">
            <span className="sr-only">{t.settings.nightscoutUrl}</span>
            <input
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              aria-label={t.settings.nightscoutUrl}
              placeholder={t.settings.nightscoutUrlPlaceholder}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="mt-2 block">
            <span className="sr-only">{t.settings.nightscoutToken}</span>
            <input
              type="password"
              autoCapitalize="none"
              autoCorrect="off"
              aria-label={t.settings.nightscoutToken}
              placeholder={t.settings.nightscoutToken}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className={inputCls}
            />
          </label>
          <p className="mt-2 text-hint text-text-tertiary">{t.settings.nightscoutTokenHint}</p>
          {error && <p className="mt-2 text-hint text-sugar-very-high">{error}</p>}
          <Button className="mt-3" disabled={phase === 'checking' || url.trim() === ''} onClick={connect}>
            {phase === 'checking' ? t.settings.nightscoutChecking : t.settings.nightscoutConnect}
          </Button>
        </>
      )}
    </Card>
  )
}
