import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { formatWeight } from '../../utils/formatters'
import Button from '../ui/Button'
import { formatShortProductLabel } from './buyerHelpers'

const MAX_CANCEL_REASON_LENGTH = 500

function buildCompactItemsLabel(order) {
  const items = Array.isArray(order?.items) ? order.items : []
  if (items.length === 0) {
    return 'Pesanan ini'
  }
  return items
    .map((item) => {
      const billableKg =
        item.actual_qty_kg !== null && item.actual_qty_kg !== undefined
          ? item.actual_qty_kg
          : item.qty_kg
      return `${formatWeight(billableKg)} ${formatShortProductLabel(item)}`
    })
    .join(', ')
}

/**
 * Dialog/Bottom Sheet Batalkan Pesanan untuk seluruh ukuran layar:
 * - Mobile (< md): bottom sheet
 * - Tablet & Desktop (>= md): modal terpusat
 */
export default function CancelOrderSheet({
  order,
  loading = false,
  onConfirm,
  onClose,
}) {
  const [reason, setReason] = useState('')

  useEffect(() => {
    if (!order) {
      return undefined
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !loading) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [order, loading, onClose])

  if (!order) {
    return null
  }

  const itemsLabel = buildCompactItemsLabel(order)
  const destinationName =
    order.delivery_location_name || order.buyer_name || 'tujuan pengiriman'

  const handleSubmit = (event) => {
    event.preventDefault()
    if (loading) {
      return
    }
    const trimmed = reason.trim().slice(0, MAX_CANCEL_REASON_LENGTH)
    onConfirm(order, trimmed)
  }

  return (
    <>
      {/* Bottom Sheet Mobile (< md) */}
      <div
        className="fixed inset-0 z-50 flex items-end bg-[var(--text-primary)]/45 md:hidden"
        onClick={() => {
          if (!loading) {
            onClose()
          }
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-order-sheet-title"
      >
        <div
          className="w-full max-h-[90vh] overflow-y-auto rounded-t-3xl bg-[var(--bg-surface)] px-5 pt-3 pb-6"
          onClick={(event) => event.stopPropagation()}
        >
          {/* Drag handle monokrom */}
          <div
            aria-hidden="true"
            className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--border-default)]"
          />

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <h2
                id="cancel-order-sheet-title"
                className="text-xl font-bold tracking-tight text-[var(--text-primary)] leading-snug"
              >
                Batalkan pesanan {order.order_id}?
              </h2>
              <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                {itemsLabel} untuk {destinationName} akan dibatalkan dan stok
                teralokasi akan dikembalikan ke hub. Tindakan ini tidak bisa
                dikembalikan.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="cancel-order-reason-input"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Alasan pembatalan (opsional)
                </label>
                <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                  {reason.length}/{MAX_CANCEL_REASON_LENGTH}
                </span>
              </div>
              <textarea
                id="cancel-order-reason-input"
                rows={3}
                maxLength={MAX_CANCEL_REASON_LENGTH}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                disabled={loading}
                placeholder="Mis. acara ditunda atau jumlah pesanan salah"
                className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:border-[var(--text-primary)] disabled:opacity-50 resize-none"
              />
            </div>

            <div className="space-y-2.5 pt-1">
              <Button
                type="submit"
                variant="primary"
                fullWidth
                loading={loading}
                disabled={loading}
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Ya, Batalkan Pesanan
              </Button>
              <Button
                type="button"
                variant="secondary"
                fullWidth
                disabled={loading}
                onClick={onClose}
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Kembali
              </Button>
            </div>
          </form>
        </div>
      </div>

      {/* Modal Terpusat Tablet & Desktop (>= md) */}
      <div
        className="hidden md:flex fixed inset-0 z-50 items-center justify-center bg-[var(--text-primary)]/45 p-4"
        onClick={() => {
          if (!loading) {
            onClose()
          }
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-order-modal-title"
      >
        <div
          className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3 border-b border-[var(--border-default)] px-5 py-4">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-secondary)]">
                Konfirmasi Pembatalan
              </p>
              <h2
                id="cancel-order-modal-title"
                className="mt-0.5 text-lg font-bold text-[var(--text-primary)]"
              >
                Batalkan {order.order_id}?
              </h2>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={onClose}
              aria-label="Tutup dialog pembatalan pesanan"
              className="rounded-[var(--radius-md)] border border-[var(--border-default)] p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            <p className="text-xs sm:text-sm leading-relaxed text-[var(--text-secondary)]">
              {itemsLabel} untuk{' '}
              <span className="font-medium text-[var(--text-primary)]">
                {destinationName}
              </span>{' '}
              akan dibatalkan dan stok teralokasi akan dikembalikan ke stok
              tersedia. Tindakan ini tidak bisa dikembalikan.
            </p>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="cancel-order-reason-desktop"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Alasan pembatalan (opsional)
                </label>
                <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                  {reason.length}/{MAX_CANCEL_REASON_LENGTH}
                </span>
              </div>
              <textarea
                id="cancel-order-reason-desktop"
                rows={3}
                maxLength={MAX_CANCEL_REASON_LENGTH}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                disabled={loading}
                placeholder="Mis. acara ditunda atau jumlah pesanan salah"
                className="w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:border-[var(--text-primary)] disabled:opacity-50 resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[var(--border-default)]">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={loading}
                onClick={onClose}
              >
                Kembali
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={loading}
                disabled={loading}
              >
                Ya, Batalkan Pesanan
              </Button>
            </div>
          </form>
        </div>
      </div>
    </>
  )
}
