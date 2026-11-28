import { useState } from 'react'
import type { AnimalDetail } from '@/api/types'
import { date, plural } from '@/lib/format'

export function Alarms({ a }: { a: AnimalDetail }) {
  const w = a.state.milk_withhold
  const leuk = a.alarms.find((x) => x.code === 'leukosis_positive')
  if (!w && !leuk) return null
  return (
    <div className="mt-5 space-y-2">
      {w && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-x-1 rounded-lg border border-[#f1c9c4] bg-danger-soft px-4 py-3 text-base"
        >
          <span className="font-semibold text-danger">Молоко не сдавать до {date(w.until)}</span>
          <span className="text-ink">
            {' '}
            · {w.drug}, {w.diagnosis.charAt(0).toLowerCase() + w.diagnosis.slice(1)}
          </span>
        </div>
      )}
      {leuk && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-x-1 rounded-lg border border-[#f1c9c4] bg-danger-soft px-4 py-3 text-base"
        >
          <span className="font-semibold text-danger">Лейкоз: положительный результат</span>
          <span className="text-ink"> · исследование {date(leuk.date)}</span>
        </div>
      )}
    </div>
  )
}

export function Completeness({ a, onShow }: { a: AnimalDetail; onShow: () => void }) {
  const [open, setOpen] = useState(false)
  if (!a.gaps.length)
    return (
      <p className="mt-4 text-base text-muted">
        История: <span className="text-ok">нет пробелов</span>
      </p>
    )
  return (
    <div className="mt-4 text-base">
      <span className="text-warning">
        История неполная — {a.gaps.length} {plural(a.gaps.length, 'пробел', 'пробела', 'пробелов')}
      </span>{' '}
      <button
        className="text-accent underline-offset-2 hover:underline"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        {open ? 'скрыть' : 'показать'}
      </button>
      {open && (
        <ul className="mt-2 space-y-1 rounded-lg border border-[#ecd7a8] bg-warning-soft px-4 py-3">
          {a.gaps.map((g, i) => (
            <li key={i} className="text-sm">
              {g.text}
            </li>
          ))}
          <li className="pt-1">
            <button className="text-sm text-accent hover:underline" onClick={onShow}>
              Открыть журнал изменений →
            </button>
          </li>
        </ul>
      )}
    </div>
  )
}
