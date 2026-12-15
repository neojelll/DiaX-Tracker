import { useState } from 'react'
import { Field } from '@/components/ui/field'
import { Sheet } from '@/components/ui/sheet'
import { formatCarbs, parseCarbs, parseNumber, portionGrams, type CarbDisplay } from '@/diary/carbs'
import { carbUnit, decimal, oneDecimal } from '@/lib/format'
import { numeric } from '@/lib/numeric'
import { t } from '@/i18n'

/**
 * The portion calculator: the carbs per 100 g from a label and the amount wanted - in the unit
 * chosen in Settings - give the grams of product to eat. What the system calculator did by hand.
 */
export function PortionCalculatorSheet({
  open,
  display,
  onClose,
}: {
  open: boolean
  display: CarbDisplay
  onClose: () => void
}) {
  const [per100, setPer100] = useState('')
  const [want, setWant] = useState('')
  const unit = carbUnit(display)
  const per100g = parseNumber(per100)
  const wantGrams = parseCarbs(want, display)
  const over100 = per100g != null && per100g > 100
  const grams = per100g != null && wantGrams != null ? portionGrams(per100g, wantGrams) : null
  // The wanted amount in the other unit, for orientation - as beside the daily goal in Settings.
  const other: CarbDisplay = { ...display, unit: display.unit === 'XE' ? 'GRAMS' : 'XE' }
  const kicker = 'text-kicker text-text-label uppercase'

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t().calculator.title}
      description={t().calculator.hint}
    >
      <p className={kicker}>{t().calculator.per100}</p>
      <Field
        className="mt-2 tabular-nums"
        inputMode="decimal"
        aria-label={t().calculator.per100}
        placeholder="0"
        value={per100}
        onChange={(e) => setPer100(numeric(e.target.value))}
      />
      {over100 && <p className="mt-1.5 text-hint text-text-tertiary">{t().calculator.over100}</p>}

      <p className={`${kicker} mt-4`}>{t().calculator.want(unit)}</p>
      <Field
        className="mt-2 tabular-nums"
        inputMode="decimal"
        aria-label={t().calculator.want(unit)}
        placeholder="0"
        value={want}
        onChange={(e) => setWant(numeric(e.target.value))}
      />
      {wantGrams != null && wantGrams > 0 && (
        <p className="mt-1.5 text-hint text-text-tertiary">
          {t().calculator.equivalent(`${decimal(formatCarbs(wantGrams, other))} ${carbUnit(other)}`)}
        </p>
      )}

      <div className="mt-3.5 flex items-center rounded-tile bg-tile px-3.5 py-3">
        <span className="flex-1 text-body text-text-secondary">{t().calculator.result}</span>
        <output className="text-value tabular-nums">
          {grams != null ? `${Math.round(grams)} ${t().units.grams}` : '—'}
        </output>
      </div>
      {/* The unrounded value under the whole grams - the rounding stays visible, not hidden. */}
      {grams != null && Math.round(grams * 10) !== Math.round(grams) * 10 && (
        <p className="mt-1.5 text-right text-hint text-text-tertiary">
          {t().calculator.exact(`${oneDecimal(grams)} ${t().units.grams}`)}
        </p>
      )}
    </Sheet>
  )
}
