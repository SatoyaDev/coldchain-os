import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { recordOfflineSale } from '../../../services/api'
import { formatWeight } from '../../../utils/formatters'
import Button from '../../ui/Button'

/**
 * Modal Catat Penjualan Offline monokrom (BR-22 & BR-23).
 * Hanya untuk stok bebas di HUB (available_kg > 0).
 */
export default function OfflineSaleModal({
  batch,
  onClose,
  onSaved,
  showToast,
  handleApiError,
}) {
  const [qtyKg, setQtyKg] = useState(
    batch?.available_kg ? String(batch.available_kg) : ''
  )
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, saving])

  if (!batch) {
    return null
  }

  const maxAvailable = Number(batch.available_kg || 0)
  const parsedQty = Number(qtyKg)
  const isInvalidQty =
    !Number.isFinite(parsedQty) || parsedQty <= 0 || parsedQty > maxAvailable

  const handleSubmit = async (event) => {
    event.preventDefault()

    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      showToast('Jumlah penjualan offline harus lebih dari 0 kg.', 'error')
      return
    }
    if (parsedQty > maxAvailable) {
      showToast('Jumlah melebihi stok bebas.', 'error')
      return
    }

    setSaving(true)
    try {
      await recordOfflineSale(batch.batch_id, {
        qty_kg: parsedQty,
        notes: String(notes || '').trim() || null,
      })
      await onSaved()
      showToast(
        `Penjualan offline ${formatWeight(parsedQty)} untuk ${batch.batch_id} berhasil dicatat.`,
        'success'
      )
      onClose()
    } catch (error) {
      handleApiError(error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--text-primary)]/45 p-4"
      onClick={() => {
        if (!saving) {
          onClose()
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-sale-modal-title"
    >
      <div
        className="w-full max-w-md rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-default)] px-5 py-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-secondary)]">
              {batch.batch_id} · {batch.farmer_name}
            </p>
            <h2
              id="offline-sale-modal-title"
              className="mt-0.5 text-lg font-bold text-[var(--text-primary)]"
            >
              Catat Penjualan Offline
            </h2>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Tutup modal penjualan offline"
            className="rounded-[var(--radius-md)] border border-[var(--border-default)] p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-3.5 py-3 flex items-center justify-between text-xs">
            <span className="text-[var(--text-secondary)]">
              Stok bebas tersedia di hub
            </span>
            <span className="font-bold text-[var(--text-primary)]">
              {formatWeight(maxAvailable)}
            </span>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="offline-sale-qty"
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Jumlah terjual offline (kg, maks. {formatWeight(maxAvailable)})
            </label>
            <input
              id="offline-sale-qty"
              type="number"
              min="0.1"
              max={maxAvailable}
              step="0.1"
              value={qtyKg}
              disabled={saving}
              onChange={(event) => setQtyKg(event.target.value)}
              className={[
                'w-full h-[40px] rounded-[var(--radius-md)] border bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]',
                qtyKg !== '' && isInvalidQty
                  ? 'border-[var(--border-warning)]'
                  : 'border-[var(--border-default)]',
              ].join(' ')}
            />
            {qtyKg !== '' && parsedQty > maxAvailable ? (
              <p className="text-xs font-medium text-[var(--text-primary)]">
                Jumlah melebihi stok bebas ({formatWeight(maxAvailable)}).
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="offline-sale-notes"
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Catatan (opsional)
            </label>
            <input
              id="offline-sale-notes"
              type="text"
              value={notes}
              placeholder="Mis. Dijual langsung di pasar Bedugul."
              disabled={saving}
              onChange={(event) => setNotes(event.target.value)}
              className="w-full h-[40px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]"
            />
          </div>

          <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
            Penjualan offline mengurangi stok bebas di hub dan tidak dicatat
            sebagai transaksi online pada nota petani otomatis.
          </p>

          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-[var(--border-default)]">
            <Button
              variant="secondary"
              size="sm"
              disabled={saving}
              onClick={onClose}
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={saving}
              disabled={saving || isInvalidQty || maxAvailable <= 0}
            >
              Simpan Penjualan Offline
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
