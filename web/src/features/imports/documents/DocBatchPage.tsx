import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  Check,
  FileImage,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  Pencil,
  RotateCcw,
  SkipForward,
  Trash2,
} from 'lucide-react'
import { api, ApiError } from '@/api/client'
import { useDocBatch } from '@/api/queries'
import type { DocApplyResult, DocFile, DocRow, DocRowStatus, DocUploadResult } from '@/api/types'
import { useAuth } from '@/app/auth'
import { usePhone } from '@/mobile/useMedia'
import { Button, ButtonLink } from '@/ui/Button'
import { Empty, ErrorState, PageHeader, Section, Skeleton, SourceNote } from '@/ui/States'
import { Table, Td, Th, THead, Tr } from '@/ui/Table'
import { Tag } from '@/ui/Tag'
import { useToast } from '@/ui/Toast'
import { cn } from '@/lib/cn'
import { dateTime, fileSize, num } from '@/lib/format'
import { DocDropzone } from './DocDropzone'
import { DocRowEditor } from './DocRowEditor'
import { animalLabel, docTypeLabel, rowDate, rowSummary } from './docFields'

const STATUS: Record<DocRowStatus, { label: string; tone: 'ok' | 'warning' | 'neutral' | 'accent' }> = {
  ready: { label: 'готово', tone: 'ok' },
  check: { label: 'проверить', tone: 'warning' },
  skipped: { label: 'пропущено', tone: 'neutral' },
  applied: { label: 'внесено', tone: 'accent' },
}

type Filter = 'all' | DocRowStatus

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'Все' },
  { value: 'check', label: 'Проверить' },
  { value: 'ready', label: 'Готово' },
  { value: 'skipped', label: 'Пропущено' },
  { value: 'applied', label: 'Внесено' },
]

function FileIcon({ kind }: { kind: DocFile['kind'] }) {
  const Icon = kind === 'image' ? FileImage : kind === 'table' ? FileSpreadsheet : FileText
  return (
    <span
      aria-hidden
      className="grid h-10 w-10 shrink-0 place-items-center rounded-full border-[1.5px] border-ed-graphite bg-ed-milk text-ed-graphite"
    >
      <Icon size={18} />
    </span>
  )
}

function StatusTag({ s }: { s: DocRowStatus }) {
  return <Tag tone={STATUS[s].tone}>{STATUS[s].label}</Tag>
}

