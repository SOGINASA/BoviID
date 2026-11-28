import type { Config } from 'tailwindcss'

// Tokens live in src/styles/tokens.css; this file only references them.
// The default Tailwind palette is replaced (not extended) on purpose.
const v = (name: string) => `var(--${name})`

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      white: '#fff',
      black: '#000',
      bg: v('bg'),
      surface: v('surface'),
      raised: v('surface-raised'),
      sunken: v('surface-sunken'),
      border: v('border'),
      'border-strong': v('border-strong'),
      ink: v('ink'),
      muted: v('ink-muted'),
      faint: v('ink-faint'),
      accent: { DEFAULT: v('accent'), hover: v('accent-hover'), soft: v('accent-soft'), ink: v('accent-ink') },
      gold: { DEFAULT: v('gold'), soft: v('gold-soft'), ink: v('gold-ink') },
      danger: { DEFAULT: v('danger'), soft: v('danger-soft') },
      warning: { DEFAULT: v('warning'), soft: v('warning-soft') },
      ok: { DEFAULT: v('ok'), soft: v('ok-soft') },
      info: { DEFAULT: v('info'), soft: v('info-soft') },
      ed: { milk: v('ed-milk'), sage: v('ed-sage'), graphite: v('ed-graphite'), mint: v('ed-mint'), peach: v('ed-peach') },
      chart: { 1: v('chart-1'), 2: v('chart-2'), 3: v('chart-3'), 4: v('chart-4'), 5: v('chart-5'), 6: v('chart-6') },
    },
    fontFamily: { sans: v('font-sans'), display: v('font-display'), mono: v('font-mono') },
    borderRadius: {
      none: '0',
      sm: v('radius-sm'),
      DEFAULT: v('radius'),
      lg: v('radius-lg'),
      xl: v('radius-xl'),
      '2xl': v('radius-2xl'),
      full: '9999px',
    },
    boxShadow: { none: 'none', card: v('shadow-card'), lift: v('shadow-lift'), pop: v('shadow-pop') },
    fontSize: {
      xs: ['12px', '16px'],
      sm: ['13px', '18px'],
      base: ['14px', '21px'],
      md: ['15px', '22px'],
      lg: ['17px', '24px'],
      xl: ['20px', '28px'],
      '2xl': ['26px', '32px'],
      '3xl': ['34px', '40px'],
      '4xl': ['44px', '50px'],
      '5xl': ['56px', '60px'],
    },
    extend: {
      screens: { tablet: { max: '1023px' }, phone: { max: '639px' } },
      transitionDuration: { DEFAULT: '180ms' },
      transitionTimingFunction: { DEFAULT: 'cubic-bezier(0.22, 1, 0.36, 1)', out: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    },
  },
  plugins: [],
} satisfies Config
