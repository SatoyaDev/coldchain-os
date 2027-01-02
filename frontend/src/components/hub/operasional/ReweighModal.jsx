import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check } from 'lucide-react'
import { useInbox } from '../../../context/InboxContext'
import { useSuccessToast } from '../../../context/SuccessToastContext'
import { reweighBatch } from '../../../services/api'
import { roundWeight } from '../../../utils/formatters'
import Button from '../../ui/Button'

const SHRINKAGE_REASON_OPTIONS = [
  { value: 'PENYUSUTAN_ALAMI', label: 'Penyusutan alami' },
  { value: 'RUSAK_SORTIR', label: 'Rusak sortir' },
  { value: 'KOREKSI_TIMBANG', label: 'Koreksi timbang' },
]

/**
 * Format angka berat desimal dengan koma (minimal 1 angka desimal, maks. 2),
 * mis. 15 -> "15,0", 14.5 -> "14,5", 0.5 -> "0,5".
 */
function formatDecimalComma(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) {
    return '0,0'
  }
  const rounded = roundWeight(num)
  return rounded.toLocaleString('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  })
}

/**
 * Parsing input berat yang mendukung koma maupun titik desimal.
 */
function parseDecimalInput(raw) {
  if (raw === null || raw === undefined) {
    return NaN
  }
  const cleaned = String(raw).trim().replace(',', '.')
  if (
    !cleaned ||
    !/^-?\d*(\.\d*)?$/.test(cleaned) ||
    cleaned === '.' ||
    cleaned === '-' ||
    cleaned === '-.'
  ) {
    return NaN
  }
  return Number(cleaned)
}

function getRecordedKg(batchItem) {
  const value =
    batchItem?.actual_kg !== null && batchItem?.actual_kg !== undefined
      ? batchItem.actual_kg
      : batchItem?.actual_qty_kg !== null &&
          batchItem?.actual_qty_kg !== undefined
        ? batchItem.actual_qty_kg
        : batchItem?.expected_kg ?? batchItem?.qty_kg ?? 0
  return roundWeight(value)
}

function getDefaultRecordedLocation(batchItem, batchMap) {
  if (
    batchItem?.current_location === 'HUB' ||
    batchItem?.current_location === 'COLD_STORAGE'
  ) {
    return batchItem.current_location
  }
  const liveBatch = batchMap?.get?.(batchItem?.batch_id)
  if (
    liveBatch?.current_location === 'HUB' ||
    liveBatch?.current_location === 'COLD_STORAGE'
  ) {
    return liveBatch.current_location
  }
  return 'HUB'
}

function getDefaultActualInput(recordedKg) {
  if (!Number.isFinite(recordedKg) || recordedKg <= 0.5) {
    return ''
  }
  const suggested = roundWeight(recordedKg - 0.5)
  return String(suggested)
}

/**
 * Modal Timbang Ulang (tema Berry Slate).
 * Menerapkan BR-19: hanya koreksi ke bawah (tanpa surplus/top-up), memakai berat
 * aktual terbaru sebagai expected_kg bila sudah pernah ditimbang sebelumnya.
 */
