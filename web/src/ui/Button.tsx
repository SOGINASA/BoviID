import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import { cva, type VariantProps } from 'class-variance-authority'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/cn'

export const buttonStyles = cva(
  'relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded font-medium ' +
    'transition-[background-color,border-color,color,box-shadow,transform] duration-150 active:scale-[0.97] ' +
    'disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary:
          'bg-accent text-white shadow-[0_1px_0_rgba(255,255,255,.18)_inset,0_1px_2px_rgba(11,110,117,.3)] hover:bg-accent-hover hover:shadow-[0_6px_16px_-4px_rgba(11,110,117,.45)]',
        secondary: 'border border-border-strong bg-surface text-ink hover:bg-sunken',
        soft: 'bg-accent-soft text-accent-ink hover:bg-[#cfe7e5]',
        ghost: 'text-ink hover:bg-sunken',
        danger: 'bg-danger text-white hover:brightness-110',
        gold: 'bg-gold text-ink hover:brightness-105 hover:shadow-[0_6px_16px_-4px_rgba(201,162,39,.55)]',
        link: 'h-auto px-0 text-accent underline-offset-4 hover:underline active:scale-100',
      },
      size: {
        sm: 'h-8 rounded-sm px-3 text-sm',
        md: 'h-10 px-4 text-base tablet:h-11',
        lg: 'h-12 px-5 text-md',
        xl: 'h-14 rounded-lg px-7 text-lg',
        icon: 'h-10 w-10 tablet:h-11 tablet:w-11',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
)

type Variants = VariantProps<typeof buttonStyles>

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, Variants {
  pending?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, pending, disabled, children, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(buttonStyles({ variant, size }), className)}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      {...rest}
    >
      {pending && <Loader2 size={16} className="animate-spin" aria-hidden />}
      {children}
    </button>
  )
})

export function ButtonLink({ className, variant, size, ...rest }: LinkProps & Variants) {
  return <Link className={cn(buttonStyles({ variant, size }), className)} {...rest} />
}
