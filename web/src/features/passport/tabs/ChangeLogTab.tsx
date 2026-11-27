import { useChangeLog } from '@/api/queries'
import type { AnimalDetail } from '@/api/types'
import { Empty, ErrorState, Skeleton, SourceNote } from '@/ui/States'
import { Table, Td, Th, THead, Tr } from '@/ui/Table'
import { date, dateTime, inv, sourceRef } from '@/lib/format'

/**
 * «Когда · Кто внёс · Что внёс» — as on slide 4 of the customer deck.
 * Gaps («Пропуск: за август нет контрольной дойки») are rows on warning-soft.
 */
export function ChangeLogTab({ a }: { a: AnimalDetail }) {
  const q = useChangeLog(a.id)
  if (q.isPending) return <Skeleton className="h-64 w-full" />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  return (
    <div className="card">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted">
          Журнал изменений · {a.name ?? 'без клички'}, инв. № {inv(a.inv)}
        </h2>
      </div>
      {!q.data.length && <Empty>Записей пока нет</Empty>}
      {q.data.length > 0 && (
        <Table>
          <THead sticky={false}>
            <tr>
              <Th className="w-40">Когда</Th>
              <Th className="w-56">Кто внёс</Th>
              <Th>Что внёс</Th>
            </tr>
          </THead>
          <tbody>
            {q.data.map((e) =>
              e.kind === 'gap' ? (
                <tr key={e.id} className="border-b border-border bg-warning-soft">
                  <Td className="text-muted">{date(e.at).slice(3)}</Td>
                  <Td colSpan={2}>
                    <span className="font-semibold text-warning">Пропуск:</span>{' '}
                    {e.what.replace(/^Пропуск:\s*/, '')}
                  </Td>
                </tr>
              ) : (
                <Tr key={e.id}>
                  <Td className="whitespace-nowrap align-top text-muted">
                    {e.has_time ? dateTime(e.at) : date(e.at)}
                  </Td>
                  <Td className="align-top">
                    <div className="font-medium">{e.who}</div>
                    {e.who_role && <div className="text-xs text-muted">{e.who_role}</div>}
                  </Td>
                  <Td className="align-top">
                    <div>{e.what}</div>
                    <SourceNote>
                      {e.source ? `Импорт из Excel · ${sourceRef(e.source)}` : 'внесено в BoviID'}
                    </SourceNote>
                  </Td>
                </Tr>
              ),
            )}
          </tbody>
        </Table>
      )}
    </div>
  )
}
