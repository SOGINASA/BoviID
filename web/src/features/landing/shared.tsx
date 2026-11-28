import type { CSSProperties, ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/client'
import { cn } from '@/lib/cn'
import { num } from '@/lib/format'
import { useCountUp } from '@/lib/motion'
import { Eyebrow } from '@/ui/editorial'

export { Eyebrow, Mark } from '@/ui/editorial'

/** GET /public/overview — the only source of numbers on the landing page (mock and Go API share it). */
export interface Overview {
  animals: number
  in_herd: number
  lactating: number
  sheets: number
  rows: number
  fixed: number
  review: number
  accepted: number
  events: number
  milk_tests: number
  vet_procedures: number
  treatments: number
  period_from: string | null
  period_to: string
  from_calving_log: number
  milk_withhold_now: number
  milk_withhold_drugs: string[]
  pregnant_by_group: { group: string; total: number; pregnant: number }[]
}

export const useOverview = () =>
  useQuery({
    queryKey: ['public-overview'],
    queryFn: () => api.get<Overview>('/public/overview'),
    staleTime: 5 * 60_000,
    retry: 1,
  })

/** Page column + side gutters shared by every section. */
export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('mx-auto w-full max-w-[1240px] px-8 tablet:px-6 phone:px-5', className)}>
      {children}
    </div>
  )
}

/** Section heading: H2 + optional lead, reveal on scroll. */
export function SectionHead({
  eyebrow,
  title,
  lead,
  className,
  id,
}: {
  eyebrow?: ReactNode
  title: ReactNode
  lead?: ReactNode
  className?: string
  id?: string
}) {
  return (
    <div className={cn('reveal max-w-[720px]', className)}>
      {eyebrow && <Eyebrow className="mb-5">{eyebrow}</Eyebrow>}
      <h2
        id={id}
        className="font-display text-[44px] font-semibold leading-[1.08] tracking-[-0.03em] text-ed-graphite tablet:text-[36px] phone:text-[30px]"
      >
        {title}
      </h2>
      {lead && (
        <p className="mt-5 max-w-[60ch] text-lg leading-[1.6] text-[#4d4d4d] phone:text-[16px]">{lead}</p>
      )}
    </div>
  )
}

/** Responsive illustration: WebP at two widths, fixed aspect ratio (no layout shift), lazy below the fold. */
export function Illustration({
  name,
  alt,
  sizes,
  ratio,
  eager,
  className,
  widths,
}: {
  name: string
  alt: string
  sizes: string
  ratio: string
  eager?: boolean
  className?: string
  widths: [number, number]
}) {
  const [small, large] = widths
  return (
    <img
      src={`/landing/${name}-${large}.webp`}
      srcSet={`/landing/${name}-${small}.webp ${small}w, /landing/${name}-${large}.webp ${large}w`}
      sizes={sizes}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={eager ? 'high' : 'auto'}
      style={{ aspectRatio: ratio } as CSSProperties}
      className={cn('block h-auto w-full object-cover', className)}
    />
  )
}

/** Number that counts up when visible. */
export function Counter({ value, digits = 0 }: { value: number; digits?: number }) {
  const { n, ref } = useCountUp(value * 10 ** digits)
  return <span ref={ref as React.RefObject<HTMLSpanElement>}>{num(n / 10 ** digits, digits)}</span>
}
