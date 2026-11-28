import { useRef, useState, type KeyboardEvent } from 'react'
import { ArrowRight, ClipboardList, Milk, Stethoscope, Users, type LucideIcon } from 'lucide-react'
import { ButtonLink } from '@/ui/Button'
import { cn } from '@/lib/cn'
import { Container, Mark, SectionHead } from '../shared'

interface Role {
  key: string
  title: string
  icon: LucideIcon
  lead: string
  does: string[]
  cannot?: string
}

// Mirrors the permission matrix of the API (and the demo accounts on /login).
const ROLES: Role[] = [
  {
    key: 'zootech',
    title: 'Зоотехник',
    icon: ClipboardList,
    lead: 'Ведёт стадо и воспроизводство, переносит историю.',
    does: [
      'Реестр и происхождение',
      'Осеменения, УЗИ и отёлы',
      'Списки «Сегодня»: УЗИ, запуск, отёлы',
      'Импорт и разбор спорных записей',
    ],
  },
  {
    key: 'vet',
    title: 'Ветврач',
    icon: Stethoscope,
    lead: 'Лечит и проводит плановые мероприятия.',
    does: [
      'Лечение со сроком ожидания по молоку',
      'Ветмероприятие сразу на группу',
      'Исследования и вакцинации в паспорте',
      'Разбор записей ветжурнала',
    ],
  },
  {
    key: 'operator',
    title: 'Оператор',
    icon: Milk,
    lead: 'Доит, принимает отёлы, переводит животных.',
    does: [
      'Список «Молоко не сдавать» и печать для доильного зала',
      'Отёлы и переводы между группами',
      'Плашка ограничения в паспорте',
    ],
    cannot: 'Осеменения и выбытие оператору не видны — права проверяет сервер.',
  },
  {
    key: 'manager',
    title: 'Руководитель',
    icon: Users,
    lead: 'Смотрит на стадо целиком и отвечает за решения.',
    does: ['Картина стада и неполная история', 'Оформление выбытия', 'Пользователи и журнал изменений'],
  },
]

/** Four roles as an accessible tablist (arrows / Home / End); the panel swaps text only. */
export function Roles({ authed }: { authed: boolean }) {
  const [active, setActive] = useState(0)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  const role = ROLES[active]
  const Icon = role.icon

  const onKey = (e: KeyboardEvent) => {
    const last = ROLES.length - 1
    let next = active
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = active === last ? 0 : active + 1
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = active === 0 ? last : active - 1
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = last
    else return
    e.preventDefault()
    setActive(next)
    tabs.current[next]?.focus()
  }

  return (
    <section
      id="roles"
      aria-labelledby="roles-title"
      className="scroll-mt-20 bg-ed-milk pb-28 tablet:pb-20 phone:pb-16"
    >
      <Container>
        <div className="border-t border-[rgba(51,51,51,0.15)] pt-24 tablet:pt-16 phone:pt-14">
          <SectionHead
            id="roles-title"
            eyebrow="Для команды"
            title={
              <>
                Одна система — <Mark tone="mint">разные рабочие задачи</Mark>
              </>
            }
            lead="Каждый видит и вносит данные в пределах своей работы. Зоотехник, ветврач, оператор и руководитель — четыре демо-входа."
          />

          <div className="reveal mt-12 grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-8 tablet:grid-cols-1 phone:mt-9">
            <div
              role="tablist"
              aria-label="Роли"
              aria-orientation="vertical"
              className="flex flex-col gap-2 tablet:grid tablet:grid-cols-2 phone:grid-cols-2"
            >
              {ROLES.map((r, i) => {
                const on = i === active
                const RIcon = r.icon
                return (
                  <button
                    key={r.key}
                    ref={(el) => (tabs.current[i] = el)}
                    role="tab"
                    id={`role-tab-${r.key}`}
                    aria-selected={on}
                    aria-controls="role-panel"
                    tabIndex={on ? 0 : -1}
                    onClick={() => setActive(i)}
                    onKeyDown={onKey}
                    className={cn(
                      'group flex min-h-[64px] items-center gap-4 rounded-[18px] border px-5 py-4 text-left transition-[background-color,border-color,transform] duration-300 active:scale-[0.98] phone:min-h-[56px] phone:gap-3 phone:px-4',
                      on
                        ? 'border-ed-graphite bg-ed-graphite text-ed-milk'
                        : 'border-[rgba(51,51,51,0.18)] bg-white text-ed-graphite hover:border-ed-graphite',
                    )}
                  >
                    <span
                      className={cn(
                        'grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors phone:h-8 phone:w-8',
                        on ? 'bg-ed-mint text-ed-graphite' : 'bg-ed-milk',
                      )}
                    >
                      <RIcon size={19} aria-hidden />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[18px] font-semibold phone:text-[16px]">{r.title}</span>
                      <span
                        className={cn(
                          'block text-[13px] tablet:hidden',
                          on ? 'text-[#d9d6cf]' : 'text-[#5e5e5e]',
                        )}
                      >
                        {r.lead}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>

            <div
              id="role-panel"
              role="tabpanel"
              aria-labelledby={`role-tab-${role.key}`}
              tabIndex={0}
              className="relative overflow-hidden rounded-[28px] bg-ed-mint p-9 tablet:p-7 phone:rounded-[22px] phone:p-6"
            >
              <span aria-hidden className="absolute -right-12 -top-12 h-44 w-44 rounded-full bg-ed-peach" />
              <div key={role.key} className="relative animate-[enter_420ms_var(--ease-out)_backwards]">
                <span className="grid h-14 w-14 place-items-center rounded-[16px] bg-ed-milk text-ed-graphite">
                  <Icon size={26} aria-hidden />
                </span>
                <h3 className="mt-6 font-display text-[30px] font-semibold text-ed-graphite phone:text-[24px]">
                  {role.title}
                </h3>
                <p className="mt-1 text-[16px] text-ed-graphite">{role.lead}</p>
                <ul className="mt-6 space-y-3">
                  {role.does.map((d, i) => (
                    <li
                      key={d}
                      className="flex gap-3 text-[16px] text-ed-graphite animate-[enter_420ms_var(--ease-out)_backwards]"
                      style={{ animationDelay: `${80 + i * 60}ms` }}
                    >
                      <span aria-hidden className="mt-[9px] h-2 w-2 shrink-0 bg-ed-graphite" />
                      {d}
                    </li>
                  ))}
                </ul>
                {role.cannot && (
                  <p className="mt-5 border-t border-[rgba(51,51,51,0.2)] pt-4 text-[14px] text-ed-graphite">
                    {role.cannot}
                  </p>
                )}
                <ButtonLink
                  to={authed ? '/today' : '/login'}
                  variant="primary"
                  size="lg"
                  className="mt-8 phone:w-full"
                >
                  {authed ? 'Открыть рабочий экран' : 'Войти в демо'} <ArrowRight size={17} aria-hidden />
                </ButtonLink>
              </div>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
