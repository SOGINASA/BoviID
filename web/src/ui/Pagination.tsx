import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from './Button'
import { num } from '@/lib/format'

export function Pagination({
  total,
  limit,
  offset,
  onPage,
}: {
  total: number
  limit: number
  offset: number
  onPage: (page: number) => void
}) {
  const page = Math.floor(offset / limit) + 1
  const pages = Math.max(1, Math.ceil(total / limit))
  if (total <= limit) return null
  return (
    <nav
      aria-label="Страницы"
      className="flex items-center justify-between gap-4 border-t border-border px-5 py-2.5 text-sm text-muted"
    >
      <span>
        {num(offset + 1)}–{num(Math.min(offset + limit, total))} из {num(total)}
      </span>
      <div className="flex items-center gap-1">
        <Button
          size="sm"
          variant="ghost"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          aria-label="Предыдущая страница"
        >
          <ChevronLeft size={16} />
        </Button>
        <span className="rounded-full bg-sunken px-3 py-1 text-ink">
          {page} / {pages}
        </span>
        <Button
          size="sm"
          variant="ghost"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
          aria-label="Следующая страница"
        >
          <ChevronRight size={16} />
        </Button>
      </div>
    </nav>
  )
}
