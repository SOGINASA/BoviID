import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Controller, useForm, type FieldValues, type Path, type UseFormReturn } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ApiError } from '@/api/client'
import {
  useAnimal,
  useBulkVetProcedure,
  useCreateEvent,
  useDictionaries,
  usePredictInsemination,
  type InseminationPlanExtra,
  useUndoEvent,
} from '@/api/queries'
import { PredictionPending, PredictionView } from '@/features/passport/PredictionCard'
import { StickyActionBar } from '@/mobile/StickyActionBar'
import { SegmentedControl } from '@/mobile/SegmentedControl'
import { usePhone } from '@/mobile/useMedia'
import { isModelNotReady } from '@/api/predictions'
import { ErrorState } from '@/ui/States'
import type { AnimalDetail, NewEventType, SearchHit } from '@/api/types'
import { useAuth } from '@/app/auth'
import { Button } from '@/ui/Button'
import { AnimalCombobox } from '@/ui/Combobox'
import { Checkbox, Field, Input, Segmented, Select } from '@/ui/Field'
import { NoAccess, PageHeader } from '@/ui/States'
import { Tag } from '@/ui/Tag'
import { useToast } from '@/ui/Toast'
import { addDays, date, dayMonth, inv, num, PHYS_TITLE } from '@/lib/format'
import { EVENT_KINDS, eventKind } from './catalog'
import { VoiceDraftPanel } from '@/features/voice/VoiceDraftPanel'

// ------------------------------------------------------------------ shared

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Укажите дату')

/** Map server `details` onto fields; the rest shows above the button. */
function applyServerError<T extends FieldValues>(form: UseFormReturn<T>, e: unknown): string | null {
  if (e instanceof ApiError) {
    if (e.details) {
      for (const [k, v] of Object.entries(e.details)) form.setError(k as Path<T>, { message: v })
      return null
    }
    return e.message
  }
  return 'Не удалось сохранить. Повторите попытку.'
}

function AnimalCard({ a }: { a: AnimalDetail }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-border bg-sunken px-3 py-2 text-sm">
      <span className="font-mono text-base font-medium">{inv(a.inv)}</span>
      <span>{a.name ?? 'без клички'}</span>
      {a.state.group && <span className="text-muted">{a.state.group}</span>}
      <span className="text-muted">{PHYS_TITLE[a.state.phys]}</span>
      {a.state.lactation_no > 0 && <span className="text-muted">лактация {a.state.lactation_no}</span>}
      {a.state.milk_withhold && <Tag tone="danger">молоко до {dayMonth(a.state.milk_withhold.until)}</Tag>}
      <Link to={`/animals/${a.id}`} className="ml-auto text-accent hover:underline">
        паспорт →
      </Link>
    </div>
  )
}

function AnimalField({
  value,
  onChange,
  error,
  autoFocus,
}: {
  value: SearchHit | null
  onChange: (h: SearchHit | null) => void
  error?: string
  autoFocus?: boolean
}) {
  return (
    <Field label="Животное" error={error} hint="Инв. №, ИНЖ в любом написании или кличка">
      {(id, desc) => (
        <AnimalCombobox
          id={id}
          describedBy={desc}
          value={value}
          onChange={onChange}
          invalid={!!error}
          autoFocus={autoFocus}
        />
      )}
    </Field>
  )
}

function useSelectedAnimal(initialId: string | null) {
  const [hit, setHit] = useState<SearchHit | null>(null)
  const id = hit?.id ?? initialId ?? ''
  const detail = useAnimal(id)
  useEffect(() => {
    if (initialId && detail.data && !hit) {
      const a = detail.data
      setHit({
        id: a.id,
        inv: a.inv,
        inzh: a.inzh,
        name: a.name,
        group: a.state.group,
        status: a.status,
        matched: 'inv',
      })
    }
  }, [initialId, detail.data, hit])
  return { hit, setHit, animal: id ? (detail.data ?? null) : null }
}

interface Done {
  id: string
  animal_id: string
  message: string
}

/** After a save: toast with «Отменить» + back to the working home screen («Сегодня»). */
function useOnSaved(type: NewEventType) {
  const toast = useToast()
  const undo = useUndoEvent()
  const nav = useNavigate()
  return (r: Done) => {
    nav('/today')
    toast({
      text: r.message,
      tone: type === 'treatment' && /молоко/.test(r.message) ? 'danger' : 'ok',
      action: {
        label: 'Отменить',
        onClick: () =>
          undo.mutate(r.id, {
            onSuccess: () => toast({ text: 'Запись отменена', tone: 'info' }),
            onError: (e) => toast({ text: (e as Error).message, tone: 'danger' }),
          }),
      },
    })
  }
}

