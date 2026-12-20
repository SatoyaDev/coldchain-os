import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { reweighBatch } from '../../../services/api'
import { formatWeight } from '../../../utils/formatters'
import Badge from '../../ui/Badge'
import Button from '../../ui/Button'

const SHRINKAGE_REASON_OPTIONS = [
  { value: 'PENYUSUTAN_ALAMI', label: 'Penyusutan alami' },
  { value: 'RUSAK_SORTIR', label: 'Rusak sortir' },
  { value: 'KOREKSI_TIMBANG', label: 'Koreksi timbang' },
]

/**
 * Modal Timbang Ulang monokrom sesuai wireframe Operasional – Timbang Ulang.
 * Menerapkan BR-19: hanya koreksi ke bawah (tanpa surplus/top-up), memakai berat
 * aktual terbaru sebagai expected_kg bila sudah pernah ditimbang sebelumnya.
 */
export default function ReweighModal({
  task,
  batchItem,
  onClose,
  onSaved,
  showToast,
  handleApiError,
}) {
  const recordedKg = Number(
    batchItem?.actual_kg !== null && batchItem?.actual_kg !== undefined
      ? batchItem.actual_kg
      : batchItem?.expected_kg || 0
  )

  const defaultActual =
    recordedKg > 0.5 ? String(Math.round((recordedKg - 0.5) * 100) / 100) : ''

  const [actualKgInput, setActualKgInput] = useState(defaultActual)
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

  if (!task || !batchItem) {
    return null
  }

  const hasInput = actualKgInput !== '' && actualKgInput !== null
  const parsedActual = hasInput ? Number(actualKgInput) : NaN
  const isValidActual =
    Number.isFinite(parsedActual) &&
    parsedActual >= 0 &&
    parsedActual < recordedKg

  const shrinkageKg = isValidActual
    ? Math.round((recordedKg - parsedActual) * 100) / 100
    : null

  let warningText = `Berat aktual tidak boleh melebihi berat tercatat (tidak ada top-up). Masukkan berat aktual di bawah ${formatWeight(recordedKg)}.`
  if (hasInput && Number.isFinite(parsedActual)) {
    if (parsedActual < 0) {
      warningText = 'Berat aktual tidak boleh bernilai negatif.'
    } else if (parsedActual > recordedKg) {
      warningText = `Berat aktual tidak boleh melebihi berat tercatat (${formatWeight(recordedKg)}). Surplus timbang tidak diizinkan (tidak ada top-up).`
    } else if (parsedActual === recordedKg) {
      warningText = `Tidak ada selisih berat untuk dicatat. Berat aktual harus lebih kecil dari ${formatWeight(recordedKg)}.`
    } else {
      warningText = `Berat aktual tidak boleh melebihi berat tercatat (tidak ada top-up). Susut ${formatWeight(shrinkageKg)}; total pesanan disesuaikan.`
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    if (!isValidActual) {
      showToast(warningText, 'error')
      return
    }

    setSaving(true)
    try {
      const recordedLocation =
        batchItem.current_location === 'COLD_STORAGE' ? 'COLD_STORAGE' : 'HUB'

      const response = await reweighBatch(batchItem.batch_id, {
        order_id: task.order_id,
        trip_stop_id: batchItem.trip_stop_id,
        trip_stop_cargo_id: batchItem.trip_stop_cargo_id,
        recorded_location: recordedLocation,
        expected_kg: recordedKg,
        actual_kg: parsedActual,
        reason,
        notes: String(notes || '').trim() || null,
      })

      await onSaved()

      if (Array.isArray(response?.warnings) && response.warnings.length > 0) {
        response.warnings.forEach((msg) => showToast(msg, 'info', 6000))
      } else {
        showToast(
          `Timbang ulang ${batchItem.batch_id} tersimpan (berat aktual ${formatWeight(parsedActual)}).`,
          'success'
        )
      }
      onClose()
    } catch (error) {
      handleApiError(error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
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
        className="w-full max-w-lg rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden"
        onClick={(event) => event.stopPropagation()}
      >
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <h2
                id="reweigh-modal-title"
                className="text-lg font-bold text-[var(--text-primary)]"
              >
                Timbang Ulang
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {batchItem.batch_id} · {task.order_id} · {task.destination_name}
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              aria-label="Tutup modal timbang ulang"
              className="rounded-[var(--radius-md)] border border-[var(--border-default)] p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 2 Kolom: Berat tercatat & Berat aktual (kg) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="reweigh-expected-kg"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Berat tercatat
              </label>
              <div
                id="reweigh-expected-kg"
                className="h-[40px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 flex items-center text-sm font-medium text-[var(--text-primary)]"
              >
                {formatWeight(recordedKg)}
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
                max={recordedKg}
                step="0.1"
                value={actualKgInput}
                disabled={saving}
                onChange={(event) => setActualKgInput(event.target.value)}
                placeholder="Mis. 14.5"
                className={[
                  'w-full h-[40px] rounded-[var(--radius-md)] border bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]',
                  hasInput && !isValidActual
                    ? 'border-[var(--border-warning)]'
                    : 'border-[var(--border-default)]',
                ].join(' ')}
              />
            </div>
          </div>

          {/* Dropdown Alasan */}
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
              className="w-full h-[40px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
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
              className="w-full h-[40px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]"
            />
          </div>

          {/* Kotak PERINGATAN monokrom */}
          <div className="rounded-[var(--radius-md)] border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] p-3 flex items-start gap-2.5">
            <Badge variant="outline" uppercase className="shrink-0 mt-0.5">
              PERINGATAN
            </Badge>
            <p className="text-xs leading-relaxed text-[var(--text-primary)]">
              {warningText}
            </p>
          </div>

          {/* Footer tombol */}
          <div className="pt-1 flex items-center justify-end gap-2.5">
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
              disabled={saving || !isValidActual}
            >
              Simpan Berat Aktual
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
