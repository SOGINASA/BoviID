import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { FileSpreadsheet, Upload } from 'lucide-react'
import { api, ApiError } from '@/api/client'
import { useDocBatches, useImports, useIssueCounts } from '@/api/queries'
import type { DocBatch, DocUploadResult, ImportBatch } from '@/api/types'
import { useAuth } from '@/app/auth'
import { Button, ButtonLink } from '@/ui/Button'
import { Empty, ErrorState, PageHeader, Section, Skeleton } from '@/ui/States'
import { Table, Td, Th, THead, Tr } from '@/ui/Table'
import { Tag } from '@/ui/Tag'
import { cn } from '@/lib/cn'
import { dateTime, num } from '@/lib/format'
import { useToast } from '@/ui/Toast'
import { DocDropzone } from './documents/DocDropzone'

/** New batch from a drop: create it, send the files, open it. */
function DocumentsIntake() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  async function start(files: File[]) {
    setBusy(true)
    try {
      const b = await api.post<DocBatch>('/doc-batches', {})
      const form = new FormData()
      files.forEach((f) => form.append('files', f))
      const r = await api.upload<DocUploadResult>(`/doc-batches/${b.id}/files`, form)
      qc.setQueryData(['doc-batches', b.id], r.batch)
      qc.invalidateQueries({ queryKey: ['doc-batches'] })
      if (r.rejected.length)
        toast({
          text: r.rejected.map((x) => `${x.name}: ${x.message}`).join('; '),
          tone: r.added.length ? 'info' : 'danger',
        })
      nav(`/imports/documents/${b.id}`)
    } catch (e) {
      toast({ text: e instanceof ApiError ? e.message : 'Не удалось загрузить файлы', tone: 'danger' })
    } finally {
      setBusy(false)
    }
  }
  return <DocDropzone onFiles={start} busy={busy} />
}

