import { Link, useNavigate } from 'react-router-dom'
import { X } from 'lucide-react'
import { useAnimals, useDictionaries } from '@/api/queries'
import { useAuth } from '@/app/auth'
import { useUrlState } from '@/lib/hooks'
import { Button } from '@/ui/Button'
import { Checkbox, Select } from '@/ui/Field'
import { Pagination } from '@/ui/Pagination'
import { Empty, ErrorState, PageHeader } from '@/ui/States'
import { SkeletonRows, Table, Td, Th, THead, Tr } from '@/ui/Table'
import { age, inv, kg, num, PHYS_TITLE, STATUS_TITLE } from '@/lib/format'
import type { PhysState } from '@/api/types'
import { PhysTag, RowFlags } from './bits'

const LIMIT = 50

const PHYS_FILTERS: { value: string; label: string }[] = [
  { value: 'pregnant', label: 'Стельные' },
  { value: 'open', label: 'Яловые' },
  { value: 'inseminated', label: 'Осеменены, без УЗИ' },
  { value: 'dry', label: 'Сухостой' },
  { value: 'on_treatment', label: 'На лечении' },
  { value: 'calf', label: 'Телята' },
]

const FLAG_FILTERS = [
  { key: 'milk_withhold', label: 'Молоко не сдавать' },
  { key: 'alarm', label: 'Лейкоз +' },
  { key: 'gaps', label: 'Есть пробелы' },
] as const

