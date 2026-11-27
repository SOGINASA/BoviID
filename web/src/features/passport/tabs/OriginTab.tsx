import { Link } from 'react-router-dom'
import { useOffspring } from '@/api/queries'
import type { AnimalDetail, PedigreeNode } from '@/api/types'
import { Empty, Section } from '@/ui/States'
import { Table, Td, Th, THead, Tr } from '@/ui/Table'
import { cn } from '@/lib/cn'
import { date, inv, STATUS_TITLE } from '@/lib/format'

function Node({ n, role }: { n: PedigreeNode | null; role: string }) {
  const base = 'block min-h-[64px] rounded border px-3 py-2'
  if (n?.animal)
    return (
      <Link
        to={`/animals/${n.animal.id}`}
        className={cn(base, 'border-border bg-surface hover:border-accent')}
      >
        <div className="text-xs text-muted">{role}</div>
        <div>
          <span className="font-mono font-medium">{inv(n.animal.inv)}</span>{' '}
          {n.animal.name && <span>{n.animal.name}</span>}
        </div>
        <div className="font-mono text-xs text-muted">{n.animal.inzh ?? 'нет ИНЖ'}</div>
      </Link>
    )
  if (n?.bull)
    return (
      <div className={cn(base, 'border-border bg-surface')}>
        <div className="text-xs text-muted">{role}</div>
        <div className="font-medium">{n.bull.name}</div>
        <div className="font-mono text-xs text-muted">
          {n.bull.code} · {n.bull.breed}
        </div>
        <div className="text-xs text-muted">
          {[n.bull.supplier, n.bull.country].filter(Boolean).join(', ')}
        </div>
      </div>
    )
  return (
    <div className={cn(base, 'border-dashed border-border-strong bg-transparent')}>
      <div className="text-xs text-muted">{role}</div>
      <div className="text-sm text-faint">{n?.raw ? `«${n.raw}» — не найдено` : 'нет данных'}</div>
    </div>
  )
}

/** Left → right: animal → dam / sire → their parents. */
function Pedigree({ p }: { p: PedigreeNode }) {
  const dam = p.dam
  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[720px] grid-cols-3 items-center gap-x-6">
        <div className="row-span-4">
          <div className="rounded border border-accent bg-accent-soft px-3 py-2">
            <div className="text-xs text-muted">Животное</div>
            <div>
              <span className="font-mono font-medium">{inv(p.animal?.inv)}</span> {p.animal?.name}
            </div>
            <div className="font-mono text-xs text-muted">{p.animal?.inzh ?? 'нет ИНЖ'}</div>
          </div>
        </div>
        <div className="row-span-2 py-2">
          <Node n={dam} role="Мать" />
        </div>
        <div className="py-1.5">
          <Node n={dam?.dam ?? null} role="Мать матери" />
        </div>
        <div className="py-1.5">
          <Node n={dam?.sire ?? null} role="Отец матери" />
        </div>
        <div className="row-span-2 py-2">
          <Node n={p.sire} role="Отец" />
        </div>
        <div className="row-span-2 self-center py-1.5 text-sm text-faint">
          Родословная быка ведётся поставщиком семени
        </div>
      </div>
    </div>
  )
}

export function OriginTab({ a }: { a: AnimalDetail }) {
  const off = useOffspring(a.id)
  const imported = a.origin !== 'own'
  return (
    <div className="space-y-6">
      <Section title="Родословная" aside={<span className="text-sm text-muted">2 поколения</span>}>
        <div className="p-4">
          {imported && !a.pedigree.dam?.animal && !a.pedigree.sire?.bull ? (
            <p className="text-base text-muted">
              {a.origin === 'import' ? 'Импорт' : 'Покупка'}
              {a.origin_country ? `, ${a.origin_country}` : ''}. Происхождение подтверждается номером страны
              происхождения: <span className="font-mono text-ink">{a.foreign_id ?? '—'}</span>
              {a.arrival_date && <>, поступление {date(a.arrival_date)}</>}.
            </p>
          ) : (
            <Pedigree p={a.pedigree} />
          )}
        </div>
      </Section>
      <Section title="Потомство" aside={<span className="text-sm text-muted">{off.data?.length ?? ''}</span>}>
        {off.data && off.data.length === 0 && <Empty>Потомства нет</Empty>}
        {off.data && off.data.length > 0 && (
          <Table>
            <THead sticky={false}>
              <tr>
                <Th>Инв. №</Th>
                <Th>Кличка</Th>
                <Th>Пол</Th>
                <Th>Дата рождения</Th>
                <Th>Статус</Th>
              </tr>
            </THead>
            <tbody>
              {off.data.map((o) => (
                <Tr key={o.id}>
                  <Td mono className="text-base">
                    <Link to={`/animals/${o.id}`} className="font-medium hover:underline">
                      {inv(o.inv)}
                    </Link>
                  </Td>
                  <Td>{o.name ?? <span className="text-faint">—</span>}</Td>
                  <Td className="text-muted">{o.sex === 'female' ? 'тёлочка' : 'бычок'}</Td>
                  <Td>{date(o.birth_date)}</Td>
                  <Td className="text-muted">{STATUS_TITLE[o.status]}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Section>
    </div>
  )
}
