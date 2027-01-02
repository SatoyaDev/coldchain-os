import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useInbox } from '../../../context/InboxContext'
import { useSuccessToast } from '../../../context/SuccessToastContext'
import { recordOfflineSale } from '../../../services/api'
import {
  canRecordOfflineSale,
  formatWeight,
  roundWeight,
} from '../../../utils/formatters'
import Button from '../../ui/Button'

/**
 * Modal Catat Penjualan Offline bertema Berry Slate (BR-22 & BR-23).
 * Hanya untuk stok bebas di HUB (available_kg > 0).
 */
export default function OfflineSaleModal({
  batch,
  onClose,
  onSaved,
  showToast,
  handleApiError,
}) {
  const { showSuccessToast } = useSuccessToast()
  const { pushActivity } = useInbox()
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
  const rawParsedQty = Number(qtyKg)
  const parsedQty = Number.isFinite(rawParsedQty)
    ? roundWeight(rawParsedQty)
    : NaN
  const isExceedingAvailable = qtyKg !== '' && parsedQty > maxAvailable
  const isInvalidQty =
    !Number.isFinite(parsedQty) || parsedQty <= 0 || parsedQty > maxAvailable
  const previewDelta =
    Number.isFinite(parsedQty) && parsedQty > 0
      ? Math.min(parsedQty, maxAvailable)
      : 0
  const nextAvailable = Math.max(0, roundWeight(maxAvailable - previewDelta))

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
      onClose()
      showSuccessToast({
        title: 'Penjualan Offline Tercatat',
        description:
          'Stok bebas batch di hub telah disesuaikan berdasarkan penjualan offline.',
        details: [
          { label: 'Kode batch', value: batch.batch_id, mono: true },
          {
            label: 'Jumlah terjual',
            value: formatWeight(roundedQty),
            mono: true,
            divider: true,
          },
        ],
      })
      pushActivity({
        role: 'hub',
        type: 'stock',
        categoryLabel: 'Jual Offline',
        title: `Penjualan offline ${batch.batch_id} (${formatWeight(roundedQty)})`,
        message: 'Stok bebas di hub telah disesuaikan.',
        route: '/hub/stok',
      })
    } catch (error) {
      handleApiError(error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141A21]/50 p-4 overflow-y-auto"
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
        className="max-w-[540px] w-full bg-white rounded-2xl p-5 sm:p-7 shadow-2xl space-y-5 my-auto"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <header>
          <h2
            id="offline-sale-modal-title"
            className="font-display font-semibold text-[24px] md:text-[26px] leading-tight tracking-[-0.01em] text-[#141A21]"
          >
            Catat Penjualan Offline
          </h2>
          <p className="mt-1 font-mono text-[12px] leading-relaxed md:leading-normal text-[#44474B]">
            <span className="block md:inline">{batch.batch_id}</span>
            <span className="hidden md:inline"> · </span>
            <span className="block md:inline">Di Hub</span>
            <span className="hidden md:inline"> · </span>
            <span className="block md:inline">
              Stok bebas {formatWeight(maxAvailable)}
            </span>
          </p>
        </header>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="offline-sale-qty"
              className="block text-[12px] font-medium text-[#44474B]"
            >
              Jumlah terjual (kg)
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
                'w-full h-[42px] rounded-lg border bg-[#EFF1F4] md:bg-white px-3.5 text-[13.5px] font-mono text-[#141A21] focus:outline-none focus:border-[#004E5E]',
                qtyKg !== '' && isInvalidQty
                  ? 'border-[#AE2D3F]'
                  : 'border-[#D8DCE2]',
              ].join(' ')}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="offline-sale-notes"
              className="block text-[12px] font-medium text-[#44474B]"
            >
              Catatan (opsional)
            </label>
            <input
              id="offline-sale-notes"
              type="text"
              value={notes}
              placeholder="Dijual langsung di pasar."
              disabled={saving}
              onChange={(event) => setNotes(event.target.value)}
              className="w-full h-[42px] rounded-lg border border-[#D8DCE2] bg-white px-3.5 text-[13.5px] text-[#141A21] placeholder:text-[#44474B]/60 focus:outline-none focus:border-[#004E5E]"
            />
          </div>

          {/* Kotak peringatan amber dinamis (berubah merah lembut jika melebihi stok bebas) */}
          <div
            role="note"
            className={[
              'rounded-lg border px-4 py-3 flex items-center gap-2.5 text-[13px] font-medium',
              isExceedingAvailable
                ? 'bg-[#FDEAE9] border-[#AE2D3F]/40 text-[#AE2D3F]'
                : 'bg-[#FEF3C7] border-[#E0C68C] text-[#78350F]',
            ].join(' ')}
          >
            <AlertTriangle
              aria-hidden="true"
              className={[
                'w-4 h-4 shrink-0',
                isExceedingAvailable ? 'text-[#AE2D3F]' : 'text-[#B45309]',
              ].join(' ')}
            />
            <span>
              {isExceedingAvailable
                ? `Jumlah melebihi stok bebas (${formatWeight(maxAvailable)}).`
                : `Tidak boleh melebihi stok bebas. Sisa stok: ${formatWeight(nextAvailable)}.`}
            </span>
          </div>

          {/* Tombol kanan bawah: 2 kolom sejajar di mobile, rata kanan di >= md */}
          <div className="pt-2 grid grid-cols-2 gap-2.5 w-full md:flex md:w-auto md:items-center md:justify-end">
            <Button
              variant="secondary"
              disabled={saving}
              onClick={onClose}
              className="w-full md:w-auto rounded-lg px-5 py-2.5 text-[13px] font-medium"
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={saving}
              loadingText="Menyimpan..."
              disabled={
                saving ||
                !isOfflineSaleAllowed ||
                isInvalidQty ||
                maxAvailable <= 0
              }
              className="w-full md:w-auto rounded-lg px-5 py-2.5 text-[13px] font-medium"
            >
              Simpan Penjualan
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
