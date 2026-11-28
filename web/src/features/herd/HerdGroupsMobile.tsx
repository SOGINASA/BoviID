import type { HerdGroupRow } from '@/api/types'
import { num } from '@/lib/format'
import { InsetSection, ListRow } from '@/mobile/InsetList'

/**
 * Phone version of «группа × состояние»: one row per group with a stacked share bar
 * (стельные / яловые / без УЗИ) — like the Battery or Storage bars in iOS Settings.
 */
export function HerdGroupsMobile({ groups }: { groups: HerdGroupRow[] }) {
  const legend = [
    ['bg-ok', 'стельные'],
    ['bg-accent', 'яловые'],
    ['bg-gold', 'без УЗИ'],
  ]
  return (
    <InsetSection
      header="Группы и состояние"
      footer={
        <span className="flex flex-wrap gap-x-4 gap-y-1">
          {legend.map(([c, l]) => (
            <span key={l} className="flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${c}`} />
              {l}
            </span>
          ))}
        </span>
      }
    >
      {groups.map((g, i) => {
        const parts = [
          { v: g.pregnant, c: 'bg-ok' },
          { v: g.open, c: 'bg-accent' },
          { v: g.inseminated, c: 'bg-gold' },
        ]
        const repro = parts.some((p) => p.v > 0)
        return (
          <ListRow
            key={g.name}
            i={i}
            to={`/animals?group=${encodeURIComponent(g.name)}`}
            title={g.name}
            subtitle={
              [
                g.pregnant ? `${num(g.pregnant)} стельн.` : null,
                g.on_treatment ? `${num(g.on_treatment)} на лечении` : null,
                g.with_gaps ? `${num(g.with_gaps)} с пробелами` : null,
              ]
                .filter(Boolean)
                .join(' · ') || undefined
            }
            meta={
              repro ? (
                <span className="flex h-1.5 w-full overflow-hidden rounded-full bg-sunken" aria-hidden>
                  {parts.map(
                    (p, k) =>
                      p.v > 0 && (
                        <span
                          key={k}
                          className={`h-full origin-left animate-[grow-x_700ms_var(--ease-out)_both] ${p.c}`}
                          style={{
                            width: `${(p.v / Math.max(1, g.total)) * 100}%`,
                            animationDelay: `${i * 40}ms`,
                          }}
                        />
                      ),
                  )}
                </span>
              ) : undefined
            }
            value={<span className="font-semibold text-ink">{num(g.total)}</span>}
          />
        )
      })}
    </InsetSection>
  )
}
