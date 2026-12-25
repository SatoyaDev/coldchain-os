import { useEffect, useState } from 'react'
import { rejectRecommendation } from '../../../services/api'
import Button from '../../ui/Button'

const DEFAULT_QUICK_REASONS = [
  'Biaya terlalu mahal',
  'Jadwal berangkat tidak cocok',
  'Urutan pemberhentian kurang sesuai',
  'Kapasitas atau jenis kendaraan kurang sesuai',
]

function formatShortDayMonth(tripDate) {
  if (!tripDate) {
    return ''
  }
  const raw = String(tripDate).trim()
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00+08:00`)
    : new Date(raw)
  if (Number.isNaN(parsed.getTime())) {
    return raw
  }
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Makassar',
  }).format(parsed)
}

function getRecSequenceNumber(recommendationId) {
  const parts = String(recommendationId || '').split('-')
  return parts[parts.length - 1] || '-'
}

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
    const value = String(event.target.value || '').slice(0, 300)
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
      } else if (
        updatedRec?.status === 'DITOLAK' &&
        Array.isArray(updatedRec.discussion_history) &&
        updatedRec.discussion_history.some(
          (entry) =>
            entry.role === 'AI' &&
            String(entry.message || '')
              .toLowerCase()
              .includes('tidak tersedia alternatif')
        )
      ) {
        showToast(
          `Alternatif baru tidak tersedia untuk ${recommendation.recommendation_id}. Anda tetap dapat menyetujui atau memulihkan rencana layak terakhir.`,
          'info'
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

  const shortTripDate = formatShortDayMonth(recommendation.trip_date)
  const recSeq = getRecSequenceNumber(recommendation.recommendation_id)

  return (
    <>
      {/* Bottom Sheet Mobile (< md) persis wireframe Rencana – Tolak (alasan cepat)mobile */}
      <div
        className="fixed inset-0 z-50 flex items-end bg-[var(--text-primary)]/45 md:hidden"
        onClick={() => {
          if (!submitting) {
            onClose()
          }
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reject-plan-sheet-title"
      >
        <div
          className="w-full max-h-[90vh] overflow-y-auto rounded-t-3xl bg-[var(--bg-surface)] px-5 pt-3 pb-6"
          onClick={(event) => event.stopPropagation()}
        >
          <div
            aria-hidden="true"
            className="mx-auto mb-3.5 h-1 w-10 rounded-full bg-[var(--border-default)]"
          />

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="space-y-1.5">
              <h2
                id="reject-plan-sheet-title"
                className="text-lg font-bold tracking-tight text-[var(--text-primary)] leading-snug"
              >
                Tolak rencana pengiriman{shortTripDate ? ` ${shortTripDate}` : ''}
              </h2>
              <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                ID rencana: {recommendation.recommendation_id} (REC =
                rekomendasi, AI = disusun oleh agen AI, {recSeq} = nomor urut)
              </p>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Pilih alasan cepat atau tulis sendiri. AI menyusun ulang dan
                alasan Anda tercatat di riwayat diskusi.
              </p>
            </div>

            <div
              className="space-y-2"
              role="radiogroup"
              aria-label="Alasan cepat penolakan"
            >
              {quickReasons.map((reason) => {
                const isSelected = selectedQuickReason === reason
                return (
                  <button
                    key={`mobile-${reason}`}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={submitting}
                    onClick={() => handleSelectQuick(reason)}
                    className={[
                      'w-full flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left text-sm transition-colors',
                      isSelected
                        ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)] font-medium text-[var(--text-primary)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    <span
                      aria-hidden="true"
                      className={[
                        'w-4 h-4 rounded-full border flex items-center justify-center shrink-0 bg-[var(--bg-surface)]',
                        isSelected
                          ? 'border-[var(--text-primary)]'
                          : 'border-[var(--border-dashed)]',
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

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="reject-custom-reason-mobile"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Alasan lain (1–300 karakter)
                </label>
                {customReason.length > 0 ? (
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    {customReason.length}/300
                  </span>
                ) : null}
              </div>
              <input
                id="reject-custom-reason-mobile"
                type="text"
                maxLength={300}
                disabled={submitting}
                value={customReason}
                onChange={handleCustomChange}
                placeholder="Tulis alasan Anda..."
                className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]"
              />
            </div>

            <div className="space-y-2.5 pt-1">
              <Button
                type="submit"
                variant="primary"
                fullWidth
                loading={submitting}
                disabled={submitting || !isReasonValid}
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Kirim Penolakan
              </Button>
              <Button
                variant="secondary"
                fullWidth
                disabled={submitting}
                onClick={onClose}
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Batal
              </Button>
            </div>
          </form>
        </div>
      </div>

      {/* Modal Terpusat Tablet (md sampai < lg) persis desain Rencana – Tolak (alasan cepat) tablet */}
      <div
        className="hidden md:flex lg:hidden fixed inset-0 z-50 items-center justify-center bg-[var(--text-primary)]/45 p-6"
        onClick={() => {
          if (!submitting) {
            onClose()
          }
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reject-plan-tablet-title"
      >
        <div
          className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xl"
          onClick={(event) => event.stopPropagation()}
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Header */}
            <div className="space-y-1.5">
              <h2
                id="reject-plan-tablet-title"
                className="text-xl font-bold tracking-tight text-[var(--text-primary)]"
              >
                Tolak rencana pengiriman
                {shortTripDate ? ` ${shortTripDate}` : ''}
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                ID rencana: {recommendation.recommendation_id} (REC =
                rekomendasi, AI = disusun oleh agen AI, {recSeq} = nomor urut).
                Pilih alasan cepat atau tulis sendiri; AI menyusun ulang dan
                alasan Anda tercatat di riwayat diskusi.
              </p>
            </div>

            {/* 4 Kartu Opsi Radio Alasan Cepat */}
            <div
              className="space-y-2.5"
              role="radiogroup"
              aria-label="Alasan cepat penolakan"
            >
              {quickReasons.map((reason) => {
                const isSelected = selectedQuickReason === reason
                return (
                  <button
                    key={`tablet-${reason}`}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={submitting}
                    onClick={() => handleSelectQuick(reason)}
                    className={[
                      'w-full flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left text-sm transition-colors',
                      isSelected
                        ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)] font-medium text-[var(--text-primary)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]',
                    ].join(' ')}
                  >
                    <span
                      aria-hidden="true"
                      className={[
                        'w-4 h-4 rounded-full border flex items-center justify-center shrink-0 bg-[var(--bg-surface)]',
                        isSelected
                          ? 'border-[var(--text-primary)]'
                          : 'border-[var(--border-dashed)]',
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

            {/* Input Alasan lain */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="reject-custom-reason-tablet"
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
              <input
                id="reject-custom-reason-tablet"
                type="text"
                maxLength={300}
                disabled={submitting}
                value={customReason}
                onChange={handleCustomChange}
                placeholder="Tulis alasan Anda..."
                className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]"
              />
            </div>

            {/* Tombol bawah rata kanan */}
            <div className="pt-1 flex items-center justify-end gap-2.5">
              <Button
                variant="secondary"
                size="md"
                disabled={submitting}
                onClick={onClose}
                className="rounded-xl px-5"
              >
                Batal
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={submitting}
                disabled={submitting || !isReasonValid}
                className="rounded-xl px-5"
              >
                Kirim Penolakan
              </Button>
            </div>
          </form>
        </div>
      </div>

      {/* Modal Tengah Desktop (>= lg) — identik tanpa perubahan */}
      <div
        className="hidden lg:flex fixed inset-0 z-50 items-center justify-center bg-[var(--text-primary)]/45 p-4"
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
        className="w-full max-w-xl rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xl overflow-hidden"
        onClick={(event) => event.stopPropagation()}
      >
        <form onSubmit={handleSubmit} className="p-6 sm:p-7 space-y-4">
          {/* Header */}
          <div className="space-y-1.5">
            <h2
              id="reject-plan-modal-title"
              className="text-xl font-bold tracking-tight text-[var(--text-primary)]"
            >
              Tolak rencana {recommendation.recommendation_id}
            </h2>
            <p className="text-xs sm:text-sm leading-relaxed text-[var(--text-secondary)]">
              Pilih alasan cepat atau tulis sendiri. AI akan menyusun ulang
              rencana sesuai alasan Anda, dan alasan ini tercatat di riwayat
              diskusi.
            </p>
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
    </>
  )
}
