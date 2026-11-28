import { useLang, type Lang } from '@/i18n'
import { cn } from '@/lib/cn'

const OPTIONS: { value: Lang; label: string; title: string }[] = [
  { value: 'ru', label: 'РУС', title: 'Русский' },
  { value: 'kk', label: 'ҚАЗ', title: 'Қазақша' },
]

/** Interface language: Russian / Kazakh. The labels are never translated themselves. */
export function LangSwitch({ className, tone = 'light' }: { className?: string; tone?: 'light' | 'dark' }) {
  const [lang, setLang] = useLang()
  return (
    <div
      role="group"
      aria-label="Тіл / Язык"
      translate="no"
      className={cn(
        'inline-flex shrink-0 items-center rounded-full p-0.5 text-[12px] font-semibold tracking-[0.06em]',
        tone === 'light' ? 'border border-[rgba(51,51,51,0.18)] bg-surface' : 'bg-[rgba(255,255,255,0.12)]',
        className,
      )}
    >
      {OPTIONS.map((o) => {
        const on = lang === o.value
        return (
          <button
            key={o.value}
            type="button"
            lang={o.value}
            title={o.title}
            aria-pressed={on}
            onClick={() => setLang(o.value)}
            className={cn(
              'h-7 min-w-[44px] rounded-full px-2.5 transition-colors duration-200',
              on
                ? 'bg-ed-graphite text-ed-milk'
                : tone === 'light'
                  ? 'text-[#5e5e5e] hover:text-ed-graphite'
                  : 'text-ed-milk/80 hover:text-ed-milk',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
