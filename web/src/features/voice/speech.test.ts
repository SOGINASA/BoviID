import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createSpeechSession,
  recognitionConstructor,
  type BrowserRecognition,
  type SpeechResultEvent,
} from './speech'

class FakeRecognition implements BrowserRecognition {
  static latest: FakeRecognition
  constructor() {
    FakeRecognition.latest = this
  }
  lang = ''
  continuous = false
  interimResults = false
  maxAlternatives = 1
  onstart: (() => void) | null = null
  onend: (() => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
  onresult: ((event: SpeechResultEvent) => void) | null = null
  start = vi.fn(() => this.onstart?.())
  stop = vi.fn()
  abort = vi.fn()
}
function setup() {
  const callbacks = { onText: vi.fn(), onStatus: vi.fn(), onError: vi.fn() }
  const session = createSpeechSession(FakeRecognition, 'ru-RU', callbacks)
  return { callbacks, session, engine: FakeRecognition.latest }
}
function result(text: string, isFinal: boolean): SpeechResultEvent {
  return { results: { length: 1, 0: { isFinal, 0: { transcript: text } } } }
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('browser speech session', () => {
  it('does not activate the microphone until start is explicitly called', () => {
    const { session, engine } = setup()
    expect(engine.start).not.toHaveBeenCalled()
    session.start()
    expect(engine.start).toHaveBeenCalledTimes(1)
    expect(engine.lang).toBe('ru-RU')
    session.cancel()
  })
  it('keeps interim and final results distinct', () => {
    const { session, engine, callbacks } = setup()
    session.start()
    engine.onresult?.(result('черновой текст', false))
    expect(callbacks.onText).toHaveBeenLastCalledWith('', 'черновой текст')
    engine.onresult?.(result('итоговый текст', true))
    expect(callbacks.onText).toHaveBeenLastCalledWith('итоговый текст', '')
    engine.onend?.()
    expect(callbacks.onStatus).toHaveBeenLastCalledWith('idle')
    session.cancel()
  })
  it('ignores a stale callback after cancel or changing the selected animal', () => {
    const { session, engine, callbacks } = setup()
    session.start()
    const lateCallback = engine.onresult
    session.cancel()
    lateCallback?.(result('старое животное', true))
    expect(callbacks.onText).not.toHaveBeenCalled()
    expect(engine.abort).toHaveBeenCalled()
  })
  it('reports microphone permission and language errors without losing control', () => {
    const { session, engine, callbacks } = setup()
    session.start()
    engine.onerror?.({ error: 'not-allowed' })
    engine.onend?.()
    expect(callbacks.onStatus).toHaveBeenLastCalledWith('error')
    expect(callbacks.onError.mock.lastCall?.[0]).toContain('микрофону')
    expect(engine.abort).toHaveBeenCalled()
    session.cancel()
  })
  it('stops long recording and bounds the wait for a final result', () => {
    vi.useFakeTimers()
    const { session, engine, callbacks } = setup()
    session.start()
    vi.advanceTimersByTime(30000)
    expect(engine.stop).toHaveBeenCalledTimes(1)
    expect(callbacks.onStatus).toHaveBeenLastCalledWith('processing')
    vi.advanceTimersByTime(5000)
    expect(engine.abort).toHaveBeenCalled()
    expect(callbacks.onStatus).toHaveBeenLastCalledWith('error')
    session.cancel()
  })
  it('does not treat an interim-only result as final after silence', () => {
    const { session, engine, callbacks } = setup()
    session.start()
    engine.onresult?.(result('только промежуточный', false))
    engine.onend?.()
    expect(callbacks.onStatus).toHaveBeenLastCalledWith('error')
    session.cancel()
  })
  it('handles an exception at microphone start', () => {
    const { session, engine, callbacks } = setup()
    engine.start.mockImplementation(() => {
      throw new Error('denied')
    })
    session.start()
    expect(callbacks.onStatus).toHaveBeenLastCalledWith('error')
    session.cancel()
  })
  it('detects prefixed support only in a secure context', () => {
    vi.stubGlobal('window', { isSecureContext: true, webkitSpeechRecognition: FakeRecognition })
    expect(recognitionConstructor()).toBe(FakeRecognition)
    vi.stubGlobal('window', { isSecureContext: false, SpeechRecognition: FakeRecognition })
    expect(recognitionConstructor()).toBeNull()
  })
})
