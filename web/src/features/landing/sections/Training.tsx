import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowUpRight, Check, Play } from 'lucide-react'
import { Container, Mark, SectionHead } from '../shared'

/** Recorded staff training on YouTube. The first one plays by itself (muted) when it comes into view. */
const MAIN = { id: '8MJGnbDd_W0', title: 'Как работать в BoviID' }
const SECOND = { id: 'YQzmHyrOrT0', title: 'Android-приложение BoviID' }

const READY = [
  [
    'Обучение записано',
    'Видеоинструкции для сотрудников: смотреть с телефона, пересматривать сколько нужно.',
  ],
  ['Веб, iOS и Android', 'Сайт открывается в браузере, приложения ставятся по ссылке из релиза на GitHub.'],
  ['Русский и казахский', 'Язык переключается одной кнопкой на любом экране.'],
  ['Работает в коровнике', 'Приложение для iPhone сохраняет записи без сети и отправляет их само.'],
  ['Данные фермы уже внутри', 'История перенесена из журналов, спорные записи отмечены для специалистов.'],
  [
    'Новые журналы — любым файлом',
    'Excel, Word, текст или фото листа: записи проверяются и попадают в паспорт.',
  ],
] as const

const embed = (id: string, autoplay: boolean) =>
  `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1&playsinline=1` +
  (autoplay ? `&autoplay=1&mute=1&loop=1&playlist=${id}` : '&autoplay=1')

/** Main video: mounted once the block is on screen, then autoplays muted (browsers allow only that). */
function MainVideo() {
  const box = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setVisible(true)
          io.disconnect()
        }
      },
      { rootMargin: '200px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  const reduce =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  return (
    <div
      ref={box}
      className="relative aspect-video overflow-hidden rounded-[28px] border-[1.5px] border-ed-graphite bg-ed-graphite shadow-[0_24px_60px_-28px_rgba(51,51,51,0.55)] phone:rounded-[20px]"
    >
      {visible ? (
        <iframe
          src={embed(MAIN.id, !reduce)}
          title={MAIN.title}
          className="absolute inset-0 h-full w-full"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          loading="lazy"
        />
      ) : (
        <img
          src={`https://i.ytimg.com/vi/${MAIN.id}/hqdefault.jpg`}
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-80"
          loading="lazy"
        />
      )}
    </div>
  )
}

/** Second video: a cover until it is asked for, so the page stays light. */
function LiteVideo({ id, title }: { id: string; title: string }) {
  const [on, setOn] = useState(false)
  return (
    <div className="relative aspect-video overflow-hidden rounded-[20px] border-[1.5px] border-ed-graphite bg-ed-graphite">
      {on ? (
        <iframe
          src={embed(id, false)}
          title={title}
          className="absolute inset-0 h-full w-full"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
        />
      ) : (
        <button
          type="button"
          onClick={() => setOn(true)}
          className="group absolute inset-0 h-full w-full"
          aria-label={`Смотреть: ${title}`}
        >
          <img
            src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`}
            alt=""
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          />
          <span
            aria-hidden
            className="absolute left-1/2 top-1/2 grid h-16 w-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-ed-mint text-ed-graphite shadow-lg transition-transform duration-200 group-hover:scale-110"
          >
            <Play size={26} fill="currentColor" />
          </span>
        </button>
      )}
    </div>
  )
}

/** Staff training and the «ready to use» checklist, near the end of the home page. */
export function Training() {
  return (
    <section aria-labelledby="training-title" className="bg-ed-milk pt-28 tablet:pt-20 phone:pt-16">
      <Container>
        <SectionHead
          id="training-title"
          eyebrow="Обучение сотрудников"
          title={
            <>
              Готовый продукт — <Mark>обучение уже записано</Mark>
            </>
          }
          lead="Ферма получает не прототип, а рабочий инструмент: приложения, перенесённые данные и видеоинструкции для персонала. Новый сотрудник смотрит ролик и в тот же день вносит записи сам."
        />

        <div className="mt-12 grid grid-cols-[1.6fr_1fr] gap-8 tablet:grid-cols-1">
          <figure className="reveal min-w-0">
            <MainVideo />
            <figcaption className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[17px] font-semibold text-ed-graphite">{MAIN.title}</span>
              <a
                href={`https://youtu.be/${MAIN.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[15px] text-accent underline-offset-4 hover:underline"
              >
                Открыть на YouTube <ArrowUpRight size={16} aria-hidden />
              </a>
            </figcaption>
          </figure>

          <div className="reveal flex min-w-0 flex-col gap-4" style={{ '--i': 1 } as CSSProperties}>
            <LiteVideo id={SECOND.id} title={SECOND.title} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[17px] font-semibold text-ed-graphite">{SECOND.title}</span>
              <a
                href={`https://youtu.be/${SECOND.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[15px] text-accent underline-offset-4 hover:underline"
              >
                YouTube <ArrowUpRight size={16} aria-hidden />
              </a>
            </div>
            <a
              href="https://github.com/SOGINASA/BoviID/releases/latest"
              target="_blank"
              rel="noreferrer"
              className="mt-auto flex items-center justify-between gap-3 rounded-[20px] bg-ed-sage px-5 py-4 text-ed-graphite transition-transform duration-200 hover:-translate-y-0.5"
            >
              <span>
                <span className="block text-[17px] font-semibold">Скачать приложения</span>
                <span className="block text-[14px]">Android .apk и iOS — в релизе на GitHub</span>
              </span>
              <ArrowUpRight size={22} aria-hidden />
            </a>
          </div>
        </div>

        <ul className="mt-14 grid grid-cols-3 gap-x-8 gap-y-8 border-t border-[rgba(51,51,51,0.18)] pt-10 tablet:grid-cols-2 phone:grid-cols-1">
          {READY.map(([t, d], i) => (
            <li key={t} className="reveal flex gap-4" style={{ '--i': i } as CSSProperties}>
              <span
                aria-hidden
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-[1.5px] border-ed-graphite bg-ed-mint text-ed-graphite"
              >
                <Check size={18} strokeWidth={2.4} />
              </span>
              <span>
                <span className="block text-[18px] font-semibold text-ed-graphite">{t}</span>
                <span className="mt-1 block text-[15px] leading-[1.55] text-[#4d4d4d]">{d}</span>
              </span>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  )
}
