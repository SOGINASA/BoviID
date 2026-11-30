import { useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import { api, ApiError, API_BASE } from '@/api/client'
import { useDictionaries } from '@/api/queries'
import type { DocRow, DocRowInput, DocRowType } from '@/api/types'
import { Button } from '@/ui/Button'
import { Dialog } from '@/ui/Dialog'
import { Field, Input, Segmented, Select } from '@/ui/Field'
import { useToast } from '@/ui/Toast'
import { localCalendarDate } from '@/lib/format'
import { DISPOSAL_KINDS, DOC_TYPES } from './docFields'

type Fields = Record<string, string | number | boolean>

/** Options from a catalogue, keeping a value that came from the document even if it is not there. */
function options(list: string[], current: unknown) {
  const cur = current === undefined || current === null ? '' : String(current)
  const all = cur && !list.includes(cur) ? [cur, ...list] : list
  return all.map((v) => (
    <option key={v} value={v}>
      {v}
    </option>
  ))
}

/**
 * Edit one draft row, or type a new one from a photo of a paper journal. The server checks it
 * again with the entry-form rules; a remaining problem is shown here and the dialog stays open.
 */
export function DocRowEditor({
  batchId,
  row,
  newForFile,
  photo,
  open,
  onOpenChange,
}: {
  batchId: string
  row: DocRow | null
  /** add a new row to this file (a photo) instead of editing `row` */
  newForFile?: { id: string; name: string } | null
  photo?: { id: string; name: string } | null
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const dict = useDictionaries()
  const today = localCalendarDate()
  const [type, setType] = useState<DocRowType | ''>('')
  const [animal, setAnimal] = useState('')
  const [date, setDate] = useState('')
  const [fields, setFields] = useState<Fields>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [broken, setBroken] = useState(false)

  useEffect(() => {
    if (!open) return
    setType(row?.type ?? '')
    setAnimal(row?.animal_ref ?? '')
    setDate(row?.date ?? '')
    setFields({ ...(row?.fields ?? {}) })
    setProblem(row?.status === 'check' ? row.problem : null)
    setBroken(false)
  }, [open, row])

  const set = (k: string, v: string | number | boolean | undefined) =>
    setFields((f) => {
      const next = { ...f }
      if (v === undefined || v === '') delete next[k]
      else next[k] = v
      return next
    })
  const str = (k: string) => (fields[k] === undefined ? '' : String(fields[k]))
  const numField = (k: string, label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      {(id, d) => (
        <Input
          id={id}
          aria-describedby={d}
          inputMode="numeric"
          value={str(k)}
          onChange={(e) => {
            const v = e.target.value.replace(/[^\d]/g, '')
            set(k, v === '' ? undefined : Number(v))
          }}
        />
      )}
    </Field>
  )
  const textField = (k: string, label: string, optional = true) => (
    <Field label={label} optional={optional}>
      {(id, d) => (
        <Input id={id} aria-describedby={d} value={str(k)} onChange={(e) => set(k, e.target.value)} />
      )}
    </Field>
  )
  const selectField = (k: string, label: string, list: string[], onPick?: (v: string) => void) => (
    <Field label={label}>
      {(id, d) => (
        <Select
          id={id}
          aria-describedby={d}
          value={str(k)}
          onChange={(e) => {
            set(k, e.target.value)
            onPick?.(e.target.value)
          }}
        >
          <option value="">— выберите —</option>
          {options(list, fields[k])}
        </Select>
      )}
    </Field>
  )

  const d = dict.data
  let details: ReactNode = null
  switch (type) {
    case 'insemination':
      details = (
        <>
          {selectField(
            'bull',
            'Бык',
            (d?.bulls ?? []).map((b) => b.name),
          )}
          {selectField('technician', 'Техник', d?.technicians ?? [])}
          <Field label="Выявление охоты">
            {() => (
              <Segmented
                name="heat"
                value={str('heat_detection') || undefined}
                onChange={(v) => set('heat_detection', v)}
                options={[
                  { value: 'observation', label: 'По охоте' },
                  { value: 'synchronization', label: 'Синхронизация' },
                ]}
              />
            )}
          </Field>
        </>
      )
      break
    case 'pregnancy_check':
      details = (
        <Field label="Результат">
          {() => (
            <Segmented
              name="result"
              value={str('result') || undefined}
              onChange={(v) => set('result', v)}
              options={[
                { value: 'pregnant', label: 'Стельная' },
                { value: 'open', label: 'Яловая' },
              ]}
            />
          )}
        </Field>
      )
      break
    case 'calving':
      details = (
        <>
          <Field label="Ход отёла">
            {() => (
              <Segmented
                name="ease"
                value={str('ease') || undefined}
                onChange={(v) => set('ease', v)}
                options={[
                  { value: 'easy', label: 'Лёгкий' },
                  { value: 'assisted', label: 'С помощью' },
                  { value: 'difficult', label: 'Тяжёлый' },
                ]}
              />
            )}
          </Field>
          <Field label="Телёнок">
            {() => (
              <Segmented
                name="alive"
                value={fields.calf_alive === undefined ? undefined : fields.calf_alive ? 'yes' : 'no'}
                onChange={(v) => set('calf_alive', v === 'yes')}
                options={[
                  { value: 'yes', label: 'Живой' },
                  { value: 'no', label: 'Мёртвый' },
                ]}
              />
            )}
          </Field>
          {fields.calf_alive !== false && (
            <>
              <Field label="Пол телёнка">
                {() => (
                  <Segmented
                    name="sex"
                    value={str('calf_sex') || undefined}
                    onChange={(v) => set('calf_sex', v)}
                    options={[
                      { value: 'female', label: 'Тёлочка' },
                      { value: 'male', label: 'Бычок' },
                    ]}
                  />
                )}
              </Field>
              <div className="grid grid-cols-2 gap-4">
                {numField('calf_inv', 'Инв. № телёнка', 'Если уже есть бирка')}
                {numField('calf_weight', 'Вес, кг')}
              </div>
            </>
          )}
        </>
      )
      break
    case 'treatment':
      details = (
        <>
          {selectField(
            'diagnosis',
            'Диагноз',
            (d?.diagnoses ?? []).map((x) => x.name),
          )}
          {selectField(
            'drug',
            'Препарат',
            (d?.drugs ?? []).map((x) => x.name),
            (name) => {
              const drug = d?.drugs.find((x) => x.name === name)
              if (drug) {
                set('course_days', drug.course_days)
                set('milk_withdrawal_days', drug.milk_withdrawal_days)
              }
            },
          )}
          <div className="grid grid-cols-2 gap-4">
            {numField('course_days', 'Курс, дн.')}
            {numField('milk_withdrawal_days', 'Ожидание по молоку, дн.')}
          </div>
          {textField('dose', 'Доза')}
        </>
      )
      break
    case 'vet_procedure':
      details = (
        <>
          {selectField(
            'procedure',
            'Мероприятие',
            (d?.procedures ?? []).map((x) => x.name),
            (name) => {
              const p = d?.procedures.find((x) => x.name === name)
              if (p) set('kind', p.kind)
            },
          )}
          <Field label="Тип">
            {() => (
              <Segmented
                name="kind"
                value={str('kind') || undefined}
                onChange={(v) => set('kind', v)}
                options={[
                  { value: 'test', label: 'Исследование' },
                  { value: 'vaccination', label: 'Вакцинация' },
                ]}
              />
            )}
          </Field>
          {textField('result', 'Результат')}
        </>
      )
      break
    case 'movement':
      details = (
        <>
          {selectField(
            'to_group',
            'Куда перевести',
            (d?.groups ?? []).map((g) => g.name),
          )}
          {textField('reason', 'Основание')}
        </>
      )
      break
    case 'disposal':
      details = (
        <>
          <Field label="Вид выбытия">
            {(id, dd) => (
              <Select
                id={id}
                aria-describedby={dd}
                value={str('kind')}
                onChange={(e) => set('kind', e.target.value)}
              >
                <option value="">— выберите —</option>
                {DISPOSAL_KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {textField('reason', 'Причина')}
        </>
      )
      break
  }

  async function save() {
    setBusy(true)
    const body: DocRowInput = { type, animal_ref: animal, date, fields }
    try {
      const r = newForFile
        ? await api.post<{ row: DocRow }>(`/doc-batches/${batchId}/rows`, { ...body, file_id: newForFile.id })
        : await api.patch<{ row: DocRow }>(`/doc-batches/${batchId}/rows/${row!.id}`, body)
      qc.invalidateQueries({ queryKey: ['doc-batches'] })
      if (r.row.status === 'ready') {
        toast({
          text: newForFile ? 'Запись добавлена и готова к внесению' : 'Строка готова к внесению',
          tone: 'ok',
        })
        onOpenChange(false)
      } else {
        setProblem(r.row.problem)
        if (newForFile) {
          toast({ text: 'Запись добавлена, но требует проверки', tone: 'info' })
          onOpenChange(false)
        }
      }
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : 'Не удалось сохранить')
    } finally {
      setBusy(false)
    }
  }

  const photoSrc = photo ? `${API_BASE}/doc-batches/${batchId}/files/${photo.id}/content` : null

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      width="lg"
      title={newForFile ? 'Запись по фото' : 'Проверка строки'}
      description={
        newForFile ? (
          <>Перепишите одну запись со снимка «{newForFile.name}»</>
        ) : row ? (
          <>
            {row.ref}
            {row.quote ? <span className="mt-1 block font-mono text-xs text-faint">{row.quote}</span> : null}
          </>
        ) : null
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button variant="primary" onClick={save} pending={busy}>
            {newForFile ? 'Добавить запись' : 'Сохранить'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {photoSrc &&
          (broken ? (
            <p className="rounded-xl border border-border bg-sunken px-3 py-4 text-center text-sm text-muted">
              Снимок не открывается в браузере.{' '}
              <a href={photoSrc} className="text-accent underline">
                Скачать файл
              </a>
            </p>
          ) : (
            <a
              href={photoSrc}
              target="_blank"
              rel="noreferrer"
              className="block overflow-hidden rounded-xl border border-border bg-sunken"
            >
              <img
                src={photoSrc}
                alt={`Снимок «${photo!.name}»`}
                onError={() => setBroken(true)}
                className="max-h-[340px] w-full object-contain"
              />
            </a>
          ))}
        {problem && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[#f1d9a8] bg-warning-soft px-3 py-2 text-base text-ink"
          >
            <AlertTriangle size={16} aria-hidden className="mt-0.5 shrink-0 text-warning" />
            <span>{problem}</span>
          </p>
        )}
        <Field label="Что это за запись">
          {(id, dd) => (
            <Select
              id={id}
              aria-describedby={dd}
              value={type}
              onChange={(e) => setType(e.target.value as DocRowType | '')}
            >
              <option value="">— выберите —</option>
              {DOC_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
          <Field label="Животное" hint="Инв. № или ИНЖ">
            {(id, dd) => (
              <Input
                id={id}
                aria-describedby={dd}
                className="font-mono"
                value={animal}
                onChange={(e) => setAnimal(e.target.value)}
                autoComplete="off"
              />
            )}
          </Field>
          <Field label="Дата">
            {(id, dd) => (
              <Input
                id={id}
                aria-describedby={dd}
                type="date"
                max={today}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            )}
          </Field>
        </div>
        {details}
        {row && row.problem?.includes('уже есть в паспорте') && (
          <label className="flex items-center gap-2 text-sm text-muted">
            <input
              type="checkbox"
              checked={fields.confirm_duplicate === true}
              onChange={(e) => set('confirm_duplicate', e.target.checked || undefined)}
            />
            Это другая запись, внести всё равно
          </label>
        )}
      </div>
    </Dialog>
  )
}
