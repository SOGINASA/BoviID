import { Fragment, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useImport } from '@/api/queries'
import type { ImportSheetReport } from '@/api/types'
import { useAuth } from '@/app/auth'
import { ButtonLink } from '@/ui/Button'
import { ErrorState, PageHeader, Section, Skeleton } from '@/ui/States'
import { Table, Td, Th, THead, Tr } from '@/ui/Table'
import { dateTime, num } from '@/lib/format'

/** Stacked share bar: accepted / fixed / review / rejected. Colour + legend words. */
function Split({ s }: { s: Pick<ImportSheetReport, 'rows' | 'accepted' | 'fixed' | 'review' | 'rejected'> }) {
  const parts = [
    { v: s.accepted, c: 'bg-ok' },
    { v: s.fixed, c: 'bg-info' },
    { v: s.review, c: 'bg-warning' },
    { v: s.rejected, c: 'bg-danger' },
  ]
  return (
    <div className="flex h-1.5 w-full gap-px overflow-hidden rounded-sm bg-sunken" aria-hidden>
      {parts.map(
        (p, i) =>
          p.v > 0 && (
            <div
              key={i}
              className={p.c}
              style={{ width: `${(p.v / Math.max(1, s.rows)) * 100}%`, minWidth: 2 }}
            />
          ),
      )}
    </div>
  )
}

function SheetRow({ s }: { s: ImportSheetReport }) {
  const [open, setOpen] = useState(false)
  const canOpen = s.fixes.length > 0
  return (
    <Fragment>
      <Tr>
        <Td className="font-medium">{s.sheet}</Td>
        <Td numeric>{num(s.rows)}</Td>
        <Td numeric>{num(s.accepted)}</Td>
        <Td numeric>
          {canOpen ? (
            <button
              className="inline-flex items-center gap-1 text-info hover:underline"
              onClick={() => setOpen(!open)}
              aria-expanded={open}
            >
              {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
              {num(s.fixed)}
            </button>
          ) : (
            num(s.fixed)
          )}
        </Td>
        <Td numeric>
          {s.review > 0 ? (
            <Link
              to={`/imports/review?sheet=${encodeURIComponent(s.sheet)}`}
              className="font-medium text-warning hover:underline"
            >
              {num(s.review)}
            </Link>
          ) : (
            <span className="text-faint">0</span>
          )}
        </Td>
        <Td numeric>
          {s.rejected ? (
            <span className="text-danger">{num(s.rejected)}</span>
          ) : (
            <span className="text-faint">0</span>
          )}
        </Td>
        <Td className="w-[22%] min-w-[140px]">
          <Split s={s} />
        </Td>
      </Tr>
      {open && (
        <tr className="border-b border-border bg-bg">
          <td colSpan={7} className="px-4 py-3">
            <div className="mb-2 text-sm font-medium text-muted">Исправлено автоматически — по правилам:</div>
            <ul className="space-y-2">
              {s.fixes.map((f) => (
                <li
                  key={f.rule}
                  className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 text-sm tablet:grid-cols-1"
                >
                  <div>
                    <div className="text-ink">{f.title}</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-xs text-muted">
                      {f.examples.map(([a, b], i) => (
                        <span key={i}>
                          {a} → <span className="text-ink">{b}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="text-right text-muted tablet:text-left">
                    {num(f.count)} {f.count === 1 ? 'строка' : 'строк'}
                  </div>
                </li>
              ))}
            </ul>
          </td>
        </tr>
      )}
    </Fragment>
  )
}

export default function ImportReportPage() {
  const { id = '' } = useParams()
  const { can } = useAuth()
  const q = useImport(id)
  const b = q.data
  return (
    <>
      <PageHeader
        eyebrow={
          <Link to="/imports" className="hover:underline">
            ← Импорт
          </Link>
        }
        title={b ? b.file_name : 'Отчёт импорта'}
        sub={
          b
            ? `Загружен ${dateTime(b.started_at)}${b.user ? ` · ${b.user}` : ''} · строки на входе = принято + исправлено + на разбор + отклонено`
            : undefined
        }
        actions={
          b && b.totals.review > 0 && can('imports:write') ? (
            <ButtonLink to="/imports/review" variant="primary">
              Разобрать · {num(b.totals.review)}
            </ButtonLink>
          ) : null
        }
      />
      {q.isPending && <Skeleton className="h-96 w-full" />}
      {b && (b.status === 'running' || b.status === 'queued') && (
        <div role="status" className="card mb-6 flex items-center gap-3 px-5 py-4 text-md">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-accent" aria-hidden />
          Идёт загрузка: очистка, сопоставление и запись в базу занимают около двух минут. Страница обновится
          сама.
        </div>
      )}
      {b?.status === 'failed' && (
        <div role="alert" className="card mb-6 border-l-4 border-l-[var(--danger)] px-5 py-4 text-md">
          <span className="font-medium text-danger">Импорт не выполнен.</span>{' '}
          {b.error ?? 'Не удалось обработать файл'}. Данные не изменены.
        </div>
      )}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {b && b.status === 'done' && (
        <div className="space-y-6">
          <div className="grid grid-cols-5 divide-x divide-border border-y border-border tablet:grid-cols-2 tablet:divide-x-0">
            {[
              ['строк в файле', b.totals.rows, 'text-ink'],
              ['принято как есть', b.totals.accepted, 'text-ok'],
              ['исправлено автоматически', b.totals.fixed, 'text-info'],
              ['на разбор', b.totals.review, 'text-warning'],
              ['отклонено', b.totals.rejected, b.totals.rejected ? 'text-danger' : 'text-faint'],
            ].map(([l, v, c]) => (
              <div key={l as string} className="px-4 py-3 first:pl-0 tablet:first:pl-4">
                <div className={`text-2xl font-semibold ${c}`}>{num(v as number)}</div>
                <div className="text-sm text-muted">{l}</div>
              </div>
            ))}
          </div>
          <Section
            title="По листам"
            aside={<span className="text-sm text-muted">клик по «исправлено» — правила с примерами</span>}
          >
            <Table>
              <THead sticky={false}>
                <tr>
                  <Th>Лист</Th>
                  <Th numeric>Строк</Th>
                  <Th numeric>Принято</Th>
                  <Th numeric>Исправлено</Th>
                  <Th numeric>На разбор</Th>
                  <Th numeric>Отклонено</Th>
                  <Th>
                    <span className="flex flex-wrap gap-x-3 font-normal">
                      <span className="flex items-center gap-1">
                        <i className="h-2 w-2 bg-ok" />
                        принято
                      </span>
                      <span className="flex items-center gap-1">
                        <i className="h-2 w-2 bg-info" />
                        исправлено
                      </span>
                      <span className="flex items-center gap-1">
                        <i className="h-2 w-2 bg-warning" />
                        разбор
                      </span>
                    </span>
                  </Th>
                </tr>
              </THead>
              <tbody>
                {b.sheets.map((s) => (
                  <SheetRow key={s.sheet} s={s} />
                ))}
              </tbody>
            </Table>
          </Section>
          {b.new_calves_from_calving_log > 0 && (
            <p className="text-base text-muted">
              {num(b.new_calves_from_calving_log)} телят из «Отёлов» не было в реестре — их паспорта собраны
              из журнала отёлов и актов выбытия (бычки на откорм).
            </p>
          )}
        </div>
      )}
    </>
  )
}
