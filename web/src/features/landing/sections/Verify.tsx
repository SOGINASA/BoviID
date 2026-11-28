import { useEffect, useState, type CSSProperties } from 'react'
import QRCode from 'qrcode'
import { EyeOff, ShieldCheck, Users } from 'lucide-react'
import { Container, Mark, SectionHead } from '../shared'

// A visual sample only: the code encodes an obviously-not-real address, no farm data.
const SAMPLE_URL = 'https://boviid.example/verify/obrazec'

function SampleQr() {
  const [svg, setSvg] = useState('')
  useEffect(() => {
    QRCode.toString(SAMPLE_URL, {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#333333', light: '#00000000' },
    }).then(setSvg)
  }, [])
  return (
    <div
      aria-hidden
      className="h-full w-full [&>svg]:h-full [&>svg]:w-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}

const LEVELS = [
  {
    icon: Users,
    title: 'Внутри системы',
    text: 'Специалист видит записи, источники и журнал изменений в пределах своей роли: кто, когда и что внёс.',
    tone: 'bg-ed-mint',
  },
  {
    icon: EyeOff,
    title: 'Снаружи — по QR',
    text: 'Покупатель или проверяющий открывает ограниченную выписку без входа: ИНЖ, происхождение, исследования и вакцинации за 12 месяцев. Лечение и внутренние поля не раскрываются.',
    tone: 'bg-ed-peach',
  },
]

/** Data provenance + QR verification, two levels of access. */
export function Verify() {
  return (
    <section aria-labelledby="verify-title" className="bg-ed-sage py-28 tablet:py-20 phone:py-16">
      <Container>
        <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] items-center gap-16 tablet:grid-cols-1 tablet:gap-12">
          <div>
            <SectionHead
              id="verify-title"
              eyebrow="Выписка и QR"
              title={
                <>
                  Проверяемая выписка <Mark tone="milk">без раскрытия</Mark> внутренней работы
                </>
              }
            />
            <ul className="mt-10 space-y-4">
              {LEVELS.map((l, i) => {
                const Icon = l.icon
                return (
                  <li
                    key={l.title}
                    className="reveal flex gap-5 rounded-[20px] bg-ed-milk p-6 phone:gap-4 phone:p-5"
                    style={{ '--i': i } as CSSProperties}
                  >
                    <span
                      className={`grid h-12 w-12 shrink-0 place-items-center rounded-full border-[1.5px] border-ed-graphite text-ed-graphite ${l.tone}`}
                    >
                      <Icon size={21} aria-hidden />
                    </span>
                    <div>
                      <h3 className="text-[19px] font-semibold text-ed-graphite">{l.title}</h3>
                      <p className="mt-1.5 text-[15px] leading-[1.6] text-[#4d4d4d]">{l.text}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
            <p className="reveal mt-6 flex items-start gap-2 text-[14px] leading-[1.5] text-ed-graphite">
              <ShieldCheck size={17} aria-hidden className="mt-0.5 shrink-0" />
              Выписка — внутренняя справка комплекса и не заменяет ветеринарные сопроводительные документы.
            </p>
          </div>

          {/* a printed extract, drawn in markup */}
          <figure className="reveal mx-auto w-full max-w-[420px]" style={{ '--i': 1 } as CSSProperties}>
            <div className="relative rotate-[-2deg] rounded-[6px] bg-white p-7 shadow-[0_30px_60px_-30px_rgba(51,51,51,0.55)] transition-transform duration-500 hover:rotate-0 phone:p-5">
              <div className="flex items-start justify-between gap-4 border-b-2 border-ed-graphite pb-4">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5e5e5e]">
                    Выписка из паспорта
                  </div>
                  <div className="mt-2 h-3 w-40 rounded-sm bg-[rgba(51,51,51,0.85)]" aria-hidden />
                  <div className="mt-2 h-2 w-28 rounded-sm bg-[rgba(51,51,51,0.25)]" aria-hidden />
                </div>
                <div className="h-[92px] w-[92px] shrink-0 rounded-[6px] border border-[rgba(51,51,51,0.15)] p-1.5">
                  <SampleQr />
                </div>
              </div>
              <div className="mt-5 space-y-3" aria-hidden>
                {[80, 64, 72].map((w, i) => (
                  <div key={i} className="flex items-center justify-between gap-4">
                    <span
                      className="h-2 rounded-sm bg-[rgba(51,51,51,0.2)]"
                      style={{ width: `${w - 30}%` }}
                    />
                    <span className="h-2 w-12 rounded-sm bg-ed-mint" />
                  </div>
                ))}
              </div>
              <div
                className="mt-6 grid grid-cols-2 gap-6 border-t border-[rgba(51,51,51,0.15)] pt-4 text-[11px] text-[#5e5e5e]"
                aria-hidden
              >
                <span>Ветврач ______</span>
                <span>Подпись ______</span>
              </div>
            </div>
            <figcaption className="mt-6 text-center text-[13px] text-ed-graphite">
              Образец оформления. QR ведёт на тестовый адрес, данные животного не показаны.
            </figcaption>
          </figure>
        </div>
      </Container>
    </section>
  )
}