function FormShell({
  children,
  onSubmit,
  pending,
  error,
  submitLabel,
}: {
  children: ReactNode
  onSubmit: () => void
  pending: boolean
  error: string | null
  submitLabel: string
}) {
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
      className="flex max-w-[560px] flex-col gap-5"
    >
      {children}
      {error && (
        <p
          role="alert"
          className="flex flex-wrap items-center gap-x-1 rounded-lg border border-[#f1c9c4] bg-danger-soft px-3 py-2 text-base"
        >
          {error}
        </p>
      )}
      <StickyActionBar className="flex items-center gap-3 border-t border-border pt-5 phone:border-t-0">
        <Button
          type="submit"
          variant="primary"
          size="lg"
          pending={pending}
          className="tablet:flex-1 phone:h-[50px] phone:rounded-[12px] phone:text-[17px] phone:font-semibold"
        >
          {pending ? 'Сохраняем…' : submitLabel}
        </Button>
        <span className="text-sm text-faint tablet:hidden">Enter — сохранить</span>
      </StickyActionBar>
    </form>
  )
}

const DateField = (
  { form, asOf }: { form: UseFormReturn<any>; asOf: string }, // eslint-disable-line @typescript-eslint/no-explicit-any
) => (
  <Field label="Дата" error={form.formState.errors.date?.message as string | undefined}>
    {(id, d) => (
      <Input
        id={id}
        aria-describedby={d}
        type="date"
        max={asOf}
        {...form.register('date')}
        invalid={!!form.formState.errors.date}
        className="max-w-[220px]"
      />
    )}
  </Field>
)

/** Model hint under the bull choice; quiet when the model is not trained yet. */
function ConceptionHint({
  animalId,
  bullId,
  date: d,
  extra,
}: {
  animalId: string | null
  bullId: string
  date: string
  extra?: InseminationPlanExtra
}) {
  const q = usePredictInsemination(animalId, bullId, d, extra)
  if (!animalId || !bullId) return null
  if (q.isFetching && !q.data) return <div className="skeleton h-10 w-full rounded-lg" aria-hidden />
  if (q.error && !isModelNotReady(q.error)) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (q.data)
    return (
      <div className="rounded-lg border border-border bg-raised px-4 py-3">
        <PredictionView p={q.data} title="Шанс с этим быком" compact />
      </div>
    )
  return <PredictionPending what="Шанс оплодотворения с выбранным быком" />
}

// ------------------------------------------------------------------ forms

function useEventForm<S extends z.ZodTypeAny>(schema: S, defaults: z.infer<S>) {
  return useForm<z.infer<S>>({ resolver: zodResolver(schema), defaultValues: defaults })
}

