import { useEffect, useState } from 'react'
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
    batchItem?.actual_qty_kg !== null && batchItem?.actual_qty_kg !== undefined
      ? batchItem.actual_qty_kg
      : batchItem?.actual_kg !== null && batchItem?.actual_kg !== undefined
        ? batchItem.actual_kg
        : batchItem?.expected_kg ?? batchItem?.qty_kg ?? 0
  return roundWeight(value)
}

function getDefaultRecordedLocation(batchItem, batchMap) {
  const liveBatch = batchMap?.get?.(batchItem?.batch_id)
  if (
    liveBatch?.current_location === 'HUB' ||
    liveBatch?.current_location === 'COLD_STORAGE'
  ) {
    return liveBatch.current_location
  }
  return batchItem?.current_location === 'COLD_STORAGE' ? 'COLD_STORAGE' : 'HUB'
}

function getDefaultActualInput(recordedKg) {
  if (!Number.isFinite(recordedKg) || recordedKg <= 0.5) {
    return ''
  }
  const suggested = roundWeight(recordedKg - 0.5)
  return String(suggested)
}

/**
 * Modal Timbang Ulang monokrom persis wireframe "Operasional – Timbang Ulang (modal)".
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

  const [selectedIndex, setSelectedIndex] = useState(safeInitialIndex)
  const activeBatchItem = batchItems[selectedIndex] || batchItems[0] || null
  const recordedKg = getRecordedKg(activeBatchItem)
  const recordedLocation = getDefaultRecordedLocation(activeBatchItem, batchMap)
  const recordedLocationLabel =
    recordedLocation === 'COLD_STORAGE' ? 'Cold Storage' : 'Hub'

  const [actualKgInput, setActualKgInput] = useState(() =>
    getDefaultActualInput(recordedKg)
  )
  const [reason, setReason] = useState('PENYUSUTAN_ALAMI')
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

  if (!task || !activeBatchItem) {
    return null
  }

  const handleSelectBatch = (index) => {
    if (saving || index === selectedIndex) {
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
  const isLowerWeight =
    isNumericInput && parsedActual >= 0 && parsedActual < recordedKg
  const isSurplusWeight = isNumericInput && parsedActual > recordedKg
  const isEqualWeight = isNumericInput && parsedActual === recordedKg
  const isNegativeWeight = isNumericInput && parsedActual < 0

  const shrinkageKg = isLowerWeight
    ? roundWeight(recordedKg - parsedActual)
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
        actual_kg: roundWeight(parsedActual),
        reason,
        notes: String(notes || '').trim() || null,
      })

      await onSaved()

      showToast(
        `Timbang ulang ${activeBatchItem.batch_id} tersimpan (berat aktual ${formatDecimalComma(parsedActual)} kg).`,
        'success'
      )
      if (Array.isArray(response?.warnings) && response.warnings.length > 0) {
        response.warnings.forEach((msg) => showToast(msg, 'info', 8000))
      }
      onClose()
    } catch (error) {
      handleApiError(error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {/* Bottom Sheet Mobile (< md) persis wireframe "Operasional – Timbang Ulang (sheet)" */}
      <div
        className="fixed inset-0 z-50 flex items-end bg-[var(--text-primary)]/45 md:hidden"
        onClick={() => {
          if (!saving) {
            onClose()
          }
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reweigh-sheet-title"
      >
        <div
          className="w-full max-h-[90vh] overflow-y-auto rounded-t-3xl bg-[var(--bg-surface)] p-5 pt-3 pb-6"
          onClick={(event) => event.stopPropagation()}
        >
          {/* Drag handle abu-abu di tengah atas */}
          <div
            aria-hidden="true"
            className="mx-auto mb-3.5 h-1 w-10 rounded-full bg-[var(--border-default)]"
          />

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1">
              <h2
                id="reweigh-sheet-title"
                className="text-xl font-bold tracking-tight text-[var(--text-primary)]"
              >
                Timbang Ulang
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {activeBatchItem.batch_id} · {recordedLocationLabel} ·{' '}
                {task.order_id} · {task.destination_name}
              </p>
            </div>

            {/* Pemilih batch ringkas jika pesanan punya >1 batch_items */}
            {batchItems.length > 1 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-secondary)]">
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
                        key={`mobile-${item.trip_stop_cargo_id}-${item.batch_id}`}
                        type="button"
                        disabled={saving}
                        onClick={() => handleSelectBatch(idx)}
                        className={[
                          'rounded-lg border px-3 py-1.5 text-xs transition-colors',
                          isSelected
                            ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]',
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

            {/* Baris 2 kolom sejajar: Berat tercatat & Berat aktual (kg) */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="reweigh-expected-kg-mobile"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Berat tercatat
                </label>
                <div
                  id="reweigh-expected-kg-mobile"
                  aria-readonly="true"
                  className="h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 flex items-center text-sm text-[var(--text-primary)]"
                >
                  {formatDecimalComma(recordedKg)} kg
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reweigh-actual-kg-mobile"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Berat aktual (kg)
                </label>
                <input
                  id="reweigh-actual-kg-mobile"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={actualKgInput}
                  disabled={saving}
                  onChange={(event) => setActualKgInput(event.target.value)}
                  placeholder="14.5"
                  className={[
                    'w-full h-11 rounded-xl border bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]',
                    hasInput &&
                    (!isNumericInput || isSurplusWeight || isNegativeWeight)
                      ? 'border-[var(--border-warning)]'
                      : 'border-[var(--border-default)]',
                  ].join(' ')}
                />
              </div>
            </div>

            {/* Field lebar penuh: Alasan */}
            <div className="space-y-1.5">
              <label
                htmlFor="reweigh-reason-mobile"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Alasan
              </label>
              <select
                id="reweigh-reason-mobile"
                value={reason}
                disabled={saving}
                onChange={(event) => setReason(event.target.value)}
                className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
              >
                {SHRINKAGE_REASON_OPTIONS.map((opt) => (
                  <option key={`mobile-opt-${opt.value}`} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Field lebar penuh: Catatan (opsional) */}
            <div className="space-y-1.5">
              <label
                htmlFor="reweigh-notes-mobile"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Catatan (opsional)
              </label>
              <input
                id="reweigh-notes-mobile"
                type="text"
                value={notes}
                disabled={saving}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Ditimbang ulang saat muat."
                className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]"
              />
            </div>

            {/* Kotak PERINGATAN monokrom */}
            <div className="rounded-xl border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] p-3 flex items-start gap-2.5">
              <span className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-primary)] shrink-0 mt-0.5">
                PERINGATAN
              </span>
              <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                {isLowerWeight
                  ? `Berat aktual tidak boleh melebihi berat tercatat (tidak ada top-up). Susut ${formatDecimalComma(shrinkageKg)} kg.`
                  : isSurplusWeight
                    ? 'Berat aktual tidak boleh melebihi berat tercatat (tidak ada top-up). Surplus timbang akan ditolak sistem.'
                    : isNegativeWeight
                      ? 'Berat aktual tidak boleh bernilai negatif.'
                      : 'Berat aktual tidak boleh melebihi berat tercatat (tidak ada top-up). Masukkan berat lebih kecil jika ada penyusutan.'}
              </p>
            </div>

            {/* 2 tombol lebar penuh bertumpuk */}
            <div className="space-y-2.5 pt-1">
              <Button
                type="submit"
                variant="primary"
                fullWidth
                loading={saving}
                disabled={saving || !isNumericInput || isNegativeWeight}
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Simpan Berat Aktual
              </Button>
              <Button
                type="button"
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

      {/* Modal Terpusat Tablet (md sampai < lg) persis desain Operasional – Timbang Ulang (modal) tablet */}
      <div
        className="hidden md:flex lg:hidden fixed inset-0 z-50 items-center justify-center bg-[var(--text-primary)]/45 p-6"
        onClick={() => {
          if (!saving) {
            onClose()
          }
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reweigh-tablet-title"
      >
        <div
          className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6"
          onClick={(event) => event.stopPropagation()}
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1">
              <h2
                id="reweigh-tablet-title"
                className="text-xl font-bold tracking-tight text-[var(--text-primary)]"
              >
                Timbang Ulang
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {activeBatchItem.batch_id} · {recordedLocationLabel} ·{' '}
                {task.order_id} · {task.destination_name}
              </p>
            </div>

            {/* Pilihan batch ringkas khusus pesanan campuran (>1 batch_items) */}
            {batchItems.length > 1 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-secondary)]">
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
                        key={`tablet-${item.trip_stop_cargo_id}-${item.batch_id}`}
                        type="button"
                        disabled={saving}
                        onClick={() => handleSelectBatch(idx)}
                        className={[
                          'rounded-lg border px-3 py-1.5 text-xs transition-colors',
                          isSelected
                            ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]',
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

            {/* Grid 2 kolom: Berat tercatat & Berat aktual (kg) */}
            <div className="grid grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="reweigh-expected-kg-tablet"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Berat tercatat
                </label>
                <div
                  id="reweigh-expected-kg-tablet"
                  aria-readonly="true"
                  className="h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 flex items-center text-sm text-[var(--text-primary)]"
                >
                  {formatDecimalComma(recordedKg)} kg
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reweigh-actual-kg-tablet"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Berat aktual (kg)
                </label>
                <input
                  id="reweigh-actual-kg-tablet"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={actualKgInput}
                  disabled={saving}
                  onChange={(event) => setActualKgInput(event.target.value)}
                  placeholder="14.5"
                  className={[
                    'w-full h-11 rounded-xl border bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]',
                    hasInput &&
                    (!isNumericInput || isSurplusWeight || isNegativeWeight)
                      ? 'border-[var(--border-warning)]'
                      : 'border-[var(--border-default)]',
                  ].join(' ')}
                />
              </div>
            </div>

            {/* Dropdown Alasan */}
            <div className="space-y-1.5">
              <label
                htmlFor="reweigh-reason-tablet"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Alasan
              </label>
              <select
                id="reweigh-reason-tablet"
                value={reason}
                disabled={saving}
                onChange={(event) => setReason(event.target.value)}
                className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
              >
                {SHRINKAGE_REASON_OPTIONS.map((opt) => (
                  <option key={`tablet-opt-${opt.value}`} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Input Catatan (opsional) */}
            <div className="space-y-1.5">
              <label
                htmlFor="reweigh-notes-tablet"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Catatan (opsional)
              </label>
              <input
                id="reweigh-notes-tablet"
                type="text"
                value={notes}
                disabled={saving}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Ditimbang ulang saat muat."
                className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]"
              />
            </div>

            {/* Strip monokrom PERINGATAN */}
            <div className="rounded-xl border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-3.5 py-3 flex items-center gap-3">
              <span className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-primary)] shrink-0">
                PERINGATAN
              </span>
              <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                {isLowerWeight ? (
                  <>
                    Berat aktual tidak boleh melebihi berat tercatat (tanpa
                    top-up).{' '}
                    <span className="font-semibold">
                      Susut {formatDecimalComma(shrinkageKg)} kg;
                    </span>{' '}
                    total pesanan disesuaikan.
                  </>
                ) : isSurplusWeight ? (
                  'Berat aktual tidak boleh melebihi berat tercatat (tanpa top-up). Surplus timbang akan ditolak sistem.'
                ) : isNegativeWeight ? (
                  'Berat aktual tidak boleh bernilai negatif.'
                ) : isEqualWeight || !hasInput || !isNumericInput ? (
                  'Berat aktual tidak boleh melebihi berat tercatat (tanpa top-up). Masukkan berat lebih kecil jika ada penyusutan.'
                ) : null}
              </p>
            </div>

            {/* Tombol bawah rata kanan */}
            <div className="pt-1 flex items-center justify-end gap-2.5">
              <Button
                variant="secondary"
                size="md"
                disabled={saving}
                onClick={onClose}
                className="rounded-xl px-5"
              >
                Batal
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={saving}
                disabled={saving || !isNumericInput || isNegativeWeight}
                className="rounded-xl px-5"
              >
                Simpan Berat Aktual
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
        aria-labelledby="reweigh-modal-title"
      >
        <div
          className="w-full max-w-xl rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden"
          onClick={(event) => event.stopPropagation()}
        >
          <form onSubmit={handleSubmit} className="p-6 sm:p-7 space-y-5">
            {/* Header bersih tanpa tombol silang tambahan */}
            <div className="space-y-1">
              <h2
                id="reweigh-modal-title"
                className="text-xl font-bold tracking-tight text-[var(--text-primary)]"
              >
                Timbang Ulang
              </h2>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                {activeBatchItem.batch_id} · {recordedLocationLabel} ·{' '}
                {task.order_id} · {task.destination_name}
              </p>
            </div>

            {/* Pilihan batch ringkas khusus pesanan campuran (>1 batch_items) */}
            {batchItems.length > 1 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-secondary)]">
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
                        disabled={saving}
                        onClick={() => handleSelectBatch(idx)}
                        className={[
                          'rounded-lg border px-3 py-1.5 text-xs transition-colors',
                          isSelected
                            ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]',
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

            {/* Baris 2 kolom sejajar: Berat tercatat & Berat aktual (kg) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="reweigh-expected-kg"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Berat tercatat
                </label>
                <div
                  id="reweigh-expected-kg"
                  aria-readonly="true"
                  className="h-11 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 flex items-center text-sm text-[var(--text-primary)]"
                >
                  {formatDecimalComma(recordedKg)} kg
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reweigh-actual-kg"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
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
                  disabled={saving}
                  onChange={(event) => setActualKgInput(event.target.value)}
                  placeholder="14.5"
                  className={[
                    'w-full h-11 rounded-lg border bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]',
                    hasInput && (!isNumericInput || isSurplusWeight || isNegativeWeight)
                      ? 'border-[var(--border-warning)]'
                      : 'border-[var(--border-default)]',
                  ].join(' ')}
                />
              </div>
            </div>

            {/* Field lebar penuh: Alasan */}
            <div className="space-y-1.5">
              <label
                htmlFor="reweigh-reason"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Alasan
              </label>
              <select
                id="reweigh-reason"
                value={reason}
                disabled={saving}
                onChange={(event) => setReason(event.target.value)}
                className="w-full h-11 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
              >
                {SHRINKAGE_REASON_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Field lebar penuh: Catatan (opsional) */}
            <div className="space-y-1.5">
              <label
                htmlFor="reweigh-notes"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Catatan (opsional)
              </label>
              <input
                id="reweigh-notes"
                type="text"
                value={notes}
                disabled={saving}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Ditimbang ulang saat muat."
                className="w-full h-11 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]"
              />
            </div>

            {/* Kotak PERINGATAN monokrom */}
            <div className="rounded-lg border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-3.5 py-3 flex items-center gap-3">
              <span className="inline-flex items-center justify-center rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-primary)] shrink-0">
                PERINGATAN
              </span>
              <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                {isLowerWeight ? (
                  <>
                    Berat aktual tidak boleh melebihi berat tercatat (tidak ada
                    top-up).{' '}
                    <span className="font-semibold">
                      Susut {formatDecimalComma(shrinkageKg)} kg;
                    </span>{' '}
                    total pesanan disesuaikan.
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

            {/* Footer tombol kanan bawah */}
            <div className="pt-1 flex items-center justify-end gap-2.5">
              <Button
                variant="secondary"
                size="md"
                disabled={saving}
                onClick={onClose}
              >
                Batal
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={saving}
                disabled={saving || !isNumericInput || isNegativeWeight}
              >
                Simpan Berat Aktual
              </Button>
            </div>
          </form>
        </div>
      </div>
    </>
  )
}
