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
      sunken: v('surface-sunken'),
      border: v('border'),
      'border-strong': v('border-strong'),
      ink: v('ink'),
      muted: v('ink-muted'),
      faint: v('ink-faint'),
      accent: { DEFAULT: v('accent'), hover: v('accent-hover'), soft: v('accent-soft') },
      danger: { DEFAULT: v('danger'), soft: v('danger-soft') },
      warning: { DEFAULT: v('warning'), soft: v('warning-soft') },
      ok: { DEFAULT: v('ok'), soft: v('ok-soft') },
      info: { DEFAULT: v('info'), soft: v('info-soft') },
      chart: { 1: v('chart-1'), 2: v('chart-2'), 3: v('chart-3'), 4: v('chart-4'), 5: v('chart-5'), 6: v('chart-6') },
    },
    fontFamily: { sans: v('font-sans'), mono: v('font-mono') },
    borderRadius: { none: '0', sm: '3px', DEFAULT: '4px', lg: '6px', full: '9999px' }, // больше 6px нет (full — только точки-индикаторы)
    boxShadow: { none: 'none', pop: v('shadow-pop') },
    fontSize: {
      xs: ['12px', '16px'],
      sm: ['13px', '18px'],
      base: ['14px', '20px'],
      lg: ['16px', '24px'],
      xl: ['20px', '28px'],
      '2xl': ['26px', '32px'],
    },
    extend: {
      screens: { tablet: { max: '1023px' } },
      transitionDuration: { DEFAULT: '140ms' },
    },
  },
  plugins: [],
} satisfies Config
