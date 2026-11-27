import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { cn } from '@/lib/cn'

/** Dense data table: 1px borders, sticky header, numbers right-aligned. */
export function Table({ className, children, ...rest }: HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="relative w-full overflow-x-auto">
      <table className={cn('w-full border-collapse text-base', className)} {...rest}>
        {children}
      </table>
    </div>
  )
}

export function THead({ children, sticky = true }: { children: ReactNode; sticky?: boolean }) {
  return <thead className={cn('bg-sunken', sticky && 'sticky top-0 z-10')}>{children}</thead>
}

interface ThProps extends ThHTMLAttributes<HTMLTableCellElement> {
  numeric?: boolean
  sort?: 'asc' | 'desc' | null
  onSort?: () => void
}

export function Th({ numeric, sort, onSort, className, children, ...rest }: ThProps) {
  const inner = onSort ? (
    <button
      type="button"
      onClick={onSort}
      className={cn('inline-flex items-center gap-1 rounded-sm hover:text-ink', numeric && 'flex-row-reverse')}
    >
      {children}
      {sort === 'asc' ? <ArrowUp size={12} aria-hidden /> : sort === 'desc' ? <ArrowDown size={12} aria-hidden /> : null}
    </button>
  ) : (
    children
  )
  return (
    <th
      scope="col"
      aria-sort={sort === 'asc' ? 'ascending' : sort === 'desc' ? 'descending' : undefined}
      className={cn(
        'h-9 whitespace-nowrap border-b border-border px-3 text-left text-sm font-medium text-muted',
        numeric && 'text-right',
        className,
      )}
      {...rest}
    >
      {inner}
    </th>
  )
}

export function Tr({ className, interactive, ...rest }: HTMLAttributes<HTMLTableRowElement> & { interactive?: boolean }) {
  return (
    <tr
      className={cn('border-b border-border last:border-b-0', interactive && 'cursor-pointer hover:bg-bg focus-within:bg-bg', className)}
      {...rest}
    />
  )
}

export function Td({ numeric, mono, className, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean; mono?: boolean }) {
  return (
    <td
      className={cn(
        'h-9 px-3 py-1.5 align-middle tablet:h-11',
        numeric && 'text-right tabular-nums',
        mono && 'font-mono text-sm',
        className,
      )}
      {...rest}
    />
  )
}

export function SkeletonRows({ cols, rows = 8 }: { cols: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, i) => (
        <tr key={i} className="border-b border-border" aria-hidden>
          {Array.from({ length: cols }, (_, j) => (
            <td key={j} className="h-9 px-3 tablet:h-11">
              <div className="skeleton h-3" style={{ width: `${40 + ((i * 7 + j * 13) % 50)}%` }} />
            </td>
          ))}
        </tr>
      ))}
    </>
  )
}

/** Thin horizontal share bar under a number (herd matrix). */
export function ShareBar({ value, total, tone = 'accent' }: { value: number; total: number; tone?: 'accent' | 'warning' | 'danger' | 'ok' }) {
  const w = total ? Math.max(value ? 4 : 0, Math.round((value / total) * 100)) : 0
  const bg = { accent: 'bg-accent', warning: 'bg-warning', danger: 'bg-danger', ok: 'bg-ok' }[tone]
  return (
    <div className="mt-1 h-[3px] w-full bg-sunken" aria-hidden>
      <div className={cn('h-full', bg)} style={{ width: `${w}%` }} />
    </div>
  )
}
