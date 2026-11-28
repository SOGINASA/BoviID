import { useEffect, useRef, useState } from 'react'
import { Check, Search, SlidersHorizontal } from 'lucide-react'
import { useAnimals, useDictionaries } from '@/api/queries'
import { useAuth } from '@/app/auth'
import { useUrlState } from '@/lib/hooks'
import { cn } from '@/lib/cn'
import { age, inv, kg, num, STATUS_TITLE } from '@/lib/format'
import { InsetSection, ListRow } from '@/mobile/InsetList'
import { LargeTitle } from '@/mobile/LargeTitle'
import { SegmentedControl } from '@/mobile/SegmentedControl'
import { Sheet } from '@/mobile/Sheet'
import { haptic } from '@/mobile/haptics'
import { Button } from '@/ui/Button'
import { ErrorState, Skeleton } from '@/ui/States'
import { PhysTag, RowFlags } from './bits'
import { Mark } from '@/ui/editorial'

const PAGE = 50
const STATES = [
  { value: 'all', label: 'Все' },
  { value: 'pregnant', label: 'Стельные' },
  { value: 'open', label: 'Яловые' },
  { value: 'inseminated', label: 'Без УЗИ' },
  { value: 'dry', label: 'Сухостой' },
  { value: 'on_treatment', label: 'На лечении' },
  { value: 'calf', label: 'Телята' },
] as const

const FLAGS = [
  { key: 'milk_withhold', label: 'Молоко не сдавать' },
  { key: 'alarm', label: 'Лейкоз, положительно' },
  { key: 'gaps', label: 'Есть пробелы в истории' },
] as const

/** iOS switch. */
function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => {
        haptic.tick()
        onChange(!on)
      }}
      className={cn(
        'relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors duration-300',
        on ? 'bg-ok' : 'bg-[rgba(120,120,128,0.16)]',
      )}
    >
      <span
        className={cn(
          'absolute left-0 top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,0.15),0_3px_1px_rgba(0,0,0,0.06)] transition-transform duration-300 [transition-timing-function:cubic-bezier(0.32,0.72,0,1)]',
          on ? 'translate-x-[22px]' : 'translate-x-[2px]',
        )}
      />
    </button>
  )
}

