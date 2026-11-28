import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import * as RD from '@radix-ui/react-dialog'
import { Flashlight, Keyboard, ScanLine, X } from 'lucide-react'
import { api, ApiError } from '@/api/client'
import type { ScanResolved } from '@/api/types'
import { Button } from '@/ui/Button'
import { Input } from '@/ui/Field'
import { cn } from '@/lib/cn'

type Status =
  | { kind: 'starting' }
  | { kind: 'scanning' }
  | { kind: 'found'; code: string }
  | { kind: 'not_found'; message: string }
  | { kind: 'no_camera'; message: string }

const FORMATS = ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'data_matrix', 'pdf417', 'itf']

interface Detector {
  detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]>
}

/** Native BarcodeDetector (Chrome / Android) or ZXing fallback (Safari / iPad), loaded on demand. */
async function makeDetector(): Promise<Detector> {
  const BD = (
    window as unknown as {
      BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> }
    }
  ).BarcodeDetector
  if (BD) {
    const supported = await BD.getSupportedFormats().catch(() => [] as string[])
    const formats = FORMATS.filter((f) => supported.includes(f))
    if (formats.length) return new BD({ formats })
  }
  const { BrowserMultiFormatReader } = await import('@zxing/browser')
  const reader = new BrowserMultiFormatReader()
  const canvas = document.createElement('canvas')
  return {
    async detect(src) {
      const v = src as HTMLVideoElement
      canvas.width = v.videoWidth
      canvas.height = v.videoHeight
      canvas.getContext('2d')!.drawImage(v, 0, 0)
      try {
        const r = reader.decodeFromCanvas(canvas)
        return [{ rawValue: r.getText() }]
      } catch {
        return []
      }
    },
  }
}

function cameraError(e: unknown): string {
  if (!window.isSecureContext)
    return 'Камера работает только по защищённому адресу (https). Введите номер вручную.'
  const name = (e as DOMException)?.name
  if (name === 'NotAllowedError')
    return 'Нет доступа к камере. Разрешите камеру для этого сайта в настройках браузера или введите номер вручную.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return 'Камера не найдена. Введите номер с бирки вручную.'
  return 'Не удалось включить камеру. Введите номер вручную.'
}

