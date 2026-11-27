import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { QrCode } from 'lucide-react'
import { useCertificate, usePublicLink } from '@/api/queries'
import { Button } from '@/ui/Button'
import { Dialog } from '@/ui/Dialog'
import { useToast } from '@/ui/Toast'

export const verifyUrl = (token: string) => `${window.location.origin}/verify/${token}`

/** Black on white, quiet zone, no logo — must scan from a printout. */
export function QrSvg({ text, size }: { text: string; size: number }) {
  const [svg, setSvg] = useState('')
  useEffect(() => {
    QRCode.toString(text, {
      type: 'svg',
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    }).then(setSvg)
  }, [text])
  return (
    <div
      aria-hidden
      style={{ width: size, height: size }}
      className="[&>svg]:h-full [&>svg]:w-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}

export function QrBlock({ animalId, inv }: { animalId: string; inv: string }) {
  const cert = useCertificate(animalId)
  const { issue, revoke } = usePublicLink(animalId)
  const [open, setOpen] = useState(false)
  const toast = useToast()
  const token = cert.data?.public_token ?? null

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex h-16 w-16 shrink-0 items-center justify-center rounded border border-border bg-white hover:border-border-strong"
        aria-label={token ? 'Показать QR-код для проверки' : 'Выпустить QR-код для проверки'}
      >
        {token ? (
          <QrSvg text={verifyUrl(token)} size={60} />
        ) : (
          <QrCode size={24} className="text-faint group-hover:text-ink" aria-hidden />
        )}
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={`QR для проверки · ${inv}`}
        description="Ссылка открывает страницу для покупателя или ветинспектора: происхождение и исследования за 12 месяцев. Лечение и внутренние данные не показываются."
        footer={
          token ? (
            <>
              <Button
                variant="ghost"
                pending={revoke.isPending}
                onClick={() =>
                  revoke.mutate(undefined, {
                    onSuccess: () =>
                      toast({ text: 'Ссылка отозвана — QR больше не открывается', tone: 'info' }),
                  })
                }
              >
                Отозвать ссылку
              </Button>
              <Button
                variant="primary"
                onClick={() =>
                  navigator.clipboard
                    .writeText(verifyUrl(token))
                    .then(() => toast({ text: 'Ссылка скопирована', tone: 'ok' }))
                }
              >
                Скопировать
              </Button>
            </>
          ) : (
            <Button variant="primary" pending={issue.isPending} onClick={() => issue.mutate()}>
              Выпустить ссылку
            </Button>
          )
        }
      >
        {token ? (
          <div className="flex flex-col items-center gap-3">
            <QrSvg text={verifyUrl(token)} size={240} />
            <a
              href={verifyUrl(token)}
              target="_blank"
              rel="noreferrer"
              className="break-all text-center font-mono text-sm text-accent hover:underline"
            >
              {verifyUrl(token)}
            </a>
          </div>
        ) : (
          <p className="text-base text-muted">
            Для этого животного ссылка ещё не выпущена. После выпуска QR появится в паспорте и в печатной
            выписке.
          </p>
        )}
        {issue.error && <p className="mt-3 text-sm text-danger">{(issue.error as Error).message}</p>}
      </Dialog>
    </>
  )
}