export default function ReweighModal({
  task,
  batchMap = null,
  initialBatchIndex = 0,
  onClose,
  onSaved,
  showToast,
  handleApiError,
}) {
  const batchItems = Array.isArray(task?.batch_items) ? task.batch_items : []
  const safeInitialIndex =
    initialBatchIndex >= 0 && initialBatchIndex < batchItems.length
      ? initialBatchIndex
      : 0

  const { showSuccessToast } = useSuccessToast()
  const { pushActivity } = useInbox()
  const [selectedIndex, setSelectedIndex] = useState(safeInitialIndex)
  const activeBatchItem = batchItems[selectedIndex] || batchItems[0] || null
  const recordedKg = getRecordedKg(activeBatchItem)
  const recordedLocation = getDefaultRecordedLocation(activeBatchItem, batchMap)

  const [actualKgInput, setActualKgInput] = useState(() =>
    getDefaultActualInput(recordedKg)
  )
  const [reason, setReason] = useState('PENYUSUTAN_ALAMI')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedSuccess, setSavedSuccess] = useState(false)
  const closeTimerRef = useRef(null)

  const isLocked = saving || savedSuccess

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !isLocked) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, isLocked])

  if (!task || !activeBatchItem) {
    return null
  }

  const handleSelectBatch = (index) => {
    if (isLocked || index === selectedIndex) {
      return
    }
    const nextItem = batchItems[index]
    setSelectedIndex(index)
    setActualKgInput(getDefaultActualInput(getRecordedKg(nextItem)))
  }

  const trimmedInput = String(actualKgInput || '').trim()
  const hasInput = trimmedInput !== ''
  const parsedActual = hasInput ? parseDecimalInput(trimmedInput) : NaN
  const isNumericInput = hasInput && Number.isFinite(parsedActual)
  const roundedActual = isNumericInput ? roundWeight(parsedActual) : NaN
  const isLowerWeight =
    isNumericInput && roundedActual >= 0 && roundedActual < recordedKg
  const isSurplusWeight = isNumericInput && roundedActual > recordedKg
  const isEqualWeight = isNumericInput && roundedActual === recordedKg
  const isNegativeWeight = isNumericInput && parsedActual < 0

  const shrinkageKg = isLowerWeight
    ? roundWeight(recordedKg - roundedActual)
    : null

  const handleSubmit = async (event) => {
    event.preventDefault()

    if (!isNumericInput) {
      showToast('Masukkan berat aktual yang valid dalam kilogram.', 'error')
      return
    }
    if (isNegativeWeight) {
      showToast('Berat aktual tidak boleh bernilai negatif.', 'error')
      return
    }

    setSaving(true)
    try {
      const response = await reweighBatch(activeBatchItem.batch_id, {
        order_id: task.order_id,
        trip_stop_id: activeBatchItem.trip_stop_id,
        trip_stop_cargo_id: activeBatchItem.trip_stop_cargo_id,
        recorded_location: recordedLocation,
        expected_kg: roundWeight(recordedKg),
        actual_kg: roundedActual,
        reason,
        notes: String(notes || '').trim() || null,
      })

      await onSaved({
        orderId: task.order_id,
        batchId: activeBatchItem.batch_id,
        actualKg: roundedActual,
      })

      setSaving(false)
      setSavedSuccess(true)

      if (Array.isArray(response?.warnings) && response.warnings.length > 0) {
        response.warnings.forEach((msg) => showToast(msg, 'info', 8000))
      }

      const detailRows = [
        { label: 'Kode batch', value: activeBatchItem.batch_id, mono: true },
        {
          label: 'Berat aktual baru',
          value: `${formatDecimalComma(roundedActual)} kg`,
          mono: true,
          divider: true,
        },
      ]
      if (shrinkageKg) {
        detailRows.push({
          label: 'Penyusutan',
          value: `${formatDecimalComma(shrinkageKg)} kg`,
          mono: true,
        })
      }

      pushActivity({
        role: 'hub',
        type: 'stock',
        categoryLabel: 'Timbang Ulang',
        title: `Timbang ulang ${activeBatchItem.batch_id} tersimpan`,
        message: shrinkageKg
          ? `Berat aktual ${formatDecimalComma(roundedActual)} kg untuk ${task.order_id} (susut ${formatDecimalComma(shrinkageKg)} kg).`
          : `Berat aktual ${formatDecimalComma(roundedActual)} kg untuk ${task.order_id} telah dicatat.`,
        route: '/hub/operasional',
      })

      closeTimerRef.current = window.setTimeout(() => {
        onClose()
        showSuccessToast({
          title: 'Timbang Ulang Berhasil Disimpan',
          description:
            'Berat aktual muatan telah diperbarui dan total pesanan sudah disesuaikan.',
          details: detailRows,
        })
      }, 500)
    } catch (error) {
      setSaving(false)
      handleApiError(error)
    }
  }

  return (
    <div
      className="tb-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#141A21]/50 p-4 overflow-y-auto"
      onClick={() => {
        if (!isLocked) {
          onClose()
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="reweigh-modal-title"
    >
      <div
        className="tb-modal-card w-full max-w-lg rounded-2xl border border-[#E2E8F0] bg-white p-5 sm:p-7 shadow-2xl my-auto"
        onClick={(event) => event.stopPropagation()}
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Header */}
          <div>
            <h2
              id="reweigh-modal-title"
              className="font-display font-bold text-[24px] md:text-[26px] leading-tight tracking-[-0.01em] text-[#141A21]"
            >
              Timbang Ulang
            </h2>
            <p className="mt-1 font-mono text-xs text-[#44474B] break-words">
              {activeBatchItem.batch_id} · {task.order_id} ·{' '}
              {task.destination_name}
            </p>
          </div>

          {/* Pilihan batch ringkas khusus pesanan campuran (>1 batch_items) */}
          {batchItems.length > 1 ? (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[#44474B]">
                Pilih batch alokasi
              </p>
              <div className="flex flex-wrap gap-2">
                {batchItems.map((item, idx) => {
                  const isSelected = idx === selectedIndex
                  const sourceText =
                    item.current_location === 'COLD_STORAGE'
                      ? 'Cold Storage'
                      : 'Hub'
                  return (
                    <button
                      key={`${item.trip_stop_cargo_id}-${item.batch_id}`}
                      type="button"
                      disabled={isLocked}
                      onClick={() => handleSelectBatch(idx)}
                      className={[
                        'rounded-lg border px-3 py-1.5 font-mono text-xs transition-colors',
                        isSelected
                          ? 'border-[#004E5E] bg-[#E0F4F8] font-semibold text-[#004E5E]'
                          : 'border-[#E2E8F0] bg-white text-[#44474B] hover:bg-[#F1F5F9]',
                      ].join(' ')}
                    >
                      {item.batch_id} · {sourceText} (
                      {formatDecimalComma(getRecordedKg(item))} kg)
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          {/* Grid 2 kolom: Berat tercatat & Berat aktual (kg) — 2 kolom sejajar di mobile & desktop (Figma 2128:1350) */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="reweigh-expected-kg"
                className="block text-xs font-medium text-[#44474B]"
              >
                Berat tercatat
              </label>
              <div
                id="reweigh-expected-kg"
                aria-readonly="true"
                className="h-11 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3.5 flex items-center font-mono text-sm font-medium text-[#141A21]"
              >
                {formatDecimalComma(recordedKg)} kg
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="reweigh-actual-kg"
                className="block text-xs font-medium text-[#44474B]"
              >
                Berat aktual (kg)
              </label>
              <input
                id="reweigh-actual-kg"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={actualKgInput}
                disabled={isLocked}
                onChange={(event) => setActualKgInput(event.target.value)}
                placeholder="14.5"
                className={[
                  'w-full h-11 rounded-xl border bg-white px-3.5 font-mono text-sm text-[#141A21] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#004E5E] disabled:bg-[#F1F5F9] disabled:opacity-60',
                  hasInput &&
                  (!isNumericInput || isSurplusWeight || isNegativeWeight)
                    ? 'border-[#AE2D3F]'
                    : 'border-[#E2E8F0]',
                ].join(' ')}
              />
            </div>
          </div>

          {/* Dropdown Alasan */}
          <div className="space-y-1.5">
            <label
              htmlFor="reweigh-reason"
              className="block text-xs font-medium text-[#44474B]"
            >
              Alasan
            </label>
            <select
              id="reweigh-reason"
              value={reason}
              disabled={isLocked}
              onChange={(event) => setReason(event.target.value)}
              className="w-full h-11 rounded-xl border border-[#E2E8F0] bg-white px-3.5 text-sm text-[#141A21] focus:outline-none focus:border-[#004E5E] disabled:bg-[#F1F5F9] disabled:opacity-60"
            >
              {SHRINKAGE_REASON_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Input Catatan (opsional) */}
          <div className="space-y-1.5">
            <label
              htmlFor="reweigh-notes"
              className="block text-xs font-medium text-[#44474B]"
            >
              Catatan (opsional)
            </label>
            <input
              id="reweigh-notes"
              type="text"
              value={notes}
              disabled={isLocked}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Ditimbang ulang saat muat."
              className="w-full h-11 rounded-xl border border-[#E2E8F0] bg-white px-3.5 text-sm text-[#141A21] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#004E5E] disabled:bg-[#F1F5F9] disabled:opacity-60"
            />
          </div>

          {/* Kotak Peringatan Amber */}
          <div className="rounded-xl border border-[#FCD34D] bg-[#FEF3C7] p-3.5 flex items-start gap-2.5 text-[#92400E]">
            <AlertTriangle
              className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]"
              aria-hidden="true"
            />
            <p className="text-xs leading-relaxed">
              <span className="font-semibold">Peringatan:</span>{' '}
              {isLowerWeight ? (
                <>
                  Berat aktual tidak boleh melebihi berat tercatat (tidak ada
                  top-up). Susut{' '}
                  <span className="font-mono font-semibold">
                    {formatDecimalComma(shrinkageKg)} kg
                  </span>
                  ; total pesanan disesuaikan.
                </>
              ) : isSurplusWeight ? (
                'Berat aktual tidak boleh melebihi berat tercatat (tidak ada top-up). Surplus timbang akan ditolak sistem.'
              ) : isNegativeWeight ? (
                'Berat aktual tidak boleh bernilai negatif.'
              ) : isEqualWeight || !hasInput || !isNumericInput ? (
                'Berat aktual tidak boleh melebihi berat tercatat (tidak ada top-up). Masukkan berat lebih kecil jika ada penyusutan.'
              ) : null}
            </p>
          </div>

          {/* Footer Tombol: 2 kolom sejajar di mobile, rata kanan di >= md */}
          <div className="pt-1 grid grid-cols-2 gap-2.5 w-full md:flex md:w-auto md:items-center md:justify-end">
            <Button
              variant="secondary"
              size="sm"
              disabled={isLocked}
              onClick={onClose}
              className="w-full md:w-auto rounded-xl px-5 py-2.5 text-xs font-semibold border-[#E2E8F0]"
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant={savedSuccess ? 'teal' : 'primary'}
              size="sm"
              loading={saving}
              loadingText="Menyimpan..."
              disabled={isLocked || !isNumericInput || isNegativeWeight}
              className="w-full md:w-auto rounded-xl px-5 py-2.5 text-xs font-semibold"
            >
              {savedSuccess ? (
                <>
                  <Check aria-hidden="true" className="w-3.5 h-3.5" />
                  <span>Tersimpan</span>
                </>
              ) : (
                'Simpan Berat Aktual'
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
