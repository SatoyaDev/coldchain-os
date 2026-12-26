import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { recordOfflineSale } from '../../../services/api'
import { canRecordOfflineSale, formatWeight, roundWeight } from '../../../utils/formatters'
import Badge from '../../ui/Badge'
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

  const isOfflineSaleAllowed = canRecordOfflineSale(batch)
  const maxAvailable = roundWeight(batch.available_kg || 0)
  const currentOfflineSold = roundWeight(batch.total_offline_sold_kg || 0)
  const rawParsedQty = Number(qtyKg)
  const parsedQty = Number.isFinite(rawParsedQty) ? roundWeight(rawParsedQty) : NaN
  const isInvalidQty =
    !Number.isFinite(parsedQty) || parsedQty <= 0 || parsedQty > maxAvailable
  const previewDelta =
    Number.isFinite(parsedQty) && parsedQty > 0
      ? Math.min(parsedQty, maxAvailable)
      : 0
  const nextAvailable = Math.max(0, roundWeight(maxAvailable - previewDelta))
  const nextOfflineSold = roundWeight(currentOfflineSold + previewDelta)
  const shortBatchId = String(batch.batch_id || '').replace(/^BATCH-/, '')

  const handleSubmit = async (event) => {
    event.preventDefault()

    if (!isOfflineSaleAllowed) {
      const hasApprovedTrip =
        batch.trip_recommendation_id !== null &&
        batch.trip_recommendation_id !== undefined &&
        batch.trip_recommendation_id !== ''
      showToast(
        hasApprovedTrip
          ? 'Batch sudah masuk rencana pengiriman.'
          : 'Penjualan offline hanya dapat dicatat untuk batch di HUB dengan stok bebas dan status Tersedia di Katalog atau Menunggu Logistik.',
        'error'
      )
      return
    }
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      showToast('Jumlah penjualan offline harus lebih dari 0 kg.', 'error')
      return
    }
    if (parsedQty > maxAvailable) {
      showToast('Jumlah melebihi stok bebas.', 'error')
      return
    }

    const roundedQty = roundWeight(parsedQty)
    setSaving(true)
    try {
      await recordOfflineSale(batch.batch_id, {
        qty_kg: roundedQty,
        notes: String(notes || '').trim() || null,
      })
      await onSaved()
      showToast(
        `Penjualan offline ${formatWeight(roundedQty)} untuk ${batch.batch_id} berhasil dicatat.`,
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
    <>
      {/* Bottom Sheet Mobile (< md) persis wireframe Catat Penjualan Offline */}
      <div
        className="fixed inset-0 z-50 flex items-end bg-[var(--text-primary)]/45 md:hidden"
        onClick={() => {
          if (!saving) {
            onClose()
          }
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="offline-sale-sheet-title"
      >
        <div
          className="w-full max-h-[90vh] overflow-y-auto rounded-t-3xl bg-[var(--bg-surface)] px-5 pt-3 pb-6 space-y-4"
          onClick={(event) => event.stopPropagation()}
        >
          <div
            aria-hidden="true"
            className="mx-auto h-1 w-10 rounded-full bg-[var(--border-default)]"
          />

          <div className="flex items-center justify-between gap-2">
            <h2
              id="offline-sale-sheet-title"
              className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
            >
              Catat Penjualan Offline
            </h2>
            <Badge
              uppercase
              variant="outline"
              className="bg-[var(--badge-bg)] text-[11px] font-bold text-[var(--text-primary)] shrink-0"
            >
              {shortBatchId}
            </Badge>
          </div>

          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Untuk stroberi yang sudah terjual langsung di luar aplikasi (mis.
            &quot;Dijual langsung di pasar&quot;). Hanya stok bebas di hub yang
            bisa dicatat.
          </p>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="offline-sale-qty-mobile"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Jumlah terjual (kg)
              </label>
              <input
                id="offline-sale-qty-mobile"
                type="number"
                min="0.01"
                max={maxAvailable}
                step="0.01"
                value={qtyKg}
                disabled={saving}
                onChange={(event) => setQtyKg(event.target.value)}
                className={[
                  'w-full h-11 rounded-xl border bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]',
                  qtyKg !== '' && isInvalidQty
                    ? 'border-[var(--border-warning)]'
                    : 'border-[var(--border-default)]',
                ].join(' ')}
              />
              <p className="text-[11px] text-[var(--text-secondary)]">
                Maksimal {formatWeight(maxAvailable)} (stok bebas{' '}
                {batch.batch_id} di hub).
              </p>
              {qtyKg !== '' && parsedQty > maxAvailable ? (
                <p className="text-xs font-medium text-[var(--text-primary)]">
                  Jumlah melebihi stok bebas ({formatWeight(maxAvailable)}).
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="offline-sale-notes-mobile"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Catatan (opsional)
              </label>
              <input
                id="offline-sale-notes-mobile"
                type="text"
                value={notes}
                placeholder="Dijual langsung di pasar."
                disabled={saving}
                onChange={(event) => setNotes(event.target.value)}
                className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]"
              />
            </div>

            {/* Kotak Pratinjau Efek Setelah Disimpan */}
            <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5 space-y-1.5">
              <p className="text-xs font-bold text-[var(--text-primary)]">
                Efek setelah disimpan
              </p>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--text-secondary)]">
                  Stok bebas di hub
                </span>
                <span className="font-bold text-[var(--text-primary)] tabular-nums">
                  {formatWeight(maxAvailable)} → {formatWeight(nextAvailable)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--text-secondary)]">
                  Total terjual offline
                </span>
                <span className="font-bold text-[var(--text-primary)] tabular-nums">
                  {formatWeight(currentOfflineSold)} →{' '}
                  {formatWeight(nextOfflineSold)}
                </span>
              </div>
              <p className="pt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                Hanya mencatat jumlah, bukan harga: tidak masuk nota petani
                maupun kas kelompok.
              </p>
            </div>

            <div className="space-y-2.5 pt-1">
              <Button
                type="submit"
                variant="primary"
                fullWidth
                loading={saving}
                disabled={saving || !isOfflineSaleAllowed || isInvalidQty || maxAvailable <= 0}
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Simpan Catatan Penjualan
              </Button>
              <Button
                variant="secondary"
                fullWidth
                disabled={saving}
                onClick={onClose}
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Batal
              </Button>
            </div>
          </form>
        </div>
      </div>

      {/* Modal Terpusat Tablet (md sampai < lg) persis desain Stok – Catat Penjualan Offline (modal) */}
      <div
        className="hidden md:flex lg:hidden fixed inset-0 z-50 items-center justify-center bg-[var(--text-primary)]/45 p-6"
        onClick={() => {
          if (!saving) {
            onClose()
          }
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="offline-sale-tablet-title"
      >
        <div
          className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 space-y-4"
          onClick={(event) => event.stopPropagation()}
        >
          {/* Header: Judul + Pill Batch ID */}
          <div className="flex items-center justify-between gap-3">
            <h2
              id="offline-sale-tablet-title"
              className="text-xl font-bold tracking-tight text-[var(--text-primary)]"
            >
              Catat Penjualan Offline
            </h2>
            <Badge
              uppercase
              variant="outline"
              className="bg-[var(--badge-bg)] text-[11px] font-bold text-[var(--text-primary)] shrink-0"
            >
              {shortBatchId}
            </Badge>
          </div>

          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Untuk stroberi yang sudah terjual langsung di luar aplikasi (mis.
            &quot;Dijual langsung di pasar&quot;). Hanya stok bebas di hub yang
            bisa dicatat.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="offline-sale-qty-tablet"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Jumlah terjual (kg)
              </label>
              <input
                id="offline-sale-qty-tablet"
                type="number"
                min="0.01"
                max={maxAvailable}
                step="0.01"
                value={qtyKg}
                disabled={saving}
                onChange={(event) => setQtyKg(event.target.value)}
                className={[
                  'w-full h-11 rounded-xl border bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]',
                  qtyKg !== '' && isInvalidQty
                    ? 'border-[var(--border-warning)]'
                    : 'border-[var(--border-default)]',
                ].join(' ')}
              />
              <p className="text-[11px] text-[var(--text-secondary)]">
                Maksimal {formatWeight(maxAvailable)} (stok bebas{' '}
                {batch.batch_id} di hub).
              </p>
              {qtyKg !== '' && parsedQty > maxAvailable ? (
                <p className="text-xs font-medium text-[var(--text-primary)]">
                  Jumlah melebihi stok bebas ({formatWeight(maxAvailable)}).
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="offline-sale-notes-tablet"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Catatan (opsional)
              </label>
              <input
                id="offline-sale-notes-tablet"
                type="text"
                value={notes}
                placeholder="Dijual langsung di pasar."
                disabled={saving}
                onChange={(event) => setNotes(event.target.value)}
                className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]"
              />
            </div>

            {/* Kotak Subtle Efek Setelah Disimpan */}
            <div className="rounded-xl bg-[var(--bg-subtle)] p-4 space-y-1.5">
              <p className="text-xs font-bold text-[var(--text-primary)]">
                Efek setelah disimpan
              </p>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--text-secondary)]">
                  Stok bebas di hub
                </span>
                <span className="font-bold text-[var(--text-primary)] tabular-nums">
                  {formatWeight(maxAvailable)} → {formatWeight(nextAvailable)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--text-secondary)]">
                  Total terjual offline
                </span>
                <span className="font-bold text-[var(--text-primary)] tabular-nums">
                  {formatWeight(currentOfflineSold)} →{' '}
                  {formatWeight(nextOfflineSold)}
                </span>
              </div>
              <p className="pt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                Hanya mencatat jumlah, bukan harga: tidak masuk nota petani
                maupun kas kelompok.
              </p>
            </div>

            {/* Tombol Bawah Rata Kanan */}
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <Button
                variant="secondary"
                disabled={saving}
                onClick={onClose}
                className="rounded-xl px-5"
              >
                Batal
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={saving}
                disabled={saving || !isOfflineSaleAllowed || isInvalidQty || maxAvailable <= 0}
                className="rounded-xl px-5"
              >
                Simpan Catatan Penjualan
              </Button>
            </div>
          </form>
        </div>
      </div>

      {/* Modal Tengah Desktop (>= lg) — identik tanpa perubahan */}
      <div
        className="hidden lg:flex fixed inset-0 z-50 items-center justify-center bg-[var(--text-primary)]/45 p-4"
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
              min="0.01"
              max={maxAvailable}
              step="0.01"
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
              disabled={saving || !isOfflineSaleAllowed || isInvalidQty || maxAvailable <= 0}
            >
              Simpan Penjualan Offline
            </Button>
          </div>
        </form>
      </div>
    </div>
    </>
  )
}
