import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { rejectRecommendation } from '../../../services/api'
import Button from '../../ui/Button'

const DEFAULT_QUICK_REASONS = [
  'Biaya terlalu mahal',
  'Jadwal berangkat tidak cocok',
  'Urutan pemberhentian kurang sesuai',
  'Kapasitas atau jenis kendaraan kurang sesuai',
]

/**
 * Modal penolakan rencana pengiriman AI (persis wireframe Rencana – Tolak).
 * Mengirim alasan cepat atau alasan kustom (1–300 karakter) ke endpoint reject.
 */
export default function RejectRecommendationModal({
  recommendation,
  onClose,
  onRejected,
  showToast,
  handleApiError,
}) {
  const quickReasons =
    Array.isArray(recommendation?.quick_reject_reasons) &&
    recommendation.quick_reject_reasons.length > 0
      ? recommendation.quick_reject_reasons
      : DEFAULT_QUICK_REASONS

  const [selectedQuickReason, setSelectedQuickReason] = useState(
    quickReasons[0] || ''
  )
  const [customReason, setCustomReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !submitting) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, submitting])

  if (!recommendation) {
    return null
  }

  const trimmedCustom = customReason.trim()
  const finalReason = trimmedCustom || selectedQuickReason.trim()
  const isReasonValid = finalReason.length >= 1 && finalReason.length <= 300

  const handleSelectQuick = (reason) => {
    if (submitting) {
      return
    }
    setSelectedQuickReason(reason)
    setCustomReason('')
  }

  const handleCustomChange = (event) => {
    const value = event.target.value
    setCustomReason(value)
    if (value.trim().length > 0) {
      setSelectedQuickReason('')
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    if (!isReasonValid) {
      showToast(
        'Pilih salah satu alasan cepat atau tulis alasan Anda (1–300 karakter).',
        'error'
      )
      return
    }

    setSubmitting(true)
    try {
      const updatedRec = await rejectRecommendation(
        recommendation.recommendation_id,
        finalReason
      )
      await onRejected(updatedRec)
      if (updatedRec?.status === 'DIREVISI_AI') {
        showToast(
          `Rencana ${recommendation.recommendation_id} telah direvisi AI berdasarkan alasan Anda.`,
          'success'
        )
      } else {
        showToast(
          `Penolakan rencana ${recommendation.recommendation_id} berhasil dicatat.`,
          'info'
        )
      }
      onClose()
    } catch (error) {
      handleApiError(error)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      onClick={() => {
        if (!submitting) {
          onClose()
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="reject-plan-modal-title"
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
                id="reject-plan-modal-title"
                className="text-lg font-bold text-[var(--text-primary)]"
              >
                Tolak rencana {recommendation.recommendation_id}
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Pilih alasan cepat atau tulis sendiri. AI akan menyusun ulang
                rencana sesuai alasan Anda, dan alasan ini tercatat di riwayat
                diskusi.
              </p>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              aria-label="Tutup modal penolakan rencana"
              className="rounded-[var(--radius-md)] border border-[var(--border-default)] p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 4 Pilihan Kartu Radio */}
          <div className="space-y-2.5" role="radiogroup" aria-label="Alasan cepat penolakan">
            {quickReasons.map((reason) => {
              const isSelected = selectedQuickReason === reason
              return (
                <button
                  key={reason}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={submitting}
                  onClick={() => handleSelectQuick(reason)}
                  className={[
                    'w-full flex items-center gap-3 rounded-[var(--radius-md)] border px-3.5 py-3 text-left text-sm transition-colors',
                    isSelected
                      ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)] font-medium text-[var(--text-primary)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]',
                  ].join(' ')}
                >
                  <span
                    aria-hidden="true"
                    className={[
                      'w-4 h-4 rounded-full border flex items-center justify-center shrink-0',
                      isSelected
                        ? 'border-[var(--text-primary)] bg-[var(--bg-surface)]'
                        : 'border-[var(--border-dashed)] bg-[var(--bg-surface)]',
                    ].join(' ')}
                  >
                    {isSelected ? (
                      <span className="w-2 h-2 rounded-full bg-[var(--btn-primary-bg)]" />
                    ) : null}
                  </span>
                  <span>{reason}</span>
                </button>
              )
            })}
          </div>

          {/* Alasan lain */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="reject-custom-reason"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Alasan lain (1–300 karakter, wajib jika tidak memilih di atas)
              </label>
              {customReason.length > 0 ? (
                <span className="text-[11px] text-[var(--text-secondary)]">
                  {customReason.length}/300
                </span>
              ) : null}
            </div>
            <textarea
              id="reject-custom-reason"
              rows={3}
              maxLength={300}
              disabled={submitting}
              value={customReason}
              onChange={handleCustomChange}
              placeholder="Tulis alasan Anda..."
              className="w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)] resize-none"
            />
          </div>

          {/* Footer tombol */}
          <div className="pt-1 flex items-center justify-end gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={submitting}
              onClick={onClose}
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={submitting}
              disabled={submitting || !isReasonValid}
            >
              Kirim Penolakan
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
