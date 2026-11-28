import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ApiError } from '@/api/client'
import { useCreateAnimal, useDictionaries } from '@/api/queries'
import { Button } from '@/ui/Button'
import { Field, Input, Segmented } from '@/ui/Field'
import { SearchSelect } from '@/ui/SearchSelect'
import { useToast } from '@/ui/Toast'
import { StickyActionBar } from '@/mobile/StickyActionBar'
import { t } from '@/i18n'

/**
 * A new animal in the register: purchase or import, a calf not recorded at calving, a bull.
 * It starts in the chosen group; the passport begins with birth or arrival.
 */
const schema = z
  .object({
    sex: z.enum(['female', 'male'], { errorMap: () => ({ message: t('Укажите пол') }) }),
    origin: z.enum(['own', 'purchase', 'import']),
    birth_date: z.string().optional(),
    arrival_date: z.string().optional(),
    inv: z.string().regex(/^\d{1,6}$/, t('Инв. № — число до 6 цифр')),
    inzh: z.string().optional(),
    name: z.string().max(60).optional(),
    breed: z.string().optional(),
    group: z.string().min(1, t('Выберите группу')),
    origin_country: z.string().optional(),
    dam_inv: z.string().optional(),
    sire_bull_id: z.string().optional(),
  })
  .refine((x) => x.origin !== 'own' || !!x.birth_date, {
    path: ['birth_date'],
    message: t('Укажите дату рождения'),
  })
  .refine((x) => x.origin === 'own' || !!x.arrival_date, {
    path: ['arrival_date'],
    message: t('Укажите дату поступления'),
  })

type Values = z.infer<typeof schema>

