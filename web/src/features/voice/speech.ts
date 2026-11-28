/** Browser speech adapter. Recording is started only by an explicit user action. */
export type SpeechStatus = 'listening' | 'processing' | 'idle' | 'error'
interface SpeechResult {
  isFinal: boolean
  [index: number]: { transcript: string }
}
export interface SpeechResultEvent {
  results: { length: number; [index: number]: SpeechResult }
}
export interface BrowserRecognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  onresult: ((event: SpeechResultEvent) => void) | null
  start(): void
  stop(): void
  abort(): void
}
export type RecognitionConstructor = new () => BrowserRecognition
type SpeechWindow = Window & {
  SpeechRecognition?: RecognitionConstructor
  webkitSpeechRecognition?: RecognitionConstructor
}

export function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === 'undefined' || !window.isSecureContext) return null
  const scope = window as SpeechWindow
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null
}

export function speechErrorMessage(code: string): string {
  const messages: Record<string, string> = {
    'not-allowed': 'Доступ к микрофону не разрешён. Разрешите его в браузере или введите текст.',
    'service-not-allowed': 'Распознавание недоступно в этом браузере. Можно ввести текст вручную.',
    'audio-capture': 'Микрофон не найден или занят другим приложением.',
    network: 'Сервис распознавания недоступен. Проверьте соединение или введите текст.',
    'no-speech': 'Речь не распознана. Повторите запись или введите текст.',
    'language-not-supported': 'Сервис не поддерживает выбранный язык. Смените язык или введите текст.',
    aborted: 'Запись остановлена.',
  }
  return messages[code] ?? 'Не удалось распознать речь. Повторите запись или введите текст.'
}

export interface SpeechCallbacks {
  onText(finalText: string, interimText: string): void
  onStatus(status: SpeechStatus): void
  onError(message: string): void
}
export interface SpeechSession {
  start(): void
  stop(): void
  cancel(): void
}

export function createSpeechSession(
  Constructor: RecognitionConstructor,
  language: string,
  callbacks: SpeechCallbacks,
): SpeechSession {
  const recognition = new Constructor()
  recognition.lang = language
  recognition.continuous = false
  recognition.interimResults = true
  recognition.maxAlternatives = 1
  let cancelled = false
  let ended = false
  let failed = false
  let started = false
  let processing = false
  let finalText = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  let endTimer: ReturnType<typeof setTimeout> | undefined
  const clearTimers = () => {
    clearTimeout(timer)
    clearTimeout(endTimer)
  }
  const stop = () => {
    if (cancelled || ended || failed || !started || processing) return
    processing = true
    clearTimeout(timer)
    callbacks.onStatus('processing')
    try {
      recognition.stop()
    } catch {
      /* The service may have ended between callbacks. */
    }
    if (!ended)
      endTimer = setTimeout(() => {
        if (cancelled || ended) return
        ended = true
        try {
          recognition.abort()
        } catch {
          /* Already disconnected. */
        }
        callbacks.onStatus(finalText ? 'idle' : 'error')
        if (!finalText)
          callbacks.onError('Сервис не вернул итоговый текст. Повторите запись или введите текст.')
      }, 5000)
  }
  recognition.onstart = () => {
    if (!cancelled && !ended && !failed) callbacks.onStatus('listening')
  }
  recognition.onresult = (event) => {
    if (cancelled || ended || failed) return
    const finals: string[] = [],
      interim: string[] = []
    for (let i = 0; i < event.results.length; i++) {
      const result = event.results[i]
      const value = result[0]?.transcript?.trim()
      if (value) (result.isFinal ? finals : interim).push(value)
    }
    finalText = finals.join(' ')
    callbacks.onText(finalText, interim.join(' '))
  }
  recognition.onerror = (event) => {
    if (cancelled || ended || failed) return
    failed = true
    clearTimers()
    callbacks.onStatus('error')
    callbacks.onError(speechErrorMessage(event.error))
    try {
      recognition.abort()
    } catch {
      /* A failed service may already be disconnected. */
    }
  }
  recognition.onend = () => {
    if (cancelled || ended) return
    ended = true
    clearTimers()
    if (!failed) {
      callbacks.onStatus(finalText ? 'idle' : 'error')
      if (!finalText) callbacks.onError(speechErrorMessage('no-speech'))
    }
  }
  return {
    start() {
      if (started || cancelled || ended) return
      started = true
      callbacks.onStatus('listening')
      try {
        recognition.start()
        if (!failed && !ended) timer = setTimeout(stop, 30000)
      } catch {
        failed = true
        clearTimers()
        try {
          recognition.abort()
        } catch {
          /* Start failed before connection. */
        }
        callbacks.onStatus('error')
        callbacks.onError('Не удалось запустить микрофон. Проверьте разрешение браузера.')
      }
    },
    stop,
    cancel() {
      cancelled = true
      clearTimers()
      recognition.onstart = null
      recognition.onresult = null
      recognition.onerror = null
      recognition.onend = null
      try {
        recognition.abort()
      } catch {
        /* Already disconnected. */
      }
    },
  }
}