function FileCard({
  f,
  i,
  batchId,
  canWrite,
  onPhotoRow,
}: {
  f: DocFile
  i: number
  batchId: string
  canWrite: boolean
  onPhotoRow: (f: DocFile) => void
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  async function remove() {
    setBusy(true)
    try {
      const r = await api.del<{ message: string }>(`/doc-batches/${batchId}/files/${f.id}`)
      qc.invalidateQueries({ queryKey: ['doc-batches'] })
      toast({ text: r.message, tone: 'ok' })
    } catch (e) {
      toast({ text: e instanceof ApiError ? e.message : 'Не удалось удалить файл', tone: 'danger' })
      setConfirm(false)
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="card enter flex flex-col gap-3 p-4" style={{ ['--i' as string]: i }}>
      <div className="flex items-start gap-3">
        <FileIcon kind={f.kind} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium" title={f.name}>
            {f.name}
          </div>
          <div className="text-sm text-muted">
            <span>{fileSize(f.size)}</span> · <span>{dateTime(f.uploaded_at)}</span>
          </div>
        </div>
      </div>
      {f.kind === 'image' ? (
        <div className="text-sm text-muted">
          <span>Записей по фото:</span> <span className="tabular-nums text-ink">{num(f.rows)}</span>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          <Tag tone="neutral">
            <span>строк</span> <span className="tabular-nums">{num(f.rows)}</span>
          </Tag>
          {f.ready > 0 && (
            <Tag tone="ok">
              <span>готово</span> <span className="tabular-nums">{num(f.ready)}</span>
            </Tag>
          )}
          {f.check > 0 && (
            <Tag tone="warning">
              <span>проверить</span> <span className="tabular-nums">{num(f.check)}</span>
            </Tag>
          )}
          {f.applied > 0 && (
            <Tag tone="accent">
              <span>внесено</span> <span className="tabular-nums">{num(f.applied)}</span>
            </Tag>
          )}
        </div>
      )}
      {f.note && <p className="text-sm text-muted">{f.note}</p>}
      {canWrite && (
        <div className="mt-auto flex flex-wrap gap-2">
          {f.kind === 'image' && (
            <Button size="sm" variant="soft" onClick={() => onPhotoRow(f)}>
              <ImagePlus size={14} aria-hidden /> Запись по фото
            </Button>
          )}
          {f.applied === 0 &&
            (confirm ? (
              <>
                <Button size="sm" variant="danger" onClick={remove} pending={busy}>
                  Удалить файл и его строки
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
                  Отмена
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setConfirm(true)}
                aria-label={`Удалить «${f.name}»`}
              >
                <Trash2 size={14} aria-hidden /> Удалить
              </Button>
            ))}
        </div>
      )}
    </li>
  )
}

function RowActions({ r, batchId, onEdit }: { r: DocRow; batchId: string; onEdit: (r: DocRow) => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  if (r.status === 'applied')
    return r.animal ? (
      <ButtonLink to={`/animals/${r.animal.id}`} size="sm" variant="ghost">
        Паспорт <ArrowRight size={14} aria-hidden />
      </ButtonLink>
    ) : null
  async function skip(skipped: boolean) {
    setBusy(true)
    try {
      await api.patch(`/doc-batches/${batchId}/rows/${r.id}`, { skipped })
      qc.invalidateQueries({ queryKey: ['doc-batches'] })
    } catch (e) {
      toast({ text: e instanceof ApiError ? e.message : 'Не удалось сохранить', tone: 'danger' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex justify-end gap-1">
      <Button size="sm" variant={r.status === 'check' ? 'soft' : 'ghost'} onClick={() => onEdit(r)}>
        <Pencil size={14} aria-hidden /> {r.status === 'check' ? 'Исправить' : 'Изменить'}
      </Button>
      {r.status === 'skipped' ? (
        <Button size="sm" variant="ghost" onClick={() => skip(false)} pending={busy}>
          <RotateCcw size={14} aria-hidden /> Вернуть
        </Button>
      ) : (
        <Button size="sm" variant="ghost" onClick={() => skip(true)} pending={busy}>
          <SkipForward size={14} aria-hidden /> Пропустить
        </Button>
      )}
    </div>
  )
}

function RowsTable({
  rows,
  files,
  batchId,
  canWrite,
  onEdit,
}: {
  rows: DocRow[]
  files: Map<string, DocFile>
  batchId: string
  canWrite: boolean
  onEdit: (r: DocRow) => void
}) {
  return (
    <Table>
      <THead sticky={false}>
        <tr>
          <Th>Источник</Th>
          <Th>Животное</Th>
          <Th>Запись</Th>
          <Th>Дата</Th>
          <Th>Статус</Th>
          {canWrite && <Th className="text-right">Действия</Th>}
        </tr>
      </THead>
      <tbody>
        {rows.map((r) => (
          <Tr key={r.id} className={cn(r.status === 'skipped' && 'opacity-60')}>
            <Td className="max-w-[300px] align-top">
              <div className="truncate text-sm font-medium" title={files.get(r.file_id)?.name}>
                {files.get(r.file_id)?.name}
              </div>
              <SourceNote>{r.ref}</SourceNote>
              {r.quote && (
                <div className="mt-1 line-clamp-2 font-mono text-xs text-muted" title={r.quote}>
                  {r.quote}
                </div>
              )}
            </Td>
            <Td className="whitespace-nowrap align-top">
              {r.animal ? (
                <Link to={`/animals/${r.animal.id}`} className="font-mono font-medium hover:underline">
                  {animalLabel(r)}
                </Link>
              ) : (
                <span className="font-mono text-muted">{animalLabel(r)}</span>
              )}
            </Td>
            <Td className="align-top">
              <div className="font-medium">{docTypeLabel(r.type)}</div>
              <div className="text-sm text-muted">{rowSummary(r)}</div>
            </Td>
            <Td className="whitespace-nowrap align-top tabular-nums">{rowDate(r)}</Td>
            <Td className="max-w-[260px] align-top">
              <StatusTag s={r.status} />
              {r.problem && r.status !== 'applied' && (
                <div className="mt-1 text-sm text-warning">{r.problem}</div>
              )}
            </Td>
            {canWrite && (
              <Td className="align-top">
                <RowActions r={r} batchId={batchId} onEdit={onEdit} />
              </Td>
            )}
          </Tr>
        ))}
      </tbody>
    </Table>
  )
}

function RowCards({
  rows,
  files,
  batchId,
  canWrite,
  onEdit,
}: {
  rows: DocRow[]
  files: Map<string, DocFile>
  batchId: string
  canWrite: boolean
  onEdit: (r: DocRow) => void
}) {
  return (
    <ul className="divide-y divide-border">
      {rows.map((r) => (
        <li key={r.id} className={cn('space-y-2 px-4 py-3', r.status === 'skipped' && 'opacity-60')}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="font-medium">
                <span className="font-mono">{animalLabel(r)}</span> · <span>{docTypeLabel(r.type)}</span>
              </div>
              <div className="text-sm text-muted">{rowSummary(r)}</div>
            </div>
            <StatusTag s={r.status} />
          </div>
          <div className="text-sm text-muted">
            <span className="tabular-nums">{rowDate(r)}</span> · <span>{files.get(r.file_id)?.name}</span>,{' '}
            <span>{r.ref}</span>
          </div>
          {r.problem && r.status !== 'applied' && <div className="text-sm text-warning">{r.problem}</div>}
          {canWrite && <RowActions r={r} batchId={batchId} onEdit={onEdit} />}
        </li>
      ))}
    </ul>
  )
}

export default function DocBatchPage() {
  const { id = '' } = useParams()
  const q = useDocBatch(id)
  const { can } = useAuth()
  const canWrite = can('imports:write')
  const phone = usePhone()
  const qc = useQueryClient()
  const toast = useToast()
  const nav = useNavigate()
  const [filter, setFilter] = useState<Filter>('all')
  const [fileFilter, setFileFilter] = useState('')
  const [uploading, setUploading] = useState(false)
  const [rejected, setRejected] = useState<{ name: string; message: string }[]>([])
  const [applying, setApplying] = useState(false)
  const [editing, setEditing] = useState<DocRow | null>(null)
  const [photoFor, setPhotoFor] = useState<DocFile | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const b = q.data
  const files = useMemo(() => new Map((b?.files ?? []).map((f) => [f.id, f])), [b])
  const rows = useMemo(
    () =>
      (b?.rows ?? []).filter(
        (r) => (filter === 'all' || r.status === filter) && (!fileFilter || r.file_id === fileFilter),
      ),
    [b, filter, fileFilter],
  )

  async function upload(list: File[]) {
    setUploading(true)
    setRejected([])
    const form = new FormData()
    list.forEach((f) => form.append('files', f))
    try {
      const r = await api.upload<DocUploadResult>(`/doc-batches/${id}/files`, form)
      qc.setQueryData(['doc-batches', id], r.batch)
      qc.invalidateQueries({ queryKey: ['doc-batches'] })
      setRejected(r.rejected)
      if (r.added.length) toast({ text: r.message, tone: 'ok' })
    } catch (e) {
      toast({ text: e instanceof ApiError ? e.message : 'Не удалось загрузить файлы', tone: 'danger' })
    } finally {
      setUploading(false)
    }
  }

  async function apply() {
    setApplying(true)
    try {
      const r = await api.post<DocApplyResult>(`/doc-batches/${id}/apply`, {})
      qc.setQueryData(['doc-batches', id], r.batch)
      qc.invalidateQueries({ queryKey: ['doc-batches'] })
      qc.invalidateQueries({ queryKey: ['today'] })
      qc.invalidateQueries({ queryKey: ['herd'] })
      toast({ text: r.message, tone: r.applied > 0 ? 'ok' : 'info' })
      if (r.check + r.failed > 0) setFilter('check')
    } catch (e) {
      toast({ text: e instanceof ApiError ? e.message : 'Не удалось внести записи', tone: 'danger' })
    } finally {
      setApplying(false)
    }
  }

  async function removeBatch() {
    try {
      await api.del(`/doc-batches/${id}`)
      qc.invalidateQueries({ queryKey: ['doc-batches'] })
      toast({ text: 'Пакет удалён', tone: 'ok' })
      nav('/imports')
    } catch (e) {
      toast({ text: e instanceof ApiError ? e.message : 'Не удалось удалить пакет', tone: 'danger' })
      setConfirmDelete(false)
    }
  }

  if (q.isPending)
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  if (q.error || !b) return <ErrorState error={q.error} onRetry={() => q.refetch()} />

  const c = b.counts
  const countOf = (f: Filter) => (f === 'all' ? c.total : c[f])
  const editPhoto = editing ? files.get(editing.file_id) : undefined

  return (
    <>
      <PageHeader
        eyebrow={
          <Link to="/imports" className="hover:underline">
            Импорт данных
          </Link>
        }
        title={b.title}
        sub="Файлы разобраны на записи. Проверьте строки: внесены будут только готовые, с файлом и строкой как источником."
        actions={
          canWrite && c.applied === 0 && b.files.length > 0 ? (
            confirmDelete ? (
              <>
                <Button variant="danger" onClick={removeBatch}>
                  Удалить пакет
                </Button>
                <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                  Отмена
                </Button>
              </>
            ) : (
              <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={16} aria-hidden /> Удалить пакет
              </Button>
            )
          ) : null
        }
      />
      <div className="space-y-6">
        {canWrite && (
          <DocDropzone
            onFiles={upload}
            busy={uploading}
            title="Добавить файлы в пакет"
            compact={b.files.length > 0}
          />
        )}
        {rejected.length > 0 && (
          <div role="alert" className="rounded-lg border border-[#f1c9c4] bg-danger-soft px-4 py-3">
            <div className="font-medium">Не добавлены:</div>
            <ul className="mt-1 space-y-0.5 text-base">
              {rejected.map((r) => (
                <li key={r.name}>
                  <span className="font-medium">{r.name}</span> — <span>{r.message}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {b.files.length > 0 && (
          <section aria-label="Файлы пакета">
            <h2 className="mb-3 text-lg text-ed-graphite">
              <span>Файлы</span> <span className="tabular-nums text-muted">{num(b.files.length)}</span>
            </h2>
            <ul className="grid grid-cols-3 gap-3 tablet:grid-cols-2 phone:grid-cols-1">
              {b.files.map((f, i) => (
                <FileCard key={f.id} f={f} i={i} batchId={id} canWrite={canWrite} onPhotoRow={setPhotoFor} />
              ))}
            </ul>
          </section>
        )}

        {canWrite && c.total > 0 && (
          <div className="card flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <p className="text-sm text-muted phone:hidden">
              Каждая запись проходит те же проверки, что и ручной ввод. Отменить внесённую запись можно в
              паспорте животного в течение 15 минут.
            </p>
            <Button
              variant="primary"
              size="lg"
              onClick={apply}
              pending={applying}
              disabled={c.ready === 0}
              className="phone:w-full"
            >
              <Check size={18} aria-hidden /> <span>Внести готовые</span>{' '}
              <span className="tabular-nums">{num(c.ready)}</span>
            </Button>
          </div>
        )}

        <Section
          title="Записи из документов"
          aside={
            b.files.length > 1 ? (
              <select
                aria-label="Файл"
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                className="h-9 max-w-[240px] rounded border border-border-strong bg-surface px-2 text-sm"
              >
                <option value="">Все файлы</option>
                {b.files.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            ) : null
          }
        >
          <div
            role="tablist"
            aria-label="Статус строк"
            className="flex gap-1.5 overflow-x-auto border-b border-border px-4 py-3"
          >
            {FILTERS.map((f) => (
              <button
                key={f.value}
                role="tab"
                aria-selected={filter === f.value}
                onClick={() => setFilter(f.value)}
                className={cn(
                  'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm transition-colors',
                  filter === f.value ? 'bg-ed-graphite text-white' : 'bg-sunken text-ink hover:bg-border',
                )}
              >
                <span>{f.label}</span>
                <span className="tabular-nums opacity-70">{num(countOf(f.value))}</span>
              </button>
            ))}
          </div>
          {b.files.length === 0 ? (
            <Empty>Добавьте файлы — записи появятся здесь</Empty>
          ) : rows.length === 0 ? (
            <Empty>
              {filter === 'all' ? 'В файлах не найдено записей о животных' : 'Нет строк с таким статусом'}
            </Empty>
          ) : phone ? (
            <RowCards rows={rows} files={files} batchId={id} canWrite={canWrite} onEdit={setEditing} />
          ) : (
            <RowsTable rows={rows} files={files} batchId={id} canWrite={canWrite} onEdit={setEditing} />
          )}
        </Section>
      </div>

      <DocRowEditor
        batchId={id}
        row={editing}
        photo={editPhoto?.kind === 'image' ? editPhoto : null}
        open={editing !== null}
        onOpenChange={(v) => !v && setEditing(null)}
      />
      <DocRowEditor
        batchId={id}
        row={null}
        newForFile={photoFor}
        photo={photoFor}
        open={photoFor !== null}
        onOpenChange={(v) => !v && setPhotoFor(null)}
      />
    </>
  )
}