export function NewAnimalForm({ asOf }: { asOf: string }) {
  const dict = useDictionaries()
  const m = useCreateAnimal()
  const toast = useToast()
  const nav = useNavigate()
  const [err, setErr] = useState<string | null>(null)
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      sex: undefined,
      origin: 'own',
      birth_date: '',
      arrival_date: '',
      inv: '',
      inzh: '',
      name: '',
      breed: '',
      group: '',
      origin_country: '',
      dam_inv: '',
      sire_bull_id: '',
    },
  })
  const e = form.formState.errors
  const origin = form.watch('origin')

  const submit = form.handleSubmit(async (v) => {
    setErr(null)
    try {
      const r = await m.mutateAsync({ ...v, sex: v.sex })
      toast({ text: r.message, tone: 'ok' })
      nav(`/animals/${r.animal_id}`)
    } catch (x) {
      if (x instanceof ApiError && x.details)
        for (const [k, msg] of Object.entries(x.details)) form.setError(k as keyof Values, { message: msg })
      else setErr(x instanceof ApiError ? x.message : t('Не удалось сохранить. Повторите попытку.'))
    }
  })

  return (
    <form
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault()
        submit()
      }}
      className="flex max-w-[560px] flex-col gap-5"
    >
      <Field label="Пол" error={e.sex?.message}>
        {() => (
          <Controller
            control={form.control}
            name="sex"
            render={({ field }) => (
              <Segmented
                name="sex"
                value={field.value}
                onChange={field.onChange}
                invalid={!!e.sex}
                options={[
                  { value: 'female', label: 'Тёлка / корова' },
                  { value: 'male', label: 'Бычок / бык' },
                ]}
              />
            )}
          />
        )}
      </Field>

      <Field label="Откуда">
        {() => (
          <Controller
            control={form.control}
            name="origin"
            render={({ field }) => (
              <Segmented
                name="origin"
                value={field.value}
                onChange={field.onChange}
                options={[
                  { value: 'own', label: 'Родился на ферме' },
                  { value: 'purchase', label: 'Покупка' },
                  { value: 'import', label: 'Импорт' },
                ]}
              />
            )}
          />
        )}
      </Field>

      <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
        <Field label="Дата рождения" error={e.birth_date?.message} optional={origin !== 'own'}>
          {(id) => (
            <Input id={id} type="date" max={asOf} {...form.register('birth_date')} invalid={!!e.birth_date} />
          )}
        </Field>
        {origin !== 'own' && (
          <Field label="Дата поступления" error={e.arrival_date?.message}>
            {(id) => (
              <Input
                id={id}
                type="date"
                max={asOf}
                {...form.register('arrival_date')}
                invalid={!!e.arrival_date}
              />
            )}
          </Field>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
        <Field label="Инв. №" error={e.inv?.message}>
          {(id) => (
            <Input
              id={id}
              inputMode="numeric"
              className="font-mono"
              {...form.register('inv')}
              invalid={!!e.inv}
            />
          )}
        </Field>
        <Field label="ИНЖ" optional error={e.inzh?.message} hint="KZT и 9 цифр; можно присвоить позже">
          {(id, d) => (
            <Input
              id={id}
              aria-describedby={d}
              className="font-mono"
              placeholder="KZT…"
              {...form.register('inzh')}
              invalid={!!e.inzh}
            />
          )}
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
        <Field label="Кличка" optional>
          {(id) => <Input id={id} {...form.register('name')} />}
        </Field>
        <Field label="Порода" optional>
          {(id) => (
            <Controller
              control={form.control}
              name="breed"
              render={({ field }) => (
                <SearchSelect
                  id={id}
                  value={field.value ?? ''}
                  onChange={field.onChange}
                  allowCustom
                  options={(dict.data?.breeds ?? []).map((b) => ({ value: b, label: b }))}
                />
              )}
            />
          )}
        </Field>
      </div>

      <Field label="Группа" error={e.group?.message}>
        {(id) => (
          <Controller
            control={form.control}
            name="group"
            render={({ field }) => (
              <SearchSelect
                id={id}
                value={field.value}
                onChange={field.onChange}
                invalid={!!e.group}
                placeholder={t('Выберите группу…')}
                options={(dict.data?.groups ?? []).map((g) => ({ value: g.name, label: g.name }))}
              />
            )}
          />
        )}
      </Field>

      {origin !== 'own' && (
        <Field label="Страна происхождения" optional>
          {(id) => <Input id={id} {...form.register('origin_country')} />}
        </Field>
      )}

      <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
        <Field label="Мать, инв. №" optional error={e.dam_inv?.message}>
          {(id) => (
            <Input
              id={id}
              inputMode="numeric"
              className="font-mono"
              {...form.register('dam_inv')}
              invalid={!!e.dam_inv}
            />
          )}
        </Field>
        <Field label="Отец (бык)" optional error={e.sire_bull_id?.message}>
          {(id) => (
            <Controller
              control={form.control}
              name="sire_bull_id"
              render={({ field }) => (
                <SearchSelect
                  id={id}
                  value={field.value ?? ''}
                  onChange={field.onChange}
                  placeholder={t('Кличка или код быка')}
                  options={(dict.data?.bulls ?? []).map((b) => ({
                    value: b.id,
                    label: b.name,
                    hint: [b.code, b.breed].filter(Boolean).join(' · '),
                  }))}
                />
              )}
            />
          )}
        </Field>
      </div>

      {err && (
        <p role="alert" className="rounded-lg border border-[#f1c9c4] bg-danger-soft px-3 py-2 text-base">
          {err}
        </p>
      )}
      <StickyActionBar className="flex items-center gap-3 border-t border-border pt-5 phone:border-t-0">
        <Button
          type="submit"
          variant="primary"
          size="lg"
          pending={m.isPending}
          className="tablet:flex-1 phone:h-[50px] phone:rounded-[12px] phone:text-[17px] phone:font-semibold"
        >
          {m.isPending ? t('Сохраняем…') : t('Добавить в реестр')}
        </Button>
      </StickyActionBar>
    </form>
  )
}
