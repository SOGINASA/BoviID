import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { ApiError } from '@/api/client'
import { useCreateGroup, useDeleteGroup, useGroups, useUpdateGroup } from '@/api/queries'
import type { GroupKind, HerdGroup } from '@/api/types'
import { useAuth } from '@/app/auth'
import { Button } from '@/ui/Button'
import { Input, Select } from '@/ui/Field'
import { ErrorState, PageHeader, Section } from '@/ui/States'
import { SkeletonRows, Table, Td, Th, THead, Tr } from '@/ui/Table'
import { useToast } from '@/ui/Toast'
import { num } from '@/lib/format'
import { t } from '@/i18n'

export const GROUP_KIND_TITLE: Record<GroupKind, string> = {
  calves: 'Телята',
  heifers: 'Молодняк',
  maternity: 'Родильное',
  lactating: 'Дойные',
  dry: 'Сухостой',
  hospital: 'Госпиталь',
  quarantine: 'Карантин',
}
const KINDS = Object.keys(GROUP_KIND_TITLE) as GroupKind[]

const message = (e: unknown) =>
  e instanceof ApiError
    ? e.details
      ? Object.values(e.details).join('; ')
      : e.message
    : t('Не удалось сохранить')

function KindSelect({
  value,
  onChange,
  id,
}: {
  value: GroupKind
  onChange: (k: GroupKind) => void
  id?: string
}) {
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value as GroupKind)} className="h-10">
      {KINDS.map((k) => (
        <option key={k} value={k}>
          {GROUP_KIND_TITLE[k]}
        </option>
      ))}
    </Select>
  )
}

function Row({ g, editable }: { g: HerdGroup; editable: boolean }) {
  const upd = useUpdateGroup()
  const del = useDeleteGroup()
  const toast = useToast()
  const [edit, setEdit] = useState(false)
  const [name, setName] = useState(g.name)
  const [confirm, setConfirm] = useState(false)

  const save = () =>
    upd.mutate(
      { id: g.id, name: name.trim() },
      {
        onSuccess: () => (setEdit(false), toast({ text: t('Группа сохранена'), tone: 'ok' })),
        onError: (e) => toast({ text: message(e), tone: 'danger' }),
      },
    )

  return (
    <Tr>
      <Td className="font-medium">
        {edit ? (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              save()
            }}
          >
            <Input
              autoFocus
              aria-label={t('Название группы')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-10 max-w-[260px]"
            />
            <Button
              type="submit"
              size="sm"
              variant="primary"
              pending={upd.isPending}
              aria-label={t('Сохранить')}
            >
              <Check size={16} aria-hidden />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => (setEdit(false), setName(g.name))}
              aria-label={t('Отмена')}
            >
              <X size={16} aria-hidden />
            </Button>
          </form>
        ) : (
          <Link to={`/animals?group=${encodeURIComponent(g.name)}`} className="hover:underline">
            {g.name}
          </Link>
        )}
      </Td>
      <Td className="w-[220px]">
        {editable ? (
          <KindSelect
            value={g.kind}
            onChange={(kind) =>
              upd.mutate({ id: g.id, kind }, { onError: (e) => toast({ text: message(e), tone: 'danger' }) })
            }
          />
        ) : (
          (GROUP_KIND_TITLE[g.kind] ?? g.kind)
        )}
      </Td>
      <Td numeric className="font-medium">
        {num(g.animals)}
      </Td>
      {editable && (
        <Td className="w-[230px] text-right">
          {confirm ? (
            <span className="inline-flex items-center gap-2">
              <span className="text-sm">{t('Удалить группу?')}</span>
              <Button
                size="sm"
                variant="danger"
                pending={del.isPending}
                onClick={() =>
                  del.mutate(g.id, {
                    onSuccess: () => toast({ text: `${t('Группа удалена')}: ${g.name}`, tone: 'info' }),
                    onError: (e) => (setConfirm(false), toast({ text: message(e), tone: 'danger' })),
                  })
                }
              >
                {t('Удалить')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
                {t('Нет')}
              </Button>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              <Button size="sm" variant="ghost" onClick={() => setEdit(true)}>
                <Pencil size={15} aria-hidden /> {t('Переименовать')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={g.animals > 0}
                title={g.animals > 0 ? t('Сначала переведите животных в другую группу') : undefined}
                onClick={() => setConfirm(true)}
                aria-label={`${t('Удалить')} ${g.name}`}
              >
                <Trash2 size={15} aria-hidden />
              </Button>
            </span>
          )}
        </Td>
      )}
    </Tr>
  )
}

export default function GroupsPage() {
  const { can } = useAuth()
  const editable = can('groups:write')
  const q = useGroups()
  const create = useCreateGroup()
  const toast = useToast()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<GroupKind>('lactating')
  const [err, setErr] = useState<string | null>(null)

  const add = (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    create.mutate(
      { name: name.trim(), kind },
      {
        onSuccess: (g) => (setName(''), toast({ text: `${t('Группа добавлена')}: ${g.name}`, tone: 'ok' })),
        onError: (x) => setErr(message(x)),
      },
    )
  }

  const total = (q.data ?? []).reduce((s, g) => s + g.animals, 0)
  return (
    <>
      <PageHeader
        eyebrow={
          <Link to="/herd" className="hover:underline">
            ← Стадо
          </Link>
        }
        title="Группы стада"
        mark="Группы"
        sub="Группа задаёт место животного в работе фермы. Удалить можно только пустую группу; история переводов при переименовании сохраняется."
      />
      {editable && (
        <Section title="Новая группа" className="mb-6">
          <form onSubmit={add} className="flex flex-wrap items-end gap-3 px-5 py-4">
            <label className="flex min-w-[220px] flex-1 flex-col gap-1.5 text-sm font-medium">
              {t('Название')}
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('Например, Дойное 3')}
              />
            </label>
            <label className="flex w-[220px] flex-col gap-1.5 text-sm font-medium phone:w-full">
              {t('Тип')}
              <KindSelect value={kind} onChange={setKind} />
            </label>
            <Button type="submit" variant="primary" pending={create.isPending} disabled={!name.trim()}>
              <Plus size={16} aria-hidden /> {t('Добавить группу')}
            </Button>
            {err && (
              <p role="alert" className="w-full text-sm text-danger">
                {err}
              </p>
            )}
          </form>
        </Section>
      )}
      <Section
        title="Группы"
        aside={q.data && <span className="text-sm text-muted">{`${num(total)} ${t('гол. в стаде')}`}</span>}
      >
        {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} className="m-3" />}
        <div className="overflow-x-auto">
          <Table>
            <THead sticky={false}>
              <tr>
                <Th>Группа</Th>
                <Th>Тип</Th>
                <Th numeric>В стаде</Th>
                {editable && <Th />}
              </tr>
            </THead>
            <tbody>
              {q.isPending && <SkeletonRows rows={8} cols={editable ? 4 : 3} />}
              {q.data?.map((g) => <Row key={g.id} g={g} editable={editable} />)}
            </tbody>
          </Table>
        </div>
      </Section>
    </>
  )
}
