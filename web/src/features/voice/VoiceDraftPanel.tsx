import { useEffect, useId, useRef, useState } from 'react'
import { Mic, Square } from 'lucide-react'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Field'
import { date, localCalendarDate, num } from '@/lib/format'
import {
  FIELD_LABELS,
  parseVoiceDraft,
  type DraftContext,
  type DraftField,
  type DraftValues,
  type VoiceDraft,
} from './draft'
import { createSpeechSession, recognitionConstructor, type SpeechSession, type SpeechStatus } from './speech'

interface Props extends Omit<DraftContext, 'referenceDate'> {
  currentValues: Partial<Record<DraftField, string | number | undefined>>
  onApply(values: DraftValues): void
}
function displayValue(field: DraftField, value: string | number) {
  if (field === 'date') return date(String(value))
  if (field === 'result') return value === 'pregnant' ? 'Стельная' : 'Яловая'
  return typeof value === 'number' ? num(value) : value
}

export function VoiceDraftPanel(props: Props) {
  const id = useId()
  const [text, setText] = useState('')
  const [interim, setInterim] = useState('')
  const [language, setLanguage] = useState('ru-RU')
  const [status, setStatus] = useState<SpeechStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<VoiceDraft | null>(null)
  const [reviewed, setReviewed] = useState(false)
  const [applied, setApplied] = useState(false)
  const session = useRef<SpeechSession | null>(null)
  const busy = status === 'listening' || status === 'processing'
  const Constructor = recognitionConstructor()
  useEffect(() => () => session.current?.cancel(), [])
  const currentValuesKey = JSON.stringify(props.currentValues)
  useEffect(() => {
    setReviewed(false)
  }, [currentValuesKey])

  const resetReview = () => {
    setDraft(null)
    setReviewed(false)
    setApplied(false)
  }
  const start = () => {
    if (!Constructor) return
    session.current?.cancel()
    setText('')
    setInterim('')
    setError(null)
    resetReview()
    session.current = createSpeechSession(Constructor, language, {
      onText: (finalText, partialText) => {
        setText(finalText)
        setInterim(partialText)
        resetReview()
      },
      onStatus: setStatus,
      onError: setError,
    })
    session.current.start()
  }
  const parse = () => {
    setError(null)
    try {
      setDraft(parseVoiceDraft(text, { ...props, referenceDate: localCalendarDate() }))
      setReviewed(false)
      setApplied(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось разобрать текст.')
    }
  }
  const entries = draft?.matches ?? []
  const overwrites = entries.filter((entry) => {
    const before = props.currentValues[entry.field]
    return before !== undefined && before !== '' && before !== entry.value
  })
  const apply = () => {
    if (!draft?.canApply || !reviewed || busy || draft.animalId !== props.animal.id) return
    props.onApply(draft.values)
    setApplied(true)
    setReviewed(false)
  }
  return (
    <section
      aria-label="Голосовой черновик"
      className="space-y-3 rounded-lg border border-border bg-sunken p-4"
    >
      <div>
        <h2 className="text-md font-medium">Голосовой черновик</h2>
        <p className="mt-1 text-sm text-muted">
          Продиктуйте одну запись для выбранного животного. Сначала проверьте поля, затем перенесите их в
          форму.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm" htmlFor={`${id}-language`}>
          Язык записи
          <select
            id={`${id}-language`}
            value={language}
            disabled={busy}
            onChange={(e) => setLanguage(e.target.value)}
            className="ml-2 rounded border border-border bg-surface px-2 py-2"
          >
            <option value="ru-RU">Русский</option>
            <option value="kk-KZ">Қазақша</option>
          </select>
        </label>
        {busy ? (
          <Button onClick={() => session.current?.stop()} disabled={status === 'processing'}>
            <Square size={16} aria-hidden />
            {status === 'processing' ? 'Обработка…' : 'Остановить запись'}
          </Button>
        ) : (
          <Button onClick={start} disabled={!Constructor}>
            <Mic size={16} aria-hidden />
            {text ? 'Записать заново' : 'Начать диктовку'}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">
        {Constructor
          ? 'Распознавание выполняет браузер; речь может передаваться его внешнему сервису. Без сети доступность не гарантируется.'
          : 'Распознавание с микрофона здесь недоступно. Введите или вставьте текст ниже.'}
      </p>
      <label className="block text-sm font-medium" htmlFor={`${id}-text`}>
        Текст записи
      </label>
      <textarea
        id={`${id}-text`}
        value={text}
        readOnly={busy}
        maxLength={4000}
        rows={3}
        onChange={(e) => {
          setText(e.target.value)
          setError(null)
          resetReview()
        }}
        placeholder={
          props.eventType === 'treatment'
            ? 'Диагноз: … Препарат: … Доза: … мл. Курс: … дней. Ожидание по молоку: … дней.'
            : props.eventType === 'pregnancy-check'
              ? 'Дата и результат УЗИ: стельная или не стельная.'
              : 'Перевести в … Основание: …'
        }
        className="block w-full resize-y rounded border border-border bg-surface px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-accent"
      />
      <div aria-live="polite" className="text-sm text-muted">
        {busy && (
          <p>
            {status === 'listening' ? 'Слушаю…' : 'Ожидаю итоговый текст…'} {interim}
          </p>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
      </div>
      <p className="text-xs text-muted">
        «Сегодня» и «вчера» считаются от {date(localCalendarDate())}. Доступная дата учёта:{' '}
        {date(props.maxDate)}.
      </p>
      <Button onClick={parse} disabled={busy || !text.trim()} size="sm">
        Разобрать черновик
      </Button>
      {draft && (
        <div className="space-y-3" aria-label="Проверка черновика">
          {entries.length > 0 && (
            <dl className="grid grid-cols-2 gap-2 text-sm phone:grid-cols-1">
              {entries.map((entry) => (
                <div key={entry.field} className="rounded border border-border bg-surface px-3 py-2">
                  <dt className="text-muted">{FIELD_LABELS[entry.field]}</dt>
                  <dd className="font-medium">{displayValue(entry.field, entry.value)}</dd>
                  <dd className="mt-1 text-xs text-muted">В тексте: «{entry.quote}»</dd>
                </div>
              ))}
            </dl>
          )}
          {draft.issues.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {draft.issues.map((issue, index) => (
                <li key={`${issue.code}-${index}`} className={issue.blocking ? 'text-danger' : 'text-muted'}>
                  {issue.message}
                </li>
              ))}
            </ul>
          )}
          {overwrites.length > 0 && (
            <p className="text-sm text-muted">
              В форме будут заменены: {overwrites.map((entry) => FIELD_LABELS[entry.field]).join(', ')}.
            </p>
          )}
          {props.eventType === 'treatment' &&
            draft.values.drug !== undefined &&
            (draft.values.course_days === undefined || draft.values.milk_withdrawal_days === undefined) && (
              <p className="text-sm text-muted">
                Неуказанные курс и срок ожидания будут очищены для ручного заполнения.
              </p>
            )}
          <Checkbox checked={reviewed} onChange={setReviewed} label="Поля и пропуски проверены" />
          <div className="flex flex-wrap items-center gap-3">
            <Button
              onClick={apply}
              disabled={!draft.canApply || !reviewed || busy || applied}
              size="sm"
              variant="primary"
            >
              Перенести в форму
            </Button>
            {applied && (
              <p role="status" className="text-sm text-muted">
                Поля перенесены. Проверьте форму и сохраните запись обычной кнопкой.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
