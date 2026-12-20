import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'

/**
 * Notifikasi toast global monokrom untuk pesan error {"detail": "..."}
 * maupun konfirmasi aksi berhasil.
 */
export default function ErrorToast() {
  const { toasts, dismissToast } = useAppData()

  if (!toasts || toasts.length === 0) {
    return null
  }

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2.5 max-w-md w-[calc(100vw-2rem)]"
    >
      {toasts.map((toast) => {
        const isError = toast.variant === 'error'
        const isSuccess = toast.variant === 'success'

        return (
          <div
            key={toast.id}
            role={isError ? 'alert' : 'status'}
            className={[
              'flex items-start gap-3 rounded-[var(--radius-lg)] px-4 py-3 text-sm shadow-sm',
              isError
                ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border border-[var(--btn-primary-bg)]'
                : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-default)]',
            ].join(' ')}
          >
            <span className="mt-0.5 shrink-0">
              {isError ? (
                <AlertCircle className="w-4 h-4" />
              ) : isSuccess ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Info className="w-4 h-4" />
              )}
            </span>

            <div className="flex-1 leading-snug">
              {isError ? (
                <p className="text-[11px] font-semibold uppercase tracking-wide opacity-80 mb-0.5">
                  Aksi Ditolak
                </p>
              ) : null}
              <p>{toast.message}</p>
            </div>

            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Tutup notifikasi"
              className="shrink-0 p-0.5 rounded-[var(--radius-sm)] opacity-75 hover:opacity-100 transition-opacity"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
