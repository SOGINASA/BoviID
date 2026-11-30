import { useRef, useState } from 'react'
import { Camera, FileImage, FileSpreadsheet, FileText, FileType, Upload } from 'lucide-react'
import { Button } from '@/ui/Button'
import { cn } from '@/lib/cn'
import { ACCEPT } from './docFields'

const FORMATS = [
  { icon: FileSpreadsheet, label: 'Excel .xlsx' },
  { icon: FileType, label: 'CSV' },
  { icon: FileText, label: 'Word .docx' },
  { icon: FileText, label: 'Текст .txt' },
  { icon: FileImage, label: 'Фото листа' },
]

/**
 * Drop zone for many files at once: drag them in, pick them, or photograph a paper sheet
 * with the phone camera. Files are handed over as one list.
 */
export function DocDropzone({
  onFiles,
  busy,
  title = 'Перетащите файлы сюда',
  compact,
}: {
  onFiles: (files: File[]) => void
  busy?: boolean
  title?: string
  compact?: boolean
}) {
  const pick = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState(false)
  const take = (list: FileList | null) => {
    const files = list ? Array.from(list) : []
    if (files.length) onFiles(files)
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setDrag(true)
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        if (!busy) take(e.dataTransfer.files)
      }}
      className={cn(
        'rounded-[20px] border-2 border-dashed transition-[background-color,border-color] duration-150',
        compact ? 'px-4 py-4' : 'px-6 py-6',
        drag ? 'border-accent bg-accent-soft' : 'border-border-strong bg-surface',
      )}
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
        <span
          aria-hidden
          className={cn(
            'grid shrink-0 place-items-center rounded-full border-[1.5px] border-ed-graphite bg-ed-mint text-ed-graphite',
            compact ? 'h-10 w-10' : 'h-12 w-12',
          )}
        >
          <Upload size={compact ? 18 : 20} />
        </span>
        <div className="min-w-0 flex-1 basis-[260px]">
          <div className="font-display text-lg font-semibold">{title}</div>
          <div className="text-sm text-muted">
            Можно несколько сразу. Таблицы и тексты разбираются на записи, фото листа — для ввода по снимку.
          </div>
          {!compact && (
            <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Подходят форматы">
              {FORMATS.map(({ icon: Icon, label }) => (
                <li
                  key={label}
                  className="inline-flex items-center gap-1.5 rounded-full bg-sunken px-2.5 py-1 text-sm text-ink"
                >
                  <Icon size={14} aria-hidden className="text-muted" />
                  {label}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap gap-2 phone:w-full">
          <input
            ref={pick}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              take(e.target.files)
              e.target.value = ''
            }}
          />
          <input
            ref={camera}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              take(e.target.files)
              e.target.value = ''
            }}
          />
          <Button
            variant="primary"
            onClick={() => pick.current?.click()}
            pending={busy}
            className="phone:flex-1"
          >
            <Upload size={16} aria-hidden /> {busy ? 'Загружаем…' : 'Выбрать файлы'}
          </Button>
          <Button onClick={() => camera.current?.click()} disabled={busy} className="phone:flex-1">
            <Camera size={16} aria-hidden /> Снять лист
          </Button>
        </div>
      </div>
    </div>
  )
}
