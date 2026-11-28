import { useState } from 'react'
import { AlertTriangle, Pencil } from 'lucide-react'
import { ApiError } from '@/api/client'
import { useDictionaries, useUpdateAnimal } from '@/api/queries'
import type { AnimalDetail } from '@/api/types'
import { Button } from '@/ui/Button'
import { Dialog } from '@/ui/Dialog'
import { Field, Input, Segmented } from '@/ui/Field'
import { SearchSelect } from '@/ui/SearchSelect'
import { useToast } from '@/ui/Toast'
import { t } from '@/i18n'

type Values = {
  inv: string
  inzh: string
  name: string
  sex: string
  birth_date: string
  breed: string
  dam_inv: string
  sire_bull_id: string
  origin_country: string
}

const LABEL: Record<keyof Values, string> = {
  inv: 'Инв. №',
  inzh: 'ИНЖ',
  name: 'Кличка',
  sex: 'Пол',
  birth_date: 'Дата рождения',
  breed: 'Порода',
  dam_inv: 'Мать, инв. №',
  sire_bull_id: 'Отец (бык)',
  origin_country: 'Страна происхождения',
}

function initial(a: AnimalDetail): Values {
  return {
    inv: a.inv != null ? String(a.inv) : '',
    inzh: a.inzh ?? '',
    name: a.name ?? '',
    sex: a.sex,
    birth_date: a.birth_date ?? '',
    breed: a.breed ?? '',
    dam_inv: a.pedigree?.dam?.animal?.inv != null ? String(a.pedigree.dam.animal.inv) : '',
    sire_bull_id: a.pedigree?.sire?.bull?.id ?? '',
    origin_country: a.origin_country ?? '',
  }
}

/**
 * Correcting the passport card — zootechnician and manager only (the server checks it).
 * Saving goes through an explicit warning that lists every change: the journal keeps the old
 * and new values with the author's name.
 */
export function EditAnimalButton({ a, className }: { a: AnimalDetail; className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} className={className}>
        <Pencil size={16} aria-hidden /> {t('Изменить данные')}
      </Button>
      {open && <EditAnimalDialog a={a} open={open} onOpenChange={setOpen} />}
    </>
  )
}

