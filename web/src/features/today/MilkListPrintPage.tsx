import { useEffect } from 'react'
import { useToday } from '@/api/queries'
import { useAuth } from '@/app/auth'
import { Button } from '@/ui/Button'
import { ErrorState } from '@/ui/States'
import { date, dateTime, inv } from '@/lib/format'

/** Sheet for the milking parlour: big numbers, grouped by group (spec «Сегодня»). */
export default function MilkListPrintPage() {
  const q = useToday()
  const { me } = useAuth()
  const list = q.data?.lists.find((l) => l.key === 'milk_withhold')
  useEffect(() => {
    document.title = `Молоко не сдавать — ${date(me.as_of_date)}`
  }, [me.as_of_date])

  if (q.error)
    return (
      <div className="p-6">
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      </div>
    )
  if (!list) return <div className="p-6 text-muted">Готовим лист…</div>

  const groups = new Map<string, typeof list.rows>()
  for (const r of list.rows)
    groups.set(r.group ?? 'Без группы', [...(groups.get(r.group ?? 'Без группы') ?? []), r])

  return (
    <div className="mx-auto max-w-[780px] bg-white px-8 py-8 text-black print:max-w-none print:p-0">
      <div className="no-print mb-6 flex items-center justify-between gap-4 border-b border-border pb-4">
        <span className="text-sm text-muted">Предпросмотр листа · A4</span>
        <Button variant="primary" onClick={() => window.print()}>
          Печать
        </Button>
      </div>
      <header className="flex items-end justify-between border-b-2 border-black pb-3">
        <div>
          <h1 className="text-2xl font-semibold">Молоко не сдавать в общий танк</h1>
          <p className="mt-1 text-base">
            Остатки антибиотика: доить отдельно, молоко утилизировать до указанной даты.
          </p>
        </div>
        <div className="text-right text-sm">
          на {date(me.as_of_date)}
          <br />
          голов: <b>{list.total}</b>
        </div>
      </header>
      {list.total === 0 && <p className="mt-8 text-lg">Сегодня нет коров с ограничением по молоку.</p>}
      {[...groups.entries()].map(([g, rows]) => (
        <section key={g} className="avoid-break mt-6">
          <h2 className="mb-2 text-lg font-semibold">{g}</h2>
          <table className="w-full table-fixed border-collapse">
            {/* the same column widths in every group, so the sheet reads as one table */}
            <colgroup>
              <col className="w-[16%]" />
              <col className="w-[20%]" />
              <col />
              <col className="w-[24%]" />
            </colgroup>
            <thead>
              <tr className="border-b border-black text-left text-sm">
                <th className="py-1 pr-4 font-medium">Инв. №</th>
                <th className="py-1 pr-4 font-medium">Кличка</th>
                <th className="py-1 pr-4 font-medium">Препарат</th>
                <th className="py-1 font-medium">Сдавать можно с</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.animal_id} className="border-b border-[#999]">
                  <td className="py-2 pr-4 font-mono text-xl font-semibold">{inv(r.inv)}</td>
                  <td className="py-2 pr-4 text-base">{r.name ?? '—'}</td>
                  <td className="py-2 pr-4 text-base">{r.cells.drug}</td>
                  <td className="py-2 font-mono text-xl font-semibold">{date(String(r.cells.until))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <footer className="mt-10 text-xs">
        Сформировано в BoviID {dateTime(new Date().toISOString())} · источник: ветжурнал (срок ожидания по
        молоку)
      </footer>
    </div>
  )
}
