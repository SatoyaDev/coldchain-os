import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useInbox } from '../../../context/InboxContext'
import { useSuccessToast } from '../../../context/SuccessToastContext'
import { rejectRecommendation } from '../../../services/api'
import Button from '../../ui/Button'

const DEFAULT_QUICK_REASONS = [
  'Biaya terlalu mahal',
  'Jadwal berangkat tidak cocok',
  'Urutan pemberhentian kurang sesuai',
  'Kapasitas atau jenis kendaraan kurang sesuai',
]

const MIN_AI_OVERLAY_MS = 4500

/**
 * Modal penolakan rencana pengiriman AI (tema Berry Slate).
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

  const { showSuccessToast } = useSuccessToast()
  const { pushActivity } = useInbox()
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

    const startedAt = Date.now()
    let updatedRec = null
    let rejectError = null
    setSubmitting(true)
    try {
      updatedRec = await rejectRecommendation(
        recommendation.recommendation_id,
        finalReason
      )
      await onRejected(updatedRec)
    } catch (error) {
      rejectError = error
    } finally {
      if (!rejectError) {
        const remaining = Math.max(
          0,
          MIN_AI_OVERLAY_MS - (Date.now() - startedAt)
        )
        if (remaining > 0) {
          await new Promise((resolve) => setTimeout(resolve, remaining))
        }
      }
      setSubmitting(false)
    }

    if (rejectError) {
      handleApiError(rejectError)
      return
    }

    onClose()

    if (updatedRec?.status === 'DIREVISI_AI') {
      pushActivity({
        role: 'hub',
        type: 'plan',
        categoryLabel: 'Revisi AI',
        title: `Rencana ${updatedRec.recommendation_id || recommendation.recommendation_id} direvisi AI`,
        message: `Alasan penolakan: "${finalReason}". Draf revisi siap ditinjau.`,
        route: `/hub/rencana?plan=${encodeURIComponent(updatedRec.recommendation_id || recommendation.recommendation_id)}`,
      })
      showSuccessToast({
        title: 'Rencana Direvisi AI',
        description:
          'AI telah menyusun ulang draf rencana berdasarkan alasan penolakan Anda.',
        details: [
          {
            label: 'Kode rencana',
            value: updatedRec.recommendation_id || recommendation.recommendation_id,
            mono: true,
          },
          {
            label: 'Status',
            value: 'Direvisi AI',
            accent: true,
            divider: true,
          },
        ],
      })
    } else if (updatedRec?.status === 'DITOLAK' && updatedRec?.cargo_held) {
      pushActivity({
        role: 'hub',
        type: 'warning',
        categoryLabel: 'Muatan Ditahan',
        title: `Rencana ${recommendation.recommendation_id} ditolak`,
        message: `Muatan ditahan dari perencanaan otomatis. Gunakan Susun Ulang bila siap.`,
        route: `/hub/rencana?replan=${encodeURIComponent(recommendation.recommendation_id)}`,
      })
      showSuccessToast({
        title: 'Rencana Ditolak & Muatan Ditahan',
        description:
          'Tidak ditemukan alternatif otomatis. Gunakan tombol Susun Ulang bila ingin menyusun draf baru dari muatan ini.',
        details: [
          {
            label: 'Kode rencana',
            value: recommendation.recommendation_id,
            mono: true,
          },
        ],
      })
    } else {
      pushActivity({
        role: 'hub',
        type: 'warning',
        categoryLabel: 'Rencana Ditolak',
        title: `Rencana ${recommendation.recommendation_id} ditolak`,
        message: `Penolakan dicatat (${finalReason}).`,
        route: '/hub/rencana',
      })
      showSuccessToast({
        title: 'Penolakan Rencana Dicatat',
        description:
          'Rencana telah ditolak. Anda dapat menyusun ulang rencana kapan saja jika diperlukan.',
        details: [
          {
            label: 'Kode rencana',
            value: recommendation.recommendation_id,
            mono: true,
          },
        ],
      })
    }
  }

  // Overlay Kartu Loading Tolak Rencana (frame 2417:491)
  if (submitting) {
    return (
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0F1729]/55 p-4"
        role="dialog"
        aria-modal="true"
        aria-live="polite"
        aria-labelledby="reject-loading-title"
      >
        <div className="w-full max-w-[420px] rounded-[12px] bg-white p-6 shadow-2xl space-y-2.5">
          <div className="flex items-center gap-3">
            <Loader2
              aria-hidden="true"
              className="w-6 h-6 shrink-0 animate-spin text-[#004E5E]"
            />
            <h2
              id="reject-loading-title"
              className="text-[18px] font-semibold leading-snug text-[#0F1729]"
            >
              AI sedang mencari rencana pengganti...
            </h2>
          </div>
          <p className="text-[13px] font-medium leading-relaxed text-[#4D5461]">
            Memeriksa muatan, armada, dan rute. Bisa memakan waktu sampai
            sekitar 45 detik. Jangan tutup halaman ini.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141A21]/50 p-4 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="reject-plan-modal-title"
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-[#E2E8F0] bg-white p-5 sm:p-7 shadow-2xl my-auto"
        onClick={(event) => event.stopPropagation()}
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Header */}
          <div>
            <h2
              id="reject-plan-modal-title"
              className="font-display font-bold text-[26px] leading-tight tracking-[-0.01em] text-[#141A21]"
            >
              Tolak Rencana
            </h2>
            <p className="mt-1 font-mono text-xs text-[#44474B]">
              {recommendation.recommendation_id} · pilih satu alasan
            </p>
          </div>

          {/* Daftar Opsi Radio Alasan Cepat */}
          <div
            className="space-y-3"
            role="radiogroup"
            aria-label="Alasan cepat penolakan"
          >
            {quickReasons.map((reason) => {
              const isSelected = selectedQuickReason === reason
              return (
                <button
                  key={reason}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => handleSelectQuick(reason)}
                  className="w-full flex items-center gap-3 py-1 text-left text-sm text-[#141A21] hover:text-[#0F172A] transition-colors"
                >
                  <span
                    aria-hidden="true"
                    className={[
                      'w-[18px] h-[18px] rounded-full shrink-0 transition-colors',
                      isSelected
                        ? 'border-[5px] border-[#AE2D3F] bg-white'
                        : 'border border-[#94A3B8] bg-white',
                    ].join(' ')}
                  />
                  <span className={isSelected ? 'font-medium' : 'font-normal'}>
                    {reason}
                  </span>
                </button>
              )
            })}
          </div>

          {/* Input Alasan Lain */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="reject-custom-reason"
                className="block text-xs font-medium text-[#44474B]"
              >
                Atau tulis alasan lain (maks. 300 karakter)
              </label>
              {customReason.length > 0 ? (
                <span className="font-mono text-[11px] text-[#44474B]">
                  {customReason.length}/300
                </span>
              ) : null}
            </div>
            <input
              id="reject-custom-reason"
              type="text"
              maxLength={300}
              value={customReason}
              onChange={handleCustomChange}
              placeholder="Tulis alasan di sini"
              className="w-full h-11 rounded-xl border border-[#E2E8F0] bg-white px-3.5 text-sm text-[#141A21] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#004E5E]"
            />
          </div>

          {/* Footer Tombol: 2 kolom sejajar di mobile, rata kanan di >= md */}
          <div className="pt-1 grid grid-cols-2 gap-2.5 w-full md:flex md:w-auto md:items-center md:justify-end">
            <Button
              variant="secondary"
              size="sm"
              onClick={onClose}
              className="w-full md:w-auto rounded-xl px-5 py-2.5 text-xs font-semibold border-[#E2E8F0]"
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!isReasonValid}
              className="w-full md:w-auto rounded-xl px-5 py-2.5 text-xs font-semibold"
            >
              Kirim Penolakan
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