function DocBatchesList() {
  const q = useDocBatches()
  if (q.isPending)
    return (
      <div className="p-4">
        <Skeleton className="h-10 w-full" />
      </div>
    )
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} className="m-3" />
  if (!q.data.length) return <Empty>Пакетов документов пока нет</Empty>
  return (
    <ul className="divide-y divide-border">
      {q.data.map((b) => (
        <li key={b.id}>
          <Link
            to={`/imports/documents/${b.id}`}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 hover:bg-bg"
          >
            <div className="min-w-0">
              <div className="font-medium">{b.title}</div>
              <div className="text-sm text-muted">
                <span>{dateTime(b.updated_at)}</span> · <span>{b.user ?? '—'}</span> · <span>файлов</span>{' '}
                <span className="tabular-nums">{num(b.files.length)}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {b.counts.check > 0 && (
                <Tag tone="warning">
                  <span>проверить</span> <span className="tabular-nums">{num(b.counts.check)}</span>
                </Tag>
              )}
              {b.counts.ready > 0 && (
                <Tag tone="ok">
                  <span>готово</span> <span className="tabular-nums">{num(b.counts.ready)}</span>
                </Tag>
              )}
              {b.counts.applied > 0 && (
                <Tag tone="accent">
                  <span>внесено</span> <span className="tabular-nums">{num(b.counts.applied)}</span>
                </Tag>
              )}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function Uploader() {
  const input = useRef<HTMLInputElement>(null)
  const nav = useNavigate()
  const qc = useQueryClient()
  const [state, setState] = useState<
    { kind: 'idle' } | { kind: 'busy'; name: string } | { kind: 'info' | 'error'; text: string }
  >({ kind: 'idle' })
  const [drag, setDrag] = useState(false)

  async function send(f: File) {
    if (!/\.xlsx$/i.test(f.name)) return setState({ kind: 'error', text: 'Нужен файл Excel .xlsx' })
    setState({ kind: 'busy', name: f.name })
    const form = new FormData()
    form.append('file', f)
    try {
      const r = await api.upload<{ duplicate?: boolean; batch: ImportBatch; message?: string }>(
        '/imports',
        form,
      )
      qc.invalidateQueries({ queryKey: ['imports'] })
      if (r.duplicate) setState({ kind: 'info', text: r.message ?? 'Файл уже загружен' })
      else nav(`/imports/${r.batch.id}`)
    } catch (e) {
      setState({ kind: 'error', text: e instanceof ApiError ? e.message : 'Не удалось загрузить файл' })
    }
  }

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDrag(false)
          const f = e.dataTransfer.files[0]
          if (f) send(f)
        }}
        className={cn(
          'flex flex-wrap items-center gap-4 rounded border border-dashed px-5 py-5',
          drag ? 'border-accent bg-accent-soft' : 'border-border-strong bg-surface',
        )}
      >
        <FileSpreadsheet size={24} className="text-muted" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="font-medium">Перетащите файл Excel сюда</div>
          <div className="text-sm text-muted">
            Девять листов: Реестр, Осеменения, Отёлы, Контрольные дойки, Ветжурнал, Ветмероприятия,
            Перемещения, Выбытие, Быки. Листы и колонки ищутся по названию, а не по порядку. Повторная
            загрузка того же файла дублей не создаёт.
          </div>
        </div>
        <input
          ref={input}
          type="file"
          accept=".xlsx"
          className="sr-only"
          onChange={(e) => e.target.files?.[0] && send(e.target.files[0])}
        />
        <Button variant="primary" onClick={() => input.current?.click()} pending={state.kind === 'busy'}>
          <Upload size={16} aria-hidden /> {state.kind === 'busy' ? 'Загружаем…' : 'Выбрать файл'}
        </Button>
      </div>
      {state.kind === 'info' && (
        <p className="mt-2 rounded-lg border border-[#cdd9ee] bg-info-soft px-3 py-2 text-base">
          {state.text}
        </p>
      )}
      {state.kind === 'error' && (
        <p
          role="alert"
          className="mt-2 flex flex-wrap items-center gap-x-1 rounded-lg border border-[#f1c9c4] bg-danger-soft px-3 py-2 text-base"
        >
          {state.text}
        </p>
      )}
    </div>
  )
}

export default function ImportsPage() {
  const { can } = useAuth()
  const q = useImports()
  const counts = useIssueCounts()

  return (
    <>
      <PageHeader
        title="Импорт данных"
        mark="данных"
        sub="Журналы фермы в любом виде — таблицы, Word, текстовые заметки, фото бумажных листов — превращаются в записи паспорта. Каждая строка проверяется человеком перед внесением."
        actions={
          can('imports:write') && counts.data && counts.data.total_open > 0 ? (
            <ButtonLink to="/imports/review" variant="primary">
              Разобрать записи · {num(counts.data.total_open)}
            </ButtonLink>
          ) : null
        }
      />
      <div className="space-y-6">
        {can('imports:write') && <DocumentsIntake />}

        <Section title="Пакеты документов">
          <DocBatchesList />
        </Section>

        {can('imports:write') && (
          <Section title="Первичный перенос: книга Excel целиком">
            <div className="p-4">
              <Uploader />
            </div>
          </Section>
        )}

        {counts.data && counts.data.total_open > 0 && (
          <Section
            title="Ждут разбора"
            aside={<span className="text-sm text-muted">{num(counts.data.total_open)} записей</span>}
          >
            <ul className="grid grid-cols-2 tablet:grid-cols-1">
              {counts.data.by_code.map((c) => (
                <li key={c.code} className="border-b border-border odd:border-r tablet:odd:border-r-0">
                  <Link
                    to={`/imports/review?code=${c.code}`}
                    className="flex items-baseline justify-between gap-4 px-4 py-2.5 hover:bg-bg"
                  >
                    <span>{c.title}</span>
                    <span className="font-medium text-warning">{num(c.count)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="История импорта">
          {q.isPending && (
            <div className="p-4">
              <Skeleton className="h-10 w-full" />
            </div>
          )}
          {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} className="m-3" />}
          {q.data && !q.data.length && <Empty>Файлы ещё не загружались</Empty>}
          {q.data && q.data.length > 0 && (
            <Table>
              <THead sticky={false}>
                <tr>
                  <Th>Файл</Th>
                  <Th>Загружен</Th>
                  <Th>Кто</Th>
                  <Th numeric>Строк</Th>
                  <Th numeric>Принято</Th>
                  <Th numeric>Исправлено</Th>
                  <Th numeric>На разбор</Th>
                  <Th>Статус</Th>
                </tr>
              </THead>
              <tbody>
                {q.data.map((b) => (
                  <Tr key={b.id}>
                    <Td>
                      <Link to={`/imports/${b.id}`} className="font-medium hover:underline">
                        {b.file_name}
                      </Link>
                      <div className="font-mono text-xs text-faint">sha256 {b.file_sha256.slice(0, 12)}…</div>
                    </Td>
                    <Td className="whitespace-nowrap text-muted">{dateTime(b.started_at)}</Td>
                    <Td className="text-muted">{b.user ?? '—'}</Td>
                    <Td numeric>{num(b.totals.rows)}</Td>
                    <Td numeric>{num(b.totals.accepted)}</Td>
                    <Td numeric className="text-info">
                      {num(b.totals.fixed)}
                    </Td>
                    <Td numeric className="text-warning">
                      {num(b.totals.review)}
                    </Td>
                    <Td>
                      {b.status === 'done' ? (
                        <Tag tone="ok">готово</Tag>
                      ) : b.status === 'failed' ? (
                        <Tag tone="danger">ошибка</Tag>
                      ) : (
                        <Tag tone="info">обработка</Tag>
                      )}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Section>
      </div>
    </>
  )
}