export default function AnimalsPage() {
  const { me } = useAuth()
  const nav = useNavigate()
  const { get, set } = useUrlState()
  const dict = useDictionaries()
  const page = Number(get('page') || 1)
  const sort = get('sort') || 'inv'
  const dir = (get('dir') || 'asc') as 'asc' | 'desc'
  const query = {
    status: get('status') || 'in_herd',
    group: get('group'),
    sex: get('sex'),
    phys: get('phys'),
    gaps: get('gaps'),
    milk_withhold: get('milk_withhold'),
    alarm: get('alarm'),
    sort,
    dir,
    limit: LIMIT,
    offset: (page - 1) * LIMIT,
  }
  const q = useAnimals(query)
  const items = q.data?.items ?? []
  const showDisposed = query.status === 'all'

  const sortBy = (k: string) => set({ sort: k, dir: sort === k && dir === 'asc' ? 'desc' : 'asc' })
  const sortOf = (k: string) => (sort === k ? dir : null)

  const active: { key: string; label: string }[] = [
    query.group && { key: 'group', label: `Группа: ${query.group}` },
    query.sex && { key: 'sex', label: `Пол: ${query.sex === 'female' ? 'тёлки и коровы' : 'бычки'}` },
    query.phys && { key: 'phys', label: `Состояние: ${PHYS_FILTERS.find((p) => p.value === query.phys)?.label ?? PHYS_TITLE[query.phys as PhysState]}` },
    ...FLAG_FILTERS.filter((f) => get(f.key) === '1').map((f) => ({ key: f.key, label: f.label })),
  ].filter(Boolean) as { key: string; label: string }[]

  return (
    <>
      <PageHeader
        title="Животные"
        sub={q.data ? `${num(q.data.total)} ${showDisposed ? 'в реестре, включая выбывших' : 'в стаде'}${active.length ? ' по фильтру' : ''}` : 'Реестр стада'}
      />

      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="w-[220px] tablet:w-[calc(50%-6px)]">
          <label className="sr-only" htmlFor="f-group">Группа</label>
          <Select id="f-group" value={query.group} onChange={(e) => set({ group: e.target.value })}>
            <option value="">Все группы</option>
            {dict.data?.groups.map((g) => (
              <option key={g.name} value={g.name}>
                {g.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-[200px] tablet:w-[calc(50%-6px)]">
          <label className="sr-only" htmlFor="f-phys">Состояние</label>
          <Select id="f-phys" value={query.phys} onChange={(e) => set({ phys: e.target.value })}>
            <option value="">Любое состояние</option>
            {PHYS_FILTERS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-[170px] tablet:w-[calc(50%-6px)]">
          <label className="sr-only" htmlFor="f-sex">Пол</label>
          <Select id="f-sex" value={query.sex} onChange={(e) => set({ sex: e.target.value })}>
            <option value="">Любой пол</option>
            <option value="female">Тёлки и коровы</option>
            <option value="male">Бычки</option>
          </Select>
        </div>
        <div className="flex h-10 flex-wrap items-center gap-x-5 gap-y-1 tablet:h-auto">
          {FLAG_FILTERS.map((f) => (
            <Checkbox key={f.key} label={f.label} checked={get(f.key) === '1'} onChange={(v) => set({ [f.key]: v ? '1' : null })} />
          ))}
          <Checkbox label="Показать выбывших" checked={showDisposed} onChange={(v) => set({ status: v ? 'all' : null })} />
        </div>
      </div>

      {active.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {active.map((f) => (
            <button
              key={f.key}
              onClick={() => set({ [f.key]: null })}
              className="inline-flex h-7 items-center gap-1.5 rounded-sm bg-accent-soft px-2 text-sm text-accent hover:bg-[var(--border)]"
              aria-label={`Убрать фильтр ${f.label}`}
            >
              {f.label} <X size={12} aria-hidden />
            </button>
          ))}
          <Button size="sm" variant="ghost" onClick={() => set(Object.fromEntries(active.map((f) => [f.key, null])))}>
            Сбросить
          </Button>
        </div>
      )}

      <div className="rounded border border-border bg-surface">
        {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} className="m-3" />}
        <Table>
          <THead>
            <tr>
              <Th className="w-20" sort={sortOf('inv')} onSort={() => sortBy('inv')}>Инв. №</Th>
              <Th>ИНЖ</Th>
              <Th sort={sortOf('name')} onSort={() => sortBy('name')}>Кличка</Th>
              <Th>Пол</Th>
              <Th numeric sort={sortOf('birth_date')} onSort={() => sortBy('birth_date')}>Возраст</Th>
              <Th sort={sortOf('group')} onSort={() => sortBy('group')}>Группа</Th>
              <Th>Состояние</Th>
              <Th numeric sort={sortOf('dim')} onSort={() => sortBy('dim')}>Дни доения</Th>
              <Th numeric sort={sortOf('last_milk_kg')} onSort={() => sortBy('last_milk_kg')}>Посл. удой</Th>
              <Th>Отметки</Th>
            </tr>
          </THead>
          <tbody className={q.isPlaceholderData ? 'opacity-60' : undefined}>
            {q.isPending && <SkeletonRows cols={10} rows={12} />}
            {items.map((a) => (
              <Tr key={a.id} interactive onClick={() => nav(`/animals/${a.id}`)}>
                <Td mono className="text-base font-medium">
                  <Link to={`/animals/${a.id}`} onClick={(e) => e.stopPropagation()} className="hover:underline">
                    {inv(a.inv)}
                  </Link>
                </Td>
                <Td mono className="text-muted">{a.inzh ?? <span className="text-warning">нет ИНЖ</span>}</Td>
                <Td className="max-w-[160px] truncate">{a.name ?? <span className="text-faint">—</span>}</Td>
                <Td className="text-muted">{a.sex === 'female' ? 'ж' : 'м'}</Td>
                <Td numeric className="whitespace-nowrap">{age(a.birth_date, me.as_of_date)}</Td>
                <Td className="whitespace-nowrap">{a.status === 'in_herd' ? a.group ?? '—' : <span className="text-muted">{STATUS_TITLE[a.status]}</span>}</Td>
                <Td>{a.status === 'in_herd' ? <PhysTag phys={a.phys} days={a.repro_days} /> : null}</Td>
                <Td numeric>{a.dim != null ? num(a.dim) : <span className="text-faint">—</span>}</Td>
                <Td numeric className="whitespace-nowrap">{a.last_milk_kg != null ? kg(a.last_milk_kg) : <span className="text-faint">—</span>}</Td>
                <Td><RowFlags a={a} /></Td>
              </Tr>
            ))}
          </tbody>
        </Table>
        {q.data && !items.length && (
          <Empty action={active.length ? <Button size="sm" onClick={() => set(Object.fromEntries(active.map((f) => [f.key, null])))}>Сбросить фильтры</Button> : undefined}>
            По этим фильтрам животных нет
          </Empty>
        )}
        {q.data && <Pagination total={q.data.total} limit={LIMIT} offset={q.data.offset} onPage={(p) => set({ page: p })} />}
      </div>
    </>
  )
}
