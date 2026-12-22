import { useEffect, useState } from 'react'
import { formatWeight } from '../../utils/formatters'
import Button from '../ui/Button'
import { formatShortProductLabel } from './buyerHelpers'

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
 * Bottom Sheet Batalkan Pesanan khusus mobile (< md)
 * sesuai desain "Batalkan Pesanan (sheet)" dalam mode wireframe monokrom murni.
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
    onConfirm(order, reason.trim())
  }

  return (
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
              {itemsLabel} untuk {destinationName} akan dibatalkan dan tidak
              diproses oleh hub. Tindakan ini tidak bisa dikembalikan.
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="cancel-order-reason-input"
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Alasan pembatalan (opsional)
            </label>
            <input
              id="cancel-order-reason-input"
              type="text"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={loading}
              placeholder="Mis. jumlah pesanan salah"
              className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:border-[var(--text-primary)] disabled:opacity-50"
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
  )
}