export function AnimalsMobile() {
  const { me } = useAuth()
  const { get, set } = useUrlState()
  const dict = useDictionaries()
  const [pages, setPages] = useState(1)
  const [filters, setFilters] = useState(false)
  const phys = get('phys') || 'all'
  const query = {
    status: get('status') || 'in_herd',
    group: get('group'),
    sex: get('sex'),
    phys: phys === 'all' ? '' : phys,
    gaps: get('gaps'),
    milk_withhold: get('milk_withhold'),
    alarm: get('alarm'),
    sort: get('sort') || 'inv',
    dir: get('dir') || 'asc',
    limit: Math.min(200, PAGE * pages),
    offset: 0,
  }
  const q = useAnimals(query)
  const items = q.data?.items ?? []
  const more = q.data ? items.length < q.data.total && query.limit < 200 : false
  const activeFilters = [
    query.group,
    query.sex,
    query.gaps,
    query.milk_withhold,
    query.alarm,
    query.status === 'disposed' ? '1' : '',
  ].filter(Boolean).length

  useEffect(
    () => setPages(1),
    [query.group, query.sex, query.phys, query.gaps, query.milk_withhold, query.alarm, query.status],
  )

  // infinite scroll
  const sentinel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sentinel.current
    if (!el || !more) return
    const io = new IntersectionObserver(
      ([e]) => e.isIntersecting && !q.isFetching && setPages((p) => p + 1),
      { rootMargin: '400px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [more, q.isFetching])

  return (
    <div>
      <LargeTitle
        text="Животные"
        sub={q.data ? `${num(q.data.total)} ${query.status === 'disposed' ? 'в архиве' : 'в стаде'}` : ' '}
      >
        <Mark>Животные</Mark>
      </LargeTitle>

      {/* search bar → full-screen search */}
      <button
        onClick={() => window.dispatchEvent(new CustomEvent('boviid:search'))}
        className="mt-3 flex h-10 w-full items-center gap-2 rounded-[10px] bg-[rgba(118,118,128,0.12)] px-2.5 text-left text-[17px] text-faint transition-colors active:bg-[rgba(118,118,128,0.2)]"
      >
        <Search size={18} className="text-muted" aria-hidden />
        Инв. №, ИНЖ или кличка
      </button>

      <div className="mt-3 flex items-center gap-2">
        <SegmentedControl
          scroll
          label="Состояние"
          value={phys}
          onChange={(v) => set({ phys: v === 'all' ? null : v })}
          options={STATES.map((s) => ({ value: s.value, label: s.label }))}
          className="min-w-0 flex-1 [&]:mr-0"
        />
        <button
          onClick={() => setFilters(true)}
          aria-label={`Фильтры${activeFilters ? `: ${activeFilters}` : ''}`}
          className={cn(
            'relative grid h-9 w-9 shrink-0 place-items-center rounded-full transition-[background-color,transform] active:scale-90',
            activeFilters ? 'bg-accent text-white' : 'bg-[rgba(118,118,128,0.12)] text-accent',
          )}
        >
          <SlidersHorizontal size={18} />
          {activeFilters > 0 && (
            <span className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-gold px-1 text-[11px] font-semibold text-ink ring-2 ring-bg">
              {activeFilters}
            </span>
          )}
        </button>
      </div>

      <div className={cn('mt-5 transition-opacity', q.isPlaceholderData && 'opacity-60')}>
        {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
        {q.isPending && (
          <div className="space-y-[1px] overflow-hidden rounded-[12px]">
            {Array.from({ length: 7 }, (_, i) => (
              <Skeleton key={i} className="h-[76px] rounded-none" />
            ))}
          </div>
        )}
        {q.data && items.length === 0 && (
          <div className="rounded-[12px] bg-surface px-4 py-8 text-center">
            <div className="text-[17px] font-semibold">Нет животных</div>
            <div className="mt-1 text-[15px] text-muted">По этим условиям никого не нашли.</div>
            <Button
              variant="link"
              className="mt-3 text-[17px]"
              onClick={() =>
                set({
                  phys: null,
                  group: null,
                  sex: null,
                  gaps: null,
                  milk_withhold: null,
                  alarm: null,
                  status: null,
                })
              }
            >
              Сбросить фильтры
            </Button>
          </div>
        )}
        {items.length > 0 && (
          <InsetSection>
            {items.map((a, i) => (
              <ListRow
                key={a.id}
                i={i}
                to={`/animals/${a.id}`}
                leading={
                  <span className="w-[52px] font-mono text-[17px] font-semibold text-accent-ink">
                    {inv(a.inv)}
                  </span>
                }
                title={a.name ?? 'без клички'}
                subtitle={[
                  a.status === 'in_herd' ? (a.group ?? 'без группы') : STATUS_TITLE[a.status],
                  age(a.birth_date, me.as_of_date),
                  a.last_milk_kg != null ? kg(a.last_milk_kg) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                meta={
                  (a.status === 'in_herd' && a.phys !== 'young') ||
                  a.milk_withhold_until ||
                  a.has_alarm ||
                  a.gaps_count ? (
                    <>
                      {a.status === 'in_herd' && a.phys !== 'young' && (
                        <PhysTag phys={a.phys} days={a.repro_days} />
                      )}
                      <RowFlags a={a} />
                    </>
                  ) : undefined
                }
              />
            ))}
          </InsetSection>
        )}
        <div ref={sentinel} />
        {more && q.isFetching && <Skeleton className="mt-2 h-[76px] rounded-[12px]" />}
        {q.data && !more && items.length < q.data.total && (
          <p className="px-4 pt-3 text-center text-[13px] text-muted">
            Показаны {num(items.length)} из {num(q.data.total)} — уточните фильтр или найдите по номеру.
          </p>
        )}
      </div>

      <Sheet
        open={filters}
        onOpenChange={setFilters}
        title="Фильтры"
        size="large"
        footer={
          <div className="flex gap-3">
            <Button
              variant="secondary"
              size="lg"
              className="flex-1"
              onClick={() =>
                set({ group: null, sex: null, gaps: null, milk_withhold: null, alarm: null, status: null })
              }
            >
              Сбросить
            </Button>
            <Button variant="primary" size="lg" className="flex-1" onClick={() => setFilters(false)}>
              Показать {q.data ? num(q.data.total) : ''}
            </Button>
          </div>
        }
      >
        <div className="space-y-6 pt-2">
          <InsetSection header="Пол">
            <div className="p-2">
              <SegmentedControl
                label="Пол"
                value={query.sex || 'any'}
                onChange={(v) => set({ sex: v === 'any' ? null : v })}
                options={[
                  { value: 'any', label: 'Любой' },
                  { value: 'female', label: 'Тёлки и коровы' },
                  { value: 'male', label: 'Бычки' },
                ]}
              />
            </div>
          </InsetSection>

          <InsetSection header="Отметки">
            {FLAGS.map((f) => (
              <ListRow
                key={f.key}
                title={f.label}
                value={
                  <Toggle
                    label={f.label}
                    on={get(f.key) === '1'}
                    onChange={(v) => set({ [f.key]: v ? '1' : null })}
                  />
                }
                chevron={false}
              />
            ))}
            <ListRow
              title="Архив (выбывшие)"
              value={
                <Toggle
                  label="Архив (выбывшие)"
                  on={query.status === 'disposed'}
                  onChange={(v) => set({ status: v ? 'disposed' : null })}
                />
              }
              chevron={false}
            />
          </InsetSection>

          <InsetSection header="Группа">
            {[{ name: '', kind: '' }, ...(dict.data?.groups ?? [])].map((g) => {
              const on = (query.group || '') === g.name
              return (
                <ListRow
                  key={g.name || 'all'}
                  onClick={() => {
                    haptic.tick()
                    set({ group: g.name || null })
                  }}
                  title={g.name || 'Все группы'}
                  value={on ? <Check size={20} strokeWidth={2.6} className="text-accent" /> : null}
                  chevron={false}
                />
              )
            })}
          </InsetSection>
        </div>
      </Sheet>
    </div>
  )
}
