import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { cn } from '@/lib/cn'

const control =
  'block w-full rounded border border-border-strong bg-surface px-3.5 text-md text-ink placeholder:text-faint ' +
  'transition-[border-color,box-shadow,background-color] duration-150 hover:border-faint ' +
  'focus:border-accent focus-visible:shadow-none focus:outline-none focus:ring-4 focus:ring-accent-soft ' +
  'disabled:bg-sunken disabled:text-muted aria-[invalid=true]:border-danger aria-[invalid=true]:ring-danger-soft tablet:text-lg'

interface FieldProps {
  label: string
  hint?: ReactNode
  error?: string
  children: (id: string, describedBy: string | undefined) => ReactNode
  className?: string
  optional?: boolean
}

/** Label above, hint/error below; error replaces hint and is announced. */
export function Field({ label, hint, error, children, className, optional }: FieldProps) {
  const id = useId()
  const descId = `${id}-desc`
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
        {optional && <span className="font-normal text-faint"> · необязательно</span>}
      </label>
      {children(id, error || hint ? descId : undefined)}
      {error ? (
        <p id={descId} role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={descId} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

export const Input = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }
>(function Input({ className, invalid, ...rest }, ref) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(control, 'h-11 tablet:h-12', className)}
      {...rest}
    />
  )
})

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }
>(function Textarea({ className, invalid, ...rest }, ref) {
  return (
    <textarea
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(control, 'min-h-[80px] py-2', className)}
      {...rest}
    />
  )
})

/** Native select: best on tablets, fully accessible, styled to match inputs. */
export const Select = forwardRef<
  HTMLSelectElement,
  SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }
>(function Select({ className, invalid, children, ...rest }, ref) {
  return (
    <div className="relative">
      <select
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cn(control, 'h-11 cursor-pointer appearance-none pr-10 tablet:h-12', className)}
        {...rest}
      >
        {children}
      </select>
      <svg
        aria-hidden
        className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
        viewBox="0 0 16 16"
        fill="none"
      >
        <path
          d="M4 6l4 4 4-4"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  )
})

/** Segmented choice — large touch targets for gloves (pregnant/open, sex, ease). */
export function Segmented<V extends string>({
  value,
  onChange,
  options,
  name,
  invalid,
}: {
  value: V | undefined
  onChange: (v: V) => void
  options: { value: V; label: string }[]
  name: string
  invalid?: boolean
}) {
  return (
    <div role="radiogroup" aria-invalid={invalid || undefined} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value === o.value
        return (
          <label
            key={o.value}
            className={cn(
              'flex h-11 min-w-[104px] cursor-pointer items-center justify-center gap-2 rounded-full border px-5 text-md transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] tablet:h-12',
              on
                ? 'border-accent bg-accent text-white shadow-[0_4px_12px_-4px_rgba(11,110,117,.5)]'
                : 'border-border-strong bg-surface hover:border-accent hover:text-accent-ink',
              'has-[:focus-visible]:shadow-[var(--focus)]',
            )}
          >
            <input
              type="radio"
              className="sr-only"
              name={name}
              value={o.value}
              checked={on}
              onChange={() => onChange(o.value)}
            />
            {on && (
              <svg aria-hidden viewBox="0 0 16 16" className="h-3.5 w-3.5 enter-fade" fill="none">
                <path
                  d="M3 8.5l3 3 7-7"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            {o.label}
          </label>
        )
      })}
    </div>
  )
}

export function Checkbox({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className="group inline-flex cursor-pointer select-none items-center gap-2 text-sm text-ink">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={cn(
          'grid h-[18px] w-[18px] place-items-center rounded-[6px] border transition-[background-color,border-color,transform] duration-150 group-active:scale-90',
          'peer-focus-visible:shadow-[var(--focus)]',
          checked
            ? 'border-accent bg-accent text-white'
            : 'border-border-strong bg-surface group-hover:border-accent',
        )}
      >
        <svg
          viewBox="0 0 16 16"
          className={cn('h-3 w-3 transition-transform duration-150', checked ? 'scale-100' : 'scale-0')}
          fill="none"
        >
          <path
            d="M3 8.5l3 3 7-7"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      {label}
    </label>
  )
}