function TreatmentForm({ initial, asOf }: { initial: string | null; asOf: string }) {
  const dict = useDictionaries()
  const sel = useSelectedAnimal(initial)
  const m = useCreateEvent('treatment')
  const saved = useOnSaved('treatment')
  const [err, setErr] = useState<string | null>(null)
  const schema = z.object({
    date: isoDate,
    diagnosis: z.string().min(1, 'Укажите диагноз'),
    drug: z.string().min(1, 'Выберите препарат'),
    dose: z.string().optional(),
    course_days: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.coerce.number({ invalid_type_error: 'Укажите курс явно' }).int().min(0).max(60),
    ),
    milk_withdrawal_days: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.coerce
        .number({ invalid_type_error: 'Укажите срок ожидания явно' })
        .int()
        .min(0, 'Не меньше 0')
        .max(60),
    ),
  })
  const form = useForm<{
    date: string
    diagnosis: string
    drug: string
    dose: string
    course_days: number | ''
    milk_withdrawal_days: number | ''
  }>({
    resolver: zodResolver(schema),
    defaultValues: {
      date: asOf,
      diagnosis: '',
      drug: '',
      dose: '',
      course_days: 0,
      milk_withdrawal_days: 0,
    },
  })
  const v = form.watch()
  const okFrom =
    v.date && /^\d{4}-\d{2}-\d{2}$/.test(v.date)
      ? addDays(v.date, Number(v.course_days || 0) + Number(v.milk_withdrawal_days || 0))
      : null
  const [animalErr, setAnimalErr] = useState<string>()

  const submit = form.handleSubmit(async (body) => {
    setErr(null)
    if (!sel.hit) return setAnimalErr('Выберите животное')
    try {
      const r = await m.mutateAsync({
        animalId: sel.hit.id,
        body: {
          ...body,
          course_days: Number(body.course_days),
          milk_withdrawal_days: Number(body.milk_withdrawal_days),
        },
      })
      saved(r)
      form.reset({ ...body, diagnosis: '', drug: '', dose: '', course_days: 0, milk_withdrawal_days: 0 })
      sel.setHit(null)
    } catch (e) {
      setErr(applyServerError(form, e))
    }
  })

  return (
    <FormShell onSubmit={submit} pending={m.isPending} error={err} submitLabel="Записать лечение">
      <AnimalField
        value={sel.hit}
        onChange={(h) => (sel.setHit(h), setAnimalErr(undefined))}
        error={animalErr}
        autoFocus={!initial}
      />
      {sel.animal && <AnimalCard a={sel.animal} />}
      {sel.hit && (
        <VoiceDraftPanel
          key={sel.hit.id}
          eventType="treatment"
          animal={sel.hit}
          maxDate={asOf}
          drugs={dict.data?.drugs.map((drug) => drug.name)}
          diagnoses={dict.data?.diagnoses.map((diagnosis) => diagnosis.name)}
          currentValues={v}
          onApply={(draft) => {
            // A spoken drug must not import dosage/duration defaults from its dictionary.
            if (draft.date !== undefined)
              form.setValue('date', draft.date, { shouldDirty: true, shouldValidate: true })
            if (draft.diagnosis !== undefined)
              form.setValue('diagnosis', draft.diagnosis, { shouldDirty: true, shouldValidate: true })
            if (draft.drug !== undefined)
              form.setValue('drug', draft.drug, { shouldDirty: true, shouldValidate: true })
            if (draft.dose !== undefined || draft.drug !== undefined)
              form.setValue('dose', draft.dose ?? '', { shouldDirty: true, shouldValidate: true })
            if (draft.course_days !== undefined || draft.drug !== undefined)
              form.setValue('course_days', draft.course_days ?? '', {
                shouldDirty: true,
                shouldValidate: true,
              })
            if (draft.milk_withdrawal_days !== undefined || draft.drug !== undefined)
              form.setValue('milk_withdrawal_days', draft.milk_withdrawal_days ?? '', {
                shouldDirty: true,
                shouldValidate: true,
              })
          }}
        />
      )}
      <DateField form={form} asOf={asOf} />
      <Field label="Диагноз" error={form.formState.errors.diagnosis?.message}>
        {(id) => (
          <>
            <Input
              id={id}
              list="diagnoses"
              autoComplete="off"
              {...form.register('diagnosis')}
              invalid={!!form.formState.errors.diagnosis}
              placeholder="Мастит (з/л четв.)"
            />
            <datalist id="diagnoses">
              {dict.data?.diagnoses.map((d) => <option key={d.name} value={d.name} />)}
            </datalist>
          </>
        )}
      </Field>
      <Field
        label="Препарат"
        error={form.formState.errors.drug?.message}
        hint="Курс и срок ожидания подставятся из справочника"
      >
        {(id, d) => (
          <Select
            id={id}
            aria-describedby={d}
            invalid={!!form.formState.errors.drug}
            {...form.register('drug', {
              onChange: (e) => {
                const drug = dict.data?.drugs.find((x) => x.name === e.target.value)
                if (drug) {
                  form.setValue('course_days', drug.course_days)
                  form.setValue('milk_withdrawal_days', drug.milk_withdrawal_days)
                  form.setValue('dose', drug.dose ?? '')
                }
              },
            })}
          >
            <option value="">Выберите…</option>
            {dict.data?.drugs.map((d) => (
              <option key={d.name} value={d.name}>
                {d.name}
                {d.milk_withdrawal_days ? ` — ожидание ${d.milk_withdrawal_days} дн.` : ''}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="grid grid-cols-3 gap-4 tablet:grid-cols-2">
        <Field label="Доза" optional>
          {(id) => <Input id={id} {...form.register('dose')} />}
        </Field>
        <Field label="Курс, дн." error={form.formState.errors.course_days?.message}>
          {(id) => (
            <Input id={id} type="number" inputMode="numeric" min={0} {...form.register('course_days')} />
          )}
        </Field>
        <Field label="Ожидание по молоку, дн." error={form.formState.errors.milk_withdrawal_days?.message}>
          {(id) => (
            <Input
              id={id}
              type="number"
              inputMode="numeric"
              min={0}
              {...form.register('milk_withdrawal_days')}
            />
          )}
        </Field>
      </div>
      {Number(v.milk_withdrawal_days) > 0 && okFrom && (
        <p className="flex flex-wrap items-center gap-x-1 rounded-lg border border-[#f1c9c4] bg-danger-soft px-3 py-2 text-base">
          <span className="font-semibold text-danger">Молоко не сдавать до {date(okFrom)}</span>
          <span className="text-ink"> — корова появится в списке оператора «Молоко не сдавать»</span>
        </p>
      )}
    </FormShell>
  )
}

function InseminationForm({ initial, asOf }: { initial: string | null; asOf: string }) {
  const dict = useDictionaries()
  const { me } = useAuth()
  const sel = useSelectedAnimal(initial)
  const m = useCreateEvent('insemination')
  const saved = useOnSaved('insemination')
  const [err, setErr] = useState<string | null>(null)
  const [animalErr, setAnimalErr] = useState<string>()
  const schema = z.object({
    date: isoDate,
    bull_id: z.string().min(1, 'Выберите быка'),
    heat_detection: z.enum(['observation', 'synchronization']),
    sexed: z.boolean(),
    technician: z.string().min(1, 'Укажите техника'),
  })
  const form = useEventForm(schema, {
    date: asOf,
    bull_id: '',
    heat_detection: 'observation',
    sexed: false,
    technician: me.user.full_name,
  })
  const submit = form.handleSubmit(async (body) => {
    setErr(null)
    if (!sel.hit) return setAnimalErr('Выберите животное')
    try {
      saved(await m.mutateAsync({ animalId: sel.hit.id, body }))
      sel.setHit(null)
    } catch (e) {
      setErr(applyServerError(form, e))
    }
  })
  return (
    <FormShell onSubmit={submit} pending={m.isPending} error={err} submitLabel="Записать осеменение">
      <AnimalField
        value={sel.hit}
        onChange={(h) => (sel.setHit(h), setAnimalErr(undefined))}
        error={
          animalErr ?? (form.formState.errors as Record<string, { message?: string }>).animal_id?.message
        }
        autoFocus={!initial}
      />
      {sel.animal && <AnimalCard a={sel.animal} />}
      <DateField form={form} asOf={asOf} />
      <Field label="Бык" error={form.formState.errors.bull_id?.message}>
        {(id) => (
          <Select id={id} {...form.register('bull_id')} invalid={!!form.formState.errors.bull_id}>
            <option value="">Выберите…</option>
            {dict.data?.bulls.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} · {b.code} · {b.breed}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <ConceptionHint
        animalId={sel.hit?.id ?? null}
        bullId={form.watch('bull_id')}
        date={form.watch('date')}
        extra={{
          sexed: form.watch('sexed'),
          heat_detection: form.watch('heat_detection'),
          technician: form.watch('technician'),
        }}
      />
      <Field label="Как выявили охоту">
        {() => (
          <Controller
            control={form.control}
            name="heat_detection"
            render={({ field }) => (
              <Segmented
                name="heat"
                value={field.value}
                onChange={field.onChange}
                options={[
                  { value: 'observation', label: 'Наблюдение' },
                  { value: 'synchronization', label: 'Синхронизация' },
                ]}
              />
            )}
          />
        )}
      </Field>
      <Controller
        control={form.control}
        name="sexed"
        render={({ field }) => (
          <Checkbox label="Семя с заданным полом" checked={field.value} onChange={field.onChange} />
        )}
      />
      <Field label="Техник">
        {(id) => (
          <Select id={id} {...form.register('technician')}>
            {[me.user.full_name, ...(dict.data?.technicians ?? [])]
              .filter((x, i, xs) => xs.indexOf(x) === i)
              .map((t) => (
                <option key={t}>{t}</option>
              ))}
          </Select>
        )}
      </Field>
    </FormShell>
  )
}

function PregnancyCheckForm({ initial, asOf }: { initial: string | null; asOf: string }) {
  const sel = useSelectedAnimal(initial)
  const m = useCreateEvent('pregnancy-check')
  const saved = useOnSaved('pregnancy-check')
  const [err, setErr] = useState<string | null>(null)
  const [animalErr, setAnimalErr] = useState<string>()
  const schema = z.object({
    date: isoDate,
    result: z.enum(['pregnant', 'open'], { errorMap: () => ({ message: 'Выберите результат' }) }),
  })
  const form = useEventForm(schema, { date: asOf, result: undefined as unknown as 'pregnant' })
  const voiceValues = form.watch()
  const r = sel.animal?.state.repro
  const submit = form.handleSubmit(async (body) => {
    setErr(null)
    if (!sel.hit) return setAnimalErr('Выберите животное')
    try {
      saved(await m.mutateAsync({ animalId: sel.hit.id, body }))
      sel.setHit(null)
      form.reset({ date: body.date, result: undefined as unknown as 'pregnant' })
    } catch (e) {
      setErr(applyServerError(form, e))
    }
  })
  return (
    <FormShell onSubmit={submit} pending={m.isPending} error={err} submitLabel="Записать УЗИ">
      <AnimalField
        value={sel.hit}
        onChange={(h) => (sel.setHit(h), setAnimalErr(undefined))}
        error={animalErr}
        autoFocus={!initial}
      />
      {sel.animal && <AnimalCard a={sel.animal} />}
      {sel.hit && (
        <VoiceDraftPanel
          key={sel.hit.id}
          eventType="pregnancy-check"
          animal={sel.hit}
          maxDate={asOf}
          currentValues={voiceValues}
          onApply={(draft) => {
            if (draft.date !== undefined)
              form.setValue('date', draft.date, { shouldDirty: true, shouldValidate: true })
            if (draft.result !== undefined)
              form.setValue('result', draft.result, { shouldDirty: true, shouldValidate: true })
          }}
        />
      )}
      {r?.state === 'inseminated' && r.since && (
        <p className="text-sm text-muted">
          Последнее осеменение {date(r.since)}, {num(r.days ?? 0)} дн. назад
        </p>
      )}
      <DateField form={form} asOf={asOf} />
      <Field label="Результат" error={form.formState.errors.result?.message}>
        {() => (
          <Controller
            control={form.control}
            name="result"
            render={({ field }) => (
              <Segmented
                name="result"
                value={field.value}
                onChange={field.onChange}
                invalid={!!form.formState.errors.result}
                options={[
                  { value: 'pregnant', label: 'Стельная' },
                  { value: 'open', label: 'Яловая' },
                ]}
              />
            )}
          />
        )}
      </Field>
    </FormShell>
  )
}

function CalvingForm({ initial, asOf }: { initial: string | null; asOf: string }) {
  const sel = useSelectedAnimal(initial)
  const m = useCreateEvent('calving')
  const saved = useOnSaved('calving')
  const [err, setErr] = useState<string | null>(null)
  const [animalErr, setAnimalErr] = useState<string>()
  const schema = z
    .object({
      date: isoDate,
      ease: z.enum(['easy', 'assisted', 'difficult']),
      calf_alive: z.boolean(),
      calf_sex: z.enum(['female', 'male']).optional(),
      calf_weight: z.string().optional(),
      calf_inv: z.string().optional(),
    })
    .refine((x) => !x.calf_alive || x.calf_sex, { path: ['calf_sex'], message: 'Укажите пол телёнка' })
  const form = useEventForm(schema, {
    date: asOf,
    ease: 'easy',
    calf_alive: true,
    calf_sex: undefined,
    calf_weight: '',
    calf_inv: '',
  })
  const alive = form.watch('calf_alive')
  const submit = form.handleSubmit(async (body) => {
    setErr(null)
    if (!sel.hit) return setAnimalErr('Выберите корову')
    try {
      saved(await m.mutateAsync({ animalId: sel.hit.id, body }))
      sel.setHit(null)
      form.reset({
        date: body.date,
        ease: 'easy',
        calf_alive: true,
        calf_sex: undefined,
        calf_weight: '',
        calf_inv: '',
      })
    } catch (e) {
      setErr(applyServerError(form, e))
    }
  })
  return (
    <FormShell onSubmit={submit} pending={m.isPending} error={err} submitLabel="Записать отёл">
      <AnimalField
        value={sel.hit}
        onChange={(h) => (sel.setHit(h), setAnimalErr(undefined))}
        error={
          animalErr ?? (form.formState.errors as Record<string, { message?: string }>).animal_id?.message
        }
        autoFocus={!initial}
      />
      {sel.animal && <AnimalCard a={sel.animal} />}
      <DateField form={form} asOf={asOf} />
      <Field label="Ход отёла">
        {() => (
          <Controller
            control={form.control}
            name="ease"
            render={({ field }) => (
              <Segmented
                name="ease"
                value={field.value}
                onChange={field.onChange}
                options={[
                  { value: 'easy', label: 'Лёгкий' },
                  { value: 'assisted', label: 'С помощью' },
                  { value: 'difficult', label: 'Тяжёлый' },
                ]}
              />
            )}
          />
        )}
      </Field>
      <Controller
        control={form.control}
        name="calf_alive"
        render={({ field }) => (
          <Checkbox label="Телёнок жив" checked={field.value} onChange={field.onChange} />
        )}
      />
      {alive && (
        <>
          <Field label="Пол телёнка" error={form.formState.errors.calf_sex?.message}>
            {() => (
              <Controller
                control={form.control}
                name="calf_sex"
                render={({ field }) => (
                  <Segmented
                    name="sex"
                    value={field.value}
                    onChange={field.onChange}
                    invalid={!!form.formState.errors.calf_sex}
                    options={[
                      { value: 'female', label: 'Тёлочка' },
                      { value: 'male', label: 'Бычок' },
                    ]}
                  />
                )}
              />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Вес, кг" optional>
              {(id) => <Input id={id} type="number" inputMode="decimal" {...form.register('calf_weight')} />}
            </Field>
            <Field label="Инв. № телёнка" optional>
              {(id) => (
                <Input id={id} inputMode="numeric" className="font-mono" {...form.register('calf_inv')} />
              )}
            </Field>
          </div>
          <p className="text-sm text-muted">
            Телёнок будет создан в реестре с матерью и датой рождения; ИНЖ присвоите позже.
          </p>
        </>
      )}
    </FormShell>
  )
}

function MovementForm({ initial, asOf }: { initial: string | null; asOf: string }) {
  const dict = useDictionaries()
  const sel = useSelectedAnimal(initial)
  const m = useCreateEvent('movement')
  const saved = useOnSaved('movement')
  const [err, setErr] = useState<string | null>(null)
  const [animalErr, setAnimalErr] = useState<string>()
  const schema = z.object({
    date: isoDate,
    to_group: z.string().min(1, 'Выберите группу'),
    reason: z.string().optional(),
  })
  const form = useEventForm(schema, { date: asOf, to_group: '', reason: '' })
  const voiceValues = form.watch()
  const submit = form.handleSubmit(async (body) => {
    setErr(null)
    if (!sel.hit) return setAnimalErr('Выберите животное')
    try {
      saved(await m.mutateAsync({ animalId: sel.hit.id, body }))
      sel.setHit(null)
      form.reset({ date: body.date, to_group: '', reason: '' })
    } catch (e) {
      setErr(applyServerError(form, e))
    }
  })
  return (
    <FormShell onSubmit={submit} pending={m.isPending} error={err} submitLabel="Перевести">
      <AnimalField
        value={sel.hit}
        onChange={(h) => (sel.setHit(h), setAnimalErr(undefined))}
        error={animalErr}
        autoFocus={!initial}
      />
      {sel.animal && <AnimalCard a={sel.animal} />}
      {sel.hit && (
        <VoiceDraftPanel
          key={sel.hit.id}
          eventType="movement"
          animal={sel.hit}
          maxDate={asOf}
          groups={dict.data?.groups.map((group) => group.name)}
          currentValues={voiceValues}
          onApply={(draft) => {
            if (draft.date !== undefined)
              form.setValue('date', draft.date, { shouldDirty: true, shouldValidate: true })
            if (draft.to_group !== undefined)
              form.setValue('to_group', draft.to_group, { shouldDirty: true, shouldValidate: true })
            if (draft.reason !== undefined)
              form.setValue('reason', draft.reason, { shouldDirty: true, shouldValidate: true })
          }}
        />
      )}
      <DateField form={form} asOf={asOf} />
      <Field
        label={sel.animal?.state.group ? `Куда (сейчас: ${sel.animal.state.group})` : 'Куда'}
        error={form.formState.errors.to_group?.message}
      >
        {(id) => (
          <Select id={id} {...form.register('to_group')} invalid={!!form.formState.errors.to_group}>
            <option value="">Выберите группу…</option>
            {dict.data?.groups.map((g) => (
              <option key={g.name} value={g.name} disabled={g.name === sel.animal?.state.group}>
                {g.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Основание" optional>
        {(id) => (
          <>
            <Input
              id={id}
              list="reasons"
              {...form.register('reason')}
              placeholder="по удою, запуск, лечение…"
            />
            <datalist id="reasons">
              {[
                'по удою',
                'перед отёлом',
                'отёл',
                'запуск',
                'стельность',
                'лечение',
                'после лечения',
                'после карантина',
              ].map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </>
        )}
      </Field>
    </FormShell>
  )
}

function DisposalForm({ initial, asOf }: { initial: string | null; asOf: string }) {
  const dict = useDictionaries()
  const sel = useSelectedAnimal(initial)
  const m = useCreateEvent('disposal')
  const saved = useOnSaved('disposal')
  const [err, setErr] = useState<string | null>(null)
  const [animalErr, setAnimalErr] = useState<string>()
  const schema = z.object({
    date: isoDate,
    kind: z.enum(['sale', 'breeding_sale', 'cull_sale', 'forced_cull', 'death']),
    reason: z.string().min(1, 'Укажите причину'),
    live_weight_kg: z.string().optional(),
    act_no: z.string().min(1, 'Укажите номер акта'),
  })
  const form = useEventForm(schema, {
    date: asOf,
    kind: 'cull_sale',
    reason: '',
    live_weight_kg: '',
    act_no: '',
  })
  const submit = form.handleSubmit(async (body) => {
    setErr(null)
    if (!sel.hit) return setAnimalErr('Выберите животное')
    try {
      saved(await m.mutateAsync({ animalId: sel.hit.id, body }))
      sel.setHit(null)
    } catch (e) {
      setErr(applyServerError(form, e))
    }
  })
  return (
    <FormShell onSubmit={submit} pending={m.isPending} error={err} submitLabel="Оформить выбытие">
      <AnimalField
        value={sel.hit}
        onChange={(h) => (sel.setHit(h), setAnimalErr(undefined))}
        error={animalErr}
        autoFocus={!initial}
      />
      {sel.animal && <AnimalCard a={sel.animal} />}
      <DateField form={form} asOf={asOf} />
      <Field label="Вид выбытия">
        {(id) => (
          <Select id={id} {...form.register('kind')}>
            <option value="sale">Продажа</option>
            <option value="breeding_sale">Продажа на племя</option>
            <option value="cull_sale">Выбраковка (продажа)</option>
            <option value="forced_cull">Вынужденная выбраковка</option>
            <option value="death">Гибель</option>
          </Select>
        )}
      </Field>
      <Field label="Причина" error={form.formState.errors.reason?.message}>
        {(id) => (
          <>
            <Input
              id={id}
              list="disp-reasons"
              {...form.register('reason')}
              invalid={!!form.formState.errors.reason}
            />
            <datalist id="disp-reasons">
              {dict.data?.disposal_reasons.map((r) => <option key={r} value={r} />)}
            </datalist>
          </>
        )}
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Живой вес, кг" optional>
          {(id) => <Input id={id} type="number" inputMode="decimal" {...form.register('live_weight_kg')} />}
        </Field>
        <Field label="Акт №" error={form.formState.errors.act_no?.message}>
          {(id) => (
            <Input
              id={id}
              className="font-mono"
              {...form.register('act_no')}
              invalid={!!form.formState.errors.act_no}
              placeholder="17/26"
            />
          )}
        </Field>
      </div>
    </FormShell>
  )
}

function VetBulkForm({ asOf }: { asOf: string }) {
  const dict = useDictionaries()
  const m = useBulkVetProcedure()
  const toast = useToast()
  const nav = useNavigate()
  const [err, setErr] = useState<string | null>(null)
  const schema = z.object({
    date: isoDate,
    group: z.string().min(1, 'Выберите группу'),
    procedure: z.string().min(1, 'Выберите мероприятие'),
    product: z.string().optional(),
    batch_no: z.string().optional(),
    result: z.enum(['negative', 'positive']).optional(),
  })
  const form = useEventForm(schema, {
    date: asOf,
    group: '',
    procedure: '',
    product: '',
    batch_no: '',
    result: 'negative',
  })
  const proc = dict.data?.procedures.find((p) => p.name === form.watch('procedure'))
  const submit = form.handleSubmit(async (body) => {
    setErr(null)
    try {
      const r = await m.mutateAsync({
        ...body,
        kind: proc?.kind ?? 'test',
        result: proc?.kind === 'test' ? body.result : null,
      })
      toast({ text: r.message, tone: 'ok' })
      nav('/today')
    } catch (e) {
      setErr(applyServerError(form, e))
    }
  })
  return (
    <FormShell onSubmit={submit} pending={m.isPending} error={err} submitLabel="Записать на группу">
      <DateField form={form} asOf={asOf} />
      <Field
        label="Группа"
        error={form.formState.errors.group?.message}
        hint="Мероприятие запишется каждому животному группы, которое сейчас в стаде"
      >
        {(id, d) => (
          <Select
            id={id}
            aria-describedby={d}
            {...form.register('group')}
            invalid={!!form.formState.errors.group}
          >
            <option value="">Выберите группу…</option>
            {dict.data?.groups.map((g) => <option key={g.name}>{g.name}</option>)}
          </Select>
        )}
      </Field>
      <Field label="Мероприятие" error={form.formState.errors.procedure?.message}>
        {(id) => (
          <Select
            id={id}
            invalid={!!form.formState.errors.procedure}
            {...form.register('procedure', {
              onChange: (e) =>
                form.setValue(
                  'product',
                  dict.data?.procedures.find((p) => p.name === e.target.value)?.product ?? '',
                ),
            })}
          >
            <option value="">Выберите…</option>
            {dict.data?.procedures.map((p) => <option key={p.name}>{p.name}</option>)}
          </Select>
        )}
      </Field>
      <div className="grid grid-cols-2 gap-4 tablet:grid-cols-1">
        <Field label="Препарат / метод">{(id) => <Input id={id} {...form.register('product')} />}</Field>
        <Field label="Серия" optional>
          {(id) => <Input id={id} className="font-mono" {...form.register('batch_no')} />}
        </Field>
      </div>
      {proc?.kind === 'test' && (
        <Field label="Результат по группе">
          {() => (
            <Controller
              control={form.control}
              name="result"
              render={({ field }) => (
                <Segmented
                  name="res"
                  value={field.value}
                  onChange={field.onChange}
                  options={[
                    { value: 'negative', label: 'Отрицательно' },
                    { value: 'positive', label: 'Положительно' },
                  ]}
                />
              )}
            />
          )}
        </Field>
      )}
    </FormShell>
  )
}

// ------------------------------------------------------------------ page

export default function NewEventPage() {
  const phone = usePhone()
  const { type = '' } = useParams()
  const [sp] = useSearchParams()
  const { me, can } = useAuth()
  const nav = useNavigate()
  const kind = eventKind(type)
  const initial = sp.get('animal')
  const top = useRef<HTMLDivElement>(null)

  if (!kind) return <NoAccess who="—" />
  if (!can(kind.permission))
    return (
      <NoAccess
        who={
          {
            'vet:write': 'ветврачу',
            'repro:write': 'зоотехнику',
            'calvings:write': 'зоотехнику и оператору',
            'movements:write': 'зоотехнику и оператору',
            'disposal:write': 'руководителю',
          }[kind.permission as string] ?? 'другим ролям'
        }
      />
    )

  const asOf = me.as_of_date
  const props = { initial, asOf }
  const others = EVENT_KINDS.filter((k) => can(k.permission))

  return (
    <div ref={top}>
      <PageHeader
        eyebrow={
          initial ? (
            <Link to={`/animals/${initial}`} className="hover:underline">
              ← Паспорт
            </Link>
          ) : (
            'Внести событие'
          )
        }
        title={kind.title}
        mark={kind.title}
        sub={`Дата по умолчанию — ${date(asOf)}, исполнитель — ${me.user.full_name}`}
      />
      {others.length > 1 && phone && (
        <SegmentedControl
          scroll
          label="Тип события"
          value={type}
          onChange={(v) => nav(`/events/new/${v}${initial ? `?animal=${initial}` : ''}`, { replace: true })}
          options={others.map((k) => ({ value: k.type, label: k.short }))}
          className="mb-6"
        />
      )}
      {others.length > 1 && !phone && (
        <div className="-mt-2 mb-6 flex flex-wrap gap-2" role="tablist" aria-label="Тип события">
          {others.map((k) => (
            <button
              key={k.type}
              role="tab"
              aria-selected={k.type === type}
              onClick={() =>
                nav(`/events/new/${k.type}${initial ? `?animal=${initial}` : ''}`, { replace: true })
              }
              className={
                k.type === type
                  ? 'h-9 rounded-sm bg-accent-soft px-3 text-sm font-medium text-accent tablet:h-11'
                  : 'h-9 rounded-sm px-3 text-sm text-muted hover:bg-sunken hover:text-ink tablet:h-11'
              }
            >
              {k.short}
            </button>
          ))}
        </div>
      )}
      <div key={type}>
        {type === 'treatment' && <TreatmentForm {...props} />}
        {type === 'insemination' && <InseminationForm {...props} />}
        {type === 'pregnancy-check' && <PregnancyCheckForm {...props} />}
        {type === 'calving' && <CalvingForm {...props} />}
        {type === 'movement' && <MovementForm {...props} />}
        {type === 'disposal' && <DisposalForm {...props} />}
        {type === 'vet-bulk' && <VetBulkForm asOf={asOf} />}
      </div>
    </div>
  )
}