function EditAnimalDialog({
  a,
  open,
  onOpenChange,
}: {
  a: AnimalDetail
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  const dict = useDictionaries()
  const m = useUpdateAnimal(a.id)
  const toast = useToast()
  const start = initial(a)
  const [v, setV] = useState<Values>(start)
  const [confirm, setConfirm] = useState(false)
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({})
  const [err, setErr] = useState<string | null>(null)

  const bullName = (id: string) => dict.data?.bulls.find((b) => b.id === id)?.name ?? id
  const shown = (k: keyof Values, x: string) =>
    !x
      ? '—'
      : k === 'sex'
        ? t(x === 'female' ? 'Тёлка / корова' : 'Бычок / бык')
        : k === 'sire_bull_id'
          ? bullName(x)
          : x
  const changes = (Object.keys(v) as (keyof Values)[]).filter((k) => v[k].trim() !== start[k].trim())
  const set = (k: keyof Values) => (x: string) => (
    setV((s) => ({ ...s, [k]: x })), setErrors((e) => ({ ...e, [k]: undefined }))
  )

  const save = () => {
    setErr(null)
    const body = Object.fromEntries(changes.map((k) => [k, v[k].trim()]))
    m.mutate(body, {
      onSuccess: (r) => {
        toast({ text: r.message, tone: 'ok' })
        onOpenChange(false)
      },
      onError: (e) => {
        setConfirm(false)
        if (e instanceof ApiError && e.details) setErrors(e.details as Partial<Record<keyof Values, string>>)
        else setErr(e instanceof ApiError ? e.message : t('Не удалось сохранить. Повторите попытку.'))
      },
    })
  }

  const field = (k: keyof Values, input: (id: string) => React.ReactNode, optional = true) => (
    <Field label={LABEL[k]} optional={optional} error={errors[k]}>
      {(id) => input(id)}
    </Field>
  )

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      width="lg"
      title={t('Изменить данные животного')}
      description={t('Доступно зоотехнику и руководителю')}
      footer={
        confirm ? (
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              {t('Назад')}
            </Button>
            <Button variant="danger" pending={m.isPending} onClick={save}>
              {t('Подтвердить изменение')}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t('Отмена')}
            </Button>
            <Button variant="primary" disabled={!changes.length} onClick={() => setConfirm(true)}>
              {t('Сохранить')}
            </Button>
          </>
        )
      }
    >
      {confirm ? (
        <div className="space-y-4">
          <div
            role="alert"
            className="flex gap-3 rounded-lg border border-[#ecd3a0] bg-warning-soft px-4 py-3"
          >
            <AlertTriangle size={20} aria-hidden className="mt-0.5 shrink-0 text-warning" />
            <div className="text-base">
              <p className="font-semibold">{t('Вы меняете данные паспорта')}</p>
              <p className="mt-1 text-sm">
                {t(
                  'Изменение сразу увидят все службы. В журнале изменений сохранятся старые и новые значения, дата и ваше имя.',
                )}
              </p>
            </div>
          </div>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {changes.map((k) => (
              <li
                key={k}
                className="grid grid-cols-[150px_minmax(0,1fr)] gap-3 px-4 py-2.5 text-sm phone:grid-cols-1"
              >
                <span className="text-muted">{t(LABEL[k])}</span>
                <span>
                  <span className="text-muted line-through">{shown(k, start[k])}</span>
                  <span className="mx-2 text-faint">→</span>
                  <span className="font-medium">{shown(k, v[k])}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
          <p className="col-span-2 flex gap-2 rounded-lg bg-sunken px-3 py-2 text-sm text-muted phone:col-span-1">
            <AlertTriangle size={16} aria-hidden className="mt-0.5 shrink-0 text-warning" />
            {t(
              'Исправляйте только ошибки в данных. Группа меняется переводом, выбытие — отдельным событием.',
            )}
          </p>
          {field(
            'inv',
            (id) => (
              <Input
                id={id}
                inputMode="numeric"
                className="font-mono"
                value={v.inv}
                onChange={(e) => set('inv')(e.target.value)}
                invalid={!!errors.inv}
              />
            ),
            false,
          )}
          {field('inzh', (id) => (
            <Input
              id={id}
              className="font-mono"
              placeholder="KZT…"
              value={v.inzh}
              onChange={(e) => set('inzh')(e.target.value)}
              invalid={!!errors.inzh}
            />
          ))}
          {field('name', (id) => (
            <Input id={id} value={v.name} onChange={(e) => set('name')(e.target.value)} />
          ))}
          {field('birth_date', (id) => (
            <Input
              id={id}
              type="date"
              value={v.birth_date}
              onChange={(e) => set('birth_date')(e.target.value)}
              invalid={!!errors.birth_date}
            />
          ))}
          <div className="col-span-2 phone:col-span-1">
            {field(
              'sex',
              () => (
                <Segmented
                  name="edit-sex"
                  value={v.sex}
                  onChange={set('sex')}
                  options={[
                    { value: 'female', label: 'Тёлка / корова' },
                    { value: 'male', label: 'Бычок / бык' },
                  ]}
                />
              ),
              false,
            )}
          </div>
          {field('breed', (id) => (
            <SearchSelect
              id={id}
              value={v.breed}
              onChange={set('breed')}
              invalid={!!errors.breed}
              options={(dict.data?.breeds ?? []).map((b) => ({ value: b, label: b }))}
            />
          ))}
          {field('origin_country', (id) => (
            <Input id={id} value={v.origin_country} onChange={(e) => set('origin_country')(e.target.value)} />
          ))}
          {field('dam_inv', (id) => (
            <Input
              id={id}
              inputMode="numeric"
              className="font-mono"
              value={v.dam_inv}
              onChange={(e) => set('dam_inv')(e.target.value)}
              invalid={!!errors.dam_inv}
            />
          ))}
          {field('sire_bull_id', (id) => (
            <SearchSelect
              id={id}
              value={v.sire_bull_id}
              onChange={set('sire_bull_id')}
              invalid={!!errors.sire_bull_id}
              placeholder={t('Кличка или код быка')}
              options={(dict.data?.bulls ?? []).map((b) => ({
                value: b.id,
                label: b.name,
                hint: [b.code, b.breed].filter(Boolean).join(' · '),
              }))}
            />
          ))}
          {err && (
            <p
              role="alert"
              className="col-span-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger phone:col-span-1"
            >
              {err}
            </p>
          )}
        </div>
      )}
    </Dialog>
  )
}
