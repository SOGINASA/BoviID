import { useMovements } from '@/api/queries'
import { Empty, ErrorState, Skeleton, SourceNote } from '@/ui/States'
import { Table, Td, Th, THead, Tr } from '@/ui/Table'
import { date, daysBetween, num, sourceRef } from '@/lib/format'
import { useAuth } from '@/app/auth'

export function MovementsTab({ id }: { id: string }) {
  const q = useMovements(id)
  const { me } = useAuth()
  if (q.isPending) return <Skeleton className="h-64 w-full" />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (!q.data.length) return <Empty className="card">Перемещений не было</Empty>
  return (
    <div className="card">
      <Table>
        <THead sticky={false}>
          <tr>
            <Th>Дата</Th>
            <Th>Откуда</Th>
            <Th>Куда</Th>
            <Th numeric>Пробыла, дн.</Th>
            <Th>Основание</Th>
            <Th>Источник</Th>
          </tr>
        </THead>
        <tbody>
          {q.data.map((m, i) => {
            const next = q.data[i - 1]?.date ?? me.as_of_date
            return (
              <Tr key={m.id}>
                <Td>{date(m.date)}</Td>
                <Td className="text-muted">
                  {m.from_group ?? (m.reason === 'рождение' ? 'рождение' : 'поступление')}
                </Td>
                <Td className="font-medium">
                  {m.to_group ?? '—'}
                  {m.inferred && (
                    <div className="text-xs font-normal text-warning">
                      «Куда» пусто в журнале — взята группа до Госпиталя
                    </div>
                  )}
                </Td>
                <Td numeric>{num(daysBetween(m.date, next))}</Td>
                <Td className="text-muted">{m.reason ?? '—'}</Td>
                <Td>
                  <SourceNote>{sourceRef(m.source) ?? 'внесено в BoviID'}</SourceNote>
                </Td>
              </Tr>
            )
          })}
        </tbody>
      </Table>
    </div>
  )
}