export function ScanDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const nav = useNavigate()
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const busy = useRef(false)
  const [status, setStatus] = useState<Status>({ kind: 'starting' })
  const [torch, setTorch] = useState<boolean | null>(null)
  const [manual, setManual] = useState(false)
  const [text, setText] = useState('')

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
  }, [])

  const resolve = useCallback(
    async (code: string) => {
      busy.current = true
      setStatus({ kind: 'found', code })
      navigator.vibrate?.(40)
      try {
        const r = await api.get<ScanResolved>('/scan/resolve', { code })
        stop()
        onOpenChange(false)
        nav(`/animals/${r.animal_id}`)
      } catch (e) {
        setStatus({
          kind: 'not_found',
          message: e instanceof ApiError ? e.message : 'Не удалось проверить код',
        })
        setTimeout(() => {
          busy.current = false
          setStatus((s) => (s.kind === 'not_found' ? { kind: 'scanning' } : s))
        }, 2200)
      }
    },
    [nav, onOpenChange, stop],
  )

  useEffect(() => {
    if (!open) return
    let cancelled = false
    let raf = 0
    busy.current = false
    setStatus({ kind: 'starting' })
    setManual(false)
    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotFoundError')
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
          audio: false,
        })
        if (cancelled) return s.getTracks().forEach((t) => t.stop())
        stream.current = s
        const track = s.getVideoTracks()[0]
        const caps = (track.getCapabilities?.() ?? {}) as { torch?: boolean }
        setTorch(caps.torch ? false : null)
        const v = video.current!
        v.srcObject = s
        await v.play()
        const detector = await makeDetector()
        setStatus({ kind: 'scanning' })
        let last = 0
        const tick = async (t: number) => {
          if (cancelled) return
          if (!busy.current && t - last > 180 && v.readyState >= 2) {
            last = t
            const found = await detector.detect(v).catch(() => [])
            const code = found[0]?.rawValue?.trim()
            if (code && !busy.current && !cancelled) resolve(code)
          }
          raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
      } catch (e) {
        if (!cancelled) {
          setStatus({ kind: 'no_camera', message: cameraError(e) })
          setManual(true)
        }
      }
    })()
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      stop()
    }
  }, [open, resolve, stop])

  const toggleTorch = async () => {
    const track = stream.current?.getVideoTracks()[0]
    if (!track || torch == null) return
    await track
      .applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] })
      .catch(() => undefined)
    setTorch(!torch)
  }

  const submitManual = (e: FormEvent) => {
    e.preventDefault()
    if (text.trim()) resolve(text.trim())
  }

  const scanning = status.kind === 'scanning'
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="fixed inset-0 z-50 bg-[rgba(12,18,15,0.82)] backdrop-blur-sm data-[state=open]:animate-[fade_200ms_ease-out]" />
        <RD.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center p-4 text-white outline-none data-[state=open]:animate-[fade_220ms_ease-out] sm:p-8"
        >
          <div className="flex w-full max-w-[460px] items-center justify-between">
            <RD.Title className="flex items-center gap-2 font-display text-lg font-semibold text-white">
              <ScanLine size={20} aria-hidden /> Сканировать бирку
            </RD.Title>
            <RD.Close
              className="grid h-11 w-11 place-items-center rounded-full bg-[rgba(255,255,255,0.1)] transition-colors hover:bg-[rgba(255,255,255,0.18)]"
              aria-label="Закрыть"
            >
              <X size={20} />
            </RD.Close>
          </div>

          <div className="relative mt-5 aspect-square w-full max-w-[460px] overflow-hidden rounded-2xl bg-black shadow-pop">
            <video
              ref={video}
              playsInline
              muted
              className={cn(
                'h-full w-full object-cover transition-opacity duration-500',
                scanning || status.kind === 'found' || status.kind === 'not_found'
                  ? 'opacity-100'
                  : 'opacity-0',
              )}
            />
            {status.kind !== 'no_camera' && (
              <div aria-hidden className="pointer-events-none absolute inset-0">
                {/* dimmed frame around the target window */}
                <div className="absolute inset-[14%] rounded-xl shadow-[0_0_0_999px_rgba(0,0,0,0.38)]" />
                {(
                  [
                    'left-[14%] top-[14%] border-l-4 border-t-4 rounded-tl-xl',
                    'right-[14%] top-[14%] border-r-4 border-t-4 rounded-tr-xl',
                    'left-[14%] bottom-[14%] border-b-4 border-l-4 rounded-bl-xl',
                    'right-[14%] bottom-[14%] border-b-4 border-r-4 rounded-br-xl',
                  ] as const
                ).map((c) => (
                  <span
                    key={c}
                    className={cn(
                      'absolute h-10 w-10 transition-[border-color,transform] duration-300',
                      c,
                      status.kind === 'found'
                        ? 'scale-110 border-[#7fd3a0]'
                        : status.kind === 'not_found'
                          ? 'border-[#f0a39b]'
                          : 'border-gold',
                    )}
                  />
                ))}
                {scanning && (
                  <span className="absolute inset-x-[16%] top-[14%] h-0.5 rounded-full bg-gold shadow-[0_0_12px_2px_rgba(201,162,39,0.8)] animate-[scan-line_2.2s_ease-in-out_infinite]" />
                )}
              </div>
            )}
            {status.kind === 'starting' && (
              <div className="absolute inset-0 grid place-items-center text-sm text-[rgba(255,255,255,0.7)]">
                Включаем камеру…
              </div>
            )}
            {status.kind === 'no_camera' && (
              <div className="absolute inset-0 grid place-items-center p-8 text-center text-md text-[rgba(255,255,255,0.85)]">
                {status.message}
              </div>
            )}
            {torch != null && (
              <button
                onClick={toggleTorch}
                aria-pressed={torch}
                aria-label="Фонарик"
                className={cn(
                  'absolute bottom-4 right-4 grid h-12 w-12 place-items-center rounded-full backdrop-blur transition-colors',
                  torch ? 'bg-gold text-ink' : 'bg-[rgba(0,0,0,0.45)] text-white',
                )}
              >
                <Flashlight size={20} />
              </button>
            )}
          </div>

          <p role="status" aria-live="polite" className="mt-5 min-h-[44px] max-w-[460px] text-center text-md">
            {status.kind === 'scanning' && (
              <span className="text-[rgba(255,255,255,0.8)]">
                Наведите на QR выписки или штрихкод ушной бирки
              </span>
            )}
            {status.kind === 'found' && (
              <span className="text-[#9fe0b8]">
                Код считан: <span className="font-mono">{status.code.slice(0, 40)}</span> — открываем паспорт…
              </span>
            )}
            {status.kind === 'not_found' && <span className="text-[#f6b5ae]">{status.message}</span>}
          </p>

          <div className="w-full max-w-[460px]">
            {manual ? (
              <form onSubmit={submitManual} className="flex gap-2">
                <label htmlFor="scan-manual" className="sr-only">
                  Номер с бирки
                </label>
                <Input
                  id="scan-manual"
                  autoFocus
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="ИНЖ или инв. № с бирки"
                  className="font-mono"
                  autoComplete="off"
                />
                <Button type="submit" variant="gold" size="lg" disabled={!text.trim()}>
                  Найти
                </Button>
              </form>
            ) : (
              <button
                onClick={() => setManual(true)}
                className="mx-auto flex items-center gap-2 rounded-full px-4 py-2 text-sm text-[rgba(255,255,255,0.75)] transition-colors hover:bg-[rgba(255,255,255,0.1)] hover:text-white"
              >
                <Keyboard size={16} aria-hidden /> Ввести номер вручную
              </button>
            )}
          </div>
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  )
}
