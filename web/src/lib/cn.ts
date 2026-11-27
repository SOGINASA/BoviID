import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

// tailwind-merge must know our custom font sizes, otherwise `text-sm` and `text-ink`
// are treated as one conflicting group and one of them is dropped.
const merge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['xs', 'sm', 'base', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl'] }],
    },
  },
})

export const cn = (...inputs: ClassValue[]) => merge(clsx(inputs))
