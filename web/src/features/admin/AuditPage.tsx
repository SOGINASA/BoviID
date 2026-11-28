import { Link } from 'react-router-dom'
import { useAudit } from '@/api/queries'
import { useUrlState } from '@/lib/hooks'
import { Empty, ErrorState, PageHeader, Section } from '@/ui/States'
import { Pagination } from '@/ui/Pagination'
import { SkeletonRows, Table, Td, Th, THead, Tr } from '@/ui/Table'
import { Tag } from '@/ui/Tag'
import { dateTime, ROLE_TITLE } from '@/lib/format'

const ACTION = {
  create: ['внесено', 'ok'],
  update: ['изменено', 'info'],
  delete: ['отменено', 'neutral'],
  resolve: ['разобрано', 'accent'],
} as const
const LIMIT = 50

export default function AuditPage() {
  const { get, set } = useUrlState()
  const page = Number(get('page') || 1)
  const q = useAudit({ limit: LIMIT, offset: (page - 1) * LIMIT })
  return (
    <>
      <PageHeader
        title="Журнал изменений"
        mark="изменений"
        sub="Кто, когда и что внёс или исправил в BoviID. Исторические записи из Excel видны в паспорте каждого животного с листом и строкой источника."
      />
      <Section title="Изменения в системе">
        {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} className="m-3" />}
        <Table>
          <THead sticky={false}>
            <tr>
              <Th className="w-40">Когда</Th>
              <Th className="w-56">Кто</Th>
              <Th>Действие</Th>
              <Th>Что</Th>
              <Th>Животное</Th>
            </tr>
          </THead>
          <tbody>
            {q.isPending && <SkeletonRows cols={5} rows={5} />}
            {q.data?.items.map((e) => (
              <Tr key={e.id}>
                <Td className="whitespace-nowrap text-muted">{dateTime(e.at)}</Td>
                <Td>
                  <div className="font-medium">{e.user}</div>
                  <div className="text-xs text-muted">{ROLE_TITLE[e.role]}</div>
                </Td>
                <Td>
                  <Tag tone={ACTION[e.action][1]}>{ACTION[e.action][0]}</Tag>
                </Td>
                <Td>{e.summary}</Td>
                <Td>
                  {e.animal_id ? (
                    <Link to={`/animals/${e.animal_id}?tab=log`} className="text-accent hover:underline">
                      паспорт →
                    </Link>
                  ) : (
                    <span className="text-faint">—</span>
                  )}
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
        {q.data && !q.data.items.length && (
          <Empty>
            После запуска системы изменений ещё не было. Внесите событие — оно появится здесь с вашим именем и
            временем.
          </Empty>
        )}
        {q.data && (
          <Pagination
            total={q.data.total}
            limit={LIMIT}
            offset={q.data.offset}
            onPage={(p) => set({ page: p })}
          />
        )}
      </Section>
    </>
  )
}
