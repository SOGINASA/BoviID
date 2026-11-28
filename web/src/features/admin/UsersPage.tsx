import { useAuth } from '@/app/auth'
import { useUpdateUser, useUsers } from '@/api/queries'
import { Button } from '@/ui/Button'
import { ErrorState, PageHeader, Section } from '@/ui/States'
import { SkeletonRows, Table, Td, Th, THead, Tr } from '@/ui/Table'
import { Tag } from '@/ui/Tag'
import { useToast } from '@/ui/Toast'
import { ROLE_TITLE } from '@/lib/format'

const RIGHTS: Record<string, string> = {
  zootech: 'Реестр, осеменения, УЗИ, отёлы, перемещения, импорт',
  vet: 'Лечение, ветмероприятия, разбор ветзаписей',
  operator: 'Отёлы, перемещения, «молоко не сдавать»',
  manager: 'Всё на чтение, выбытие, пользователи, журнал',
  admin: 'Развёртывание',
}

export default function UsersPage() {
  const { me } = useAuth()
  const q = useUsers()
  const upd = useUpdateUser()
  const toast = useToast()
  return (
    <>
      <PageHeader
        title="Пользователи"
        mark="Пользователи"
        sub="Права задаются ролью и проверяются на сервере. Отключённый сотрудник не может войти, его записи в истории сохраняются."
      />
      <Section title="Сотрудники">
        {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} className="m-3" />}
        <Table>
          <THead sticky={false}>
            <tr>
              <Th>ФИО</Th>
              <Th>Логин</Th>
              <Th>Роль</Th>
              <Th>Что может</Th>
              <Th>Статус</Th>
              <Th />
            </tr>
          </THead>
          <tbody>
            {q.isPending && <SkeletonRows cols={6} rows={4} />}
            {q.data?.map((u) => (
              <Tr key={u.id}>
                <Td className="font-medium">{u.full_name}</Td>
                <Td mono>{u.login}</Td>
                <Td>{ROLE_TITLE[u.role]}</Td>
                <Td className="text-sm text-muted">{RIGHTS[u.role]}</Td>
                <Td>{u.active ? <Tag tone="ok">активен</Tag> : <Tag>отключён</Tag>}</Td>
                <Td className="text-right">
                  {u.id !== me.user.id && (
                    <Button
                      size="sm"
                      variant="ghost"
                      pending={upd.isPending && upd.variables?.id === u.id}
                      onClick={() =>
                        upd.mutate(
                          { id: u.id, active: !u.active },
                          {
                            onSuccess: (r) =>
                              toast({
                                text: `${r.full_name}: ${r.active ? 'доступ включён' : 'доступ отключён'}`,
                                tone: 'ok',
                              }),
                            onError: (e) => toast({ text: (e as Error).message, tone: 'danger' }),
                          },
                        )
                      }
                    >
                      {u.active ? 'Отключить' : 'Включить'}
                    </Button>
                  )}
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </Section>
    </>
  )
}
