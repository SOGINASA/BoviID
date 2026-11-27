/**
 * Brand graphics, all hand-drawn SVG (no raster, scales crisply, prints well).
 * Motif: «қошқар мүйіз» (ram's horn) — the classic Kazakh ornament curl.
 */
import { useId, type SVGProps } from 'react'
import { cn } from '@/lib/cn'

/** One ram's-horn unit: a stem that splits into two inward spirals. viewBox 64×32. */
export const HORN_PATH =
  'M32 31V19C32 9 25 4 18 4C10 4 5 9 5 15C5 21 10 24 14 24C18 24 20 21 20 18C20 15 18 13 16 13 ' +
  'M32 19C32 9 39 4 46 4C54 4 59 9 59 15C59 21 54 24 50 24C46 24 44 21 44 18C44 15 46 13 48 13'

export function Horn({
  className,
  strokeWidth = 3,
  draw,
  ...rest
}: SVGProps<SVGSVGElement> & { draw?: boolean }) {
  return (
    <svg viewBox="0 0 64 32" fill="none" aria-hidden className={cn(draw && 'draw', className)} {...rest}>
      <path
        d={HORN_PATH}
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Logo mark: ear tag (the animal's identity) crowned with ram's horns. */
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden className={className}>
      <rect width="40" height="40" rx="11" fill="var(--accent)" />
      <path
        d="M20 15.5V12.6C20 9.8 17.9 8.2 15.6 8.2C13.2 8.2 11.6 9.9 11.6 11.8C11.6 13.6 13 14.6 14.3 14.6C15.6 14.6 16.3 13.7 16.3 12.8 M20 12.6C20 9.8 22.1 8.2 24.4 8.2C26.8 8.2 28.4 9.9 28.4 11.8C28.4 13.6 27 14.6 25.7 14.6C24.4 14.6 23.7 13.7 23.7 12.8"
        fill="none"
        stroke="var(--gold)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M13 19.5C13 17.6 14.6 16 16.5 16H23.5C25.4 16 27 17.6 27 19.5V28.2C27 29.3 26.5 30.3 25.6 30.9L21.2 33.6C20.5 34.1 19.5 34.1 18.8 33.6L14.4 30.9C13.5 30.3 13 29.3 13 28.2V19.5Z"
        fill="var(--gold)"
      />
      <circle cx="20" cy="20.5" r="1.7" fill="var(--accent)" />
      <path
        d="M16.5 25.5H23.5M16.5 28.5H21.5"
        stroke="var(--accent)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark />
      {!compact && (
        <span className="font-display text-lg font-semibold tracking-tight text-ink">
          Bovi<span className="text-accent">ID</span>
        </span>
      )}
    </span>
  )
}

/** Repeating horn band — a quiet border for headers, footers, empty states. */
export function OrnamentBand({
  className,
  opacity = 1,
  height = 16,
}: {
  className?: string
  opacity?: number
  height?: number
}) {
  const id = useId().replace(/:/g, '')
  return (
    <svg aria-hidden className={cn('block w-full', className)} height={height} style={{ opacity }}>
      <defs>
        <pattern id={`orn-${id}`} width={height * 2} height={height} patternUnits="userSpaceOnUse">
          <path
            d={HORN_PATH}
            transform={`scale(${height / 32})`}
            fill="none"
            stroke="currentColor"
            strokeWidth={3.2}
            strokeLinecap="round"
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#orn-${id})`} />
    </svg>
  )
}

/** Corner rosette — 4 horns around a centre, used on cards and the login panel. */
export function Rosette({ className, strokeWidth = 2.4 }: { className?: string; strokeWidth?: number }) {
  return (
    <svg viewBox="0 0 120 120" fill="none" aria-hidden className={className}>
      {[0, 90, 180, 270].map((r) => (
        <g key={r} transform={`rotate(${r} 60 60) translate(28 4) scale(1)`}>
          <path
            d={HORN_PATH}
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      ))}
      <circle cx="60" cy="60" r="5" stroke="currentColor" strokeWidth={strokeWidth} />
    </svg>
  )
}

/** Hero illustration: a Holstein cow with the yellow ear tag, framed by a horn arch over the steppe. */
export function CowIllustration({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 480 440"
      fill="none"
      role="img"
      aria-label="Корова с ушной биркой ИНЖ"
      className={className}
    >
      {/* steppe sun + horizon */}
      <circle cx="350" cy="120" r="58" fill="var(--gold-soft)" />
      <circle cx="350" cy="120" r="38" fill="var(--gold)" opacity="0.85" />
      <path d="M0 330C80 306 150 314 240 300C330 286 400 300 480 290V440H0Z" fill="var(--accent-soft)" />
      <path d="M0 360C90 344 170 352 260 340C350 328 420 338 480 332V440H0Z" fill="#cfe6e3" />
      {/* horn arch */}
      <g transform="translate(96 30) scale(4.5)" opacity="0.9">
        <path
          d={HORN_PATH}
          stroke="var(--accent)"
          strokeWidth="1.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      {/* cow head */}
      <g transform="translate(110 150)">
        {/* ears */}
        <path
          d="M18 70C-6 62 -10 40 6 36C22 32 42 48 52 60Z"
          fill="#ffffff"
          stroke="var(--ink)"
          strokeWidth="5"
          strokeLinejoin="round"
        />
        <path
          d="M242 70C266 62 270 40 254 36C238 32 218 48 208 60Z"
          fill="var(--ink)"
          stroke="var(--ink)"
          strokeWidth="5"
          strokeLinejoin="round"
        />
        {/* horns */}
        <path
          d="M78 26C70 10 74 -4 86 -8C84 6 90 16 100 22Z"
          fill="#efe9dc"
          stroke="var(--ink)"
          strokeWidth="5"
          strokeLinejoin="round"
        />
        <path
          d="M182 26C190 10 186 -4 174 -8C176 6 170 16 160 22Z"
          fill="#efe9dc"
          stroke="var(--ink)"
          strokeWidth="5"
          strokeLinejoin="round"
        />
        {/* face */}
        <path
          d="M60 40C60 22 88 12 130 12C172 12 200 22 200 40V150C200 196 172 222 130 222C88 222 60 196 60 150Z"
          fill="#ffffff"
          stroke="var(--ink)"
          strokeWidth="5"
        />
        {/* patch */}
        <path
          d="M130 14C162 14 196 22 198 42V112C176 110 150 92 140 66C134 50 128 32 130 14Z"
          fill="var(--ink)"
        />
        {/* eyes */}
        <circle cx="100" cy="96" r="9" fill="var(--ink)" />
        <circle cx="168" cy="96" r="9" fill="#ffffff" />
        <circle cx="103" cy="93" r="2.6" fill="#ffffff" />
        {/* muzzle */}
        <path
          d="M74 156C74 136 98 126 130 126C162 126 186 136 186 156C186 186 162 204 130 204C98 204 74 186 74 156Z"
          fill="#cfe6e3"
          stroke="var(--ink)"
          strokeWidth="5"
        />
        <ellipse cx="108" cy="160" rx="8" ry="11" fill="var(--ink)" />
        <ellipse cx="152" cy="160" rx="8" ry="11" fill="var(--ink)" />
        {/* ear tag */}
        <g transform="translate(-26 56) rotate(-8)">
          <path
            d="M6 10C6 4.5 10.5 0 16 0H40C45.5 0 50 4.5 50 10V40C50 43 48.5 45.8 46 47.5L32 56.5C29.6 58 26.4 58 24 56.5L10 47.5C7.5 45.8 6 43 6 40Z"
            fill="var(--gold)"
            stroke="var(--ink)"
            strokeWidth="4"
          />
          <circle cx="28" cy="12" r="4" fill="var(--ink)" />
          <path d="M16 26H40M16 34H34" stroke="var(--ink)" strokeWidth="3.5" strokeLinecap="round" />
        </g>
      </g>
      {/* passport card peeking */}
      <g transform="translate(300 250) rotate(6)">
        <rect width="150" height="96" rx="14" fill="#ffffff" stroke="var(--border-strong)" strokeWidth="2" />
        <rect x="14" y="14" width="56" height="10" rx="5" fill="var(--accent)" />
        <rect x="14" y="34" width="110" height="7" rx="3.5" fill="var(--surface-sunken)" />
        <rect x="14" y="48" width="90" height="7" rx="3.5" fill="var(--surface-sunken)" />
        <rect x="14" y="66" width="44" height="16" rx="8" fill="var(--ok-soft)" />
        <rect x="64" y="66" width="52" height="16" rx="8" fill="var(--gold-soft)" />
      </g>
    </svg>
  )
}

/** Small decorative horn pair placed in empty states and section ends. */
export function HornDivider({ className }: { className?: string }) {
  return (
    <div className={cn('flex items-center gap-3 text-gold', className)} aria-hidden>
      <span className="h-px flex-1 bg-border" />
      <Horn className="h-4 w-8" strokeWidth={3.2} />
      <span className="h-px flex-1 bg-border" />
    </div>
  )
}
