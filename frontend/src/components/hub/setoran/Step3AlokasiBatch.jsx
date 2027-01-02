import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useInbox } from '../../../context/InboxContext'
import { useSuccessToast } from '../../../context/SuccessToastContext'
import { submitRoutingDecisions } from '../../../services/api'
import {
  MATURITY_LABELS,
  formatHours,
  formatRupiah,
  formatWeight,
} from '../../../utils/formatters'
import Button from '../../ui/Button'

const ROUTE_LABELS = {
  COLD_STORAGE: 'Cold Storage',
  LANGSUNG_JUAL: 'Jual Langsung',
  EKSPOR: 'Ekspor',
}

const DEFAULT_ROUTES_BY_MATURITY = {
  CUKUP_MATANG: ['COLD_STORAGE', 'LANGSUNG_JUAL'],
  SANGAT_MATANG: ['LANGSUNG_JUAL', 'COLD_STORAGE'],
  SIAP_EKSPOR: ['EKSPOR', 'COLD_STORAGE'],
}

function formatRiskMeta(risk) {
  const normalized = String(risk || '').toUpperCase()
  if (normalized === 'RENDAH') {
    return { label: 'Rendah', className: 'text-[#004E5E]' }
  }
  if (normalized === 'SEDANG') {
    return { label: 'Sedang', className: 'text-[#B45309]' }
  }
  if (normalized === 'TINGGI') {
    return { label: 'Tinggi', className: 'text-[#AE2D3F]' }
  }
  return { label: risk || '—', className: 'text-[#141A21]' }
}

// Sisa umur <= 0 = stroberi sudah rusak sebelum sempat terjual atau diserahkan
function formatShelfLifeAtSale(option) {
  if (option.projected_remaining_hours_at_sale > 0) {
    return formatHours(option.projected_remaining_hours_at_sale)
  }
  return option.route === 'EKSPOR'
    ? 'Rusak sebelum diserahkan'
    : 'Rusak sebelum terjual'
}

/**
 * Langkah 3 Input Setoran: Rekomendasi Alokasi per Batch (BR-24, Berry Slate).
 */
export default function Step3AlokasiBatch({
  batches,
  loading,
  triggerRefresh,
  showToast,
  handleApiError,
  onBack,
  onGoToStep1,
}) {
  const navigate = useNavigate()
  const { showSuccessToast } = useSuccessToast()
  const { pushActivity } = useInbox()

  const pendingBatches = useMemo(
    () =>
      (batches || []).filter(
        (batch) => batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI'
      ),
    [batches]
  )

  const [selectedRoutes, setSelectedRoutes] = useState({})
  const [reasons, setReasons] = useState({})
  const [submittingMode, setSubmittingMode] = useState(null)

  // Polling ke GET /api/batches tiap 2,5 detik dijalankan terpusat di AppDataContext
  // selama ada batch dengan routing_recommendation.analysis_status === 'MENUNGGU'.
  const hasAnalyzingBatch = useMemo(
    () =>
      pendingBatches.some(
        (batch) =>
          batch.routing_recommendation?.analysis_status === 'MENUNGGU'
      ),
    [pendingBatches]
  )

  // Batch yang sudah selesai dianalisis dan siap diputuskan
  const readyBatches = useMemo(
    () =>
      pendingBatches.filter((batch) => {
        const rec = batch.routing_recommendation
        return rec && rec.analysis_status !== 'MENUNGGU'
      }),
    [pendingBatches]
  )

  const getEffectiveRoute = (batch) => {
    const rec = batch.routing_recommendation
    const selected = selectedRoutes[batch.batch_id]
    if (selected) {
      const matchedOpt = (rec?.options || []).find((opt) => opt.route === selected)
      if (!matchedOpt || matchedOpt.feasible !== false) {
        return selected
      }
    }
    if (rec?.recommended_route) {
      const recOpt = (rec?.options || []).find(
        (opt) => opt.route === rec.recommended_route
      )
      if (!recOpt || recOpt.feasible !== false) {
        return rec.recommended_route
      }
    }
    const firstFeasible = (rec?.options || []).find((opt) => opt.feasible)
    return firstFeasible?.route || null
  }

  const pendingDecisions = readyBatches.reduce((acc, batch) => {
    const route = getEffectiveRoute(batch)
    if (!route) {
      return acc
    }
    const trimmedReason = String(reasons[batch.batch_id] || '').trim()
    acc.push({
      batch_id: batch.batch_id,
      route,
      reason: trimmedReason || null,
    })
    return acc
  }, [])

  const approveableBatches = readyBatches.filter((batch) =>
    Boolean(batch.routing_recommendation?.recommended_route)
  )

  const handleSelectRoute = (batchId, route) => {
    setSelectedRoutes((prev) => ({
      ...prev,
      [batchId]: route,
    }))
  }

  const handleReasonChange = (batchId, value) => {
    setReasons((prev) => ({
      ...prev,
      [batchId]: value.slice(0, 300),
    }))
  }

  const handleApproveAllRecommended = async () => {
    const eligible = readyBatches.filter(
      (batch) => batch.routing_recommendation?.recommended_route
    )
    if (eligible.length === 0) {
      showToast(
        'Belum ada batch yang selesai dianalisis untuk disetujui.',
        'error'
      )
      return
    }

    const nextSelections = {}
    eligible.forEach((batch) => {
      nextSelections[batch.batch_id] =
        batch.routing_recommendation.recommended_route
    })
    setSelectedRoutes((prev) => ({ ...prev, ...nextSelections }))

    setSubmittingMode('approve_all')
    try {
      await submitRoutingDecisions({
        decisions: eligible.map((batch) => ({
          batch_id: batch.batch_id,
          route: batch.routing_recommendation.recommended_route,
          reason: null,
        })),
      })
      await triggerRefresh()
      const approvedAllocations = eligible.map((batch) => ({
        batch_id: batch.batch_id,
        route_label:
          ROUTE_LABELS[batch.routing_recommendation.recommended_route] ||
          batch.routing_recommendation.recommended_route,
      }))
      navigate('/hub/stok')
      showSuccessToast({
        title: 'Alokasi Batch Disetujui',
        description: `Rute alokasi untuk ${approvedAllocations.length} batch berhasil disimpan.`,
        details: approvedAllocations.map((item, idx) => ({
          label: item.batch_id,
          value: item.route_label,
          monoLabel: true,
          accent: true,
          divider: idx > 0,
        })),
      })
      pushActivity({
        role: 'hub',
        type: 'success',
        categoryLabel: 'Alokasi Batch',
        title: `Alokasi ${approvedAllocations.length} batch disetujui`,
        message: approvedAllocations
          .map((item) => `${item.batch_id} → ${item.route_label}`)
          .join(', '),
        route: '/hub/stok',
      })
    } catch (error) {
      handleApiError(error)
    } finally {
      setSubmittingMode(null)
    }
  }

  const handleSaveDecisions = async () => {
    if (readyBatches.length === 0 || pendingDecisions.length === 0) {
      showToast(
        'Belum ada keputusan alokasi yang siap disimpan.',
        'error'
      )
      return
    }

    const decisions = []
    for (const batch of readyBatches) {
      const route = getEffectiveRoute(batch)
      if (!route) {
        showToast(
          `Pilih rute alokasi yang layak untuk ${batch.batch_id}.`,
          'error'
        )
        return
      }
      const trimmedReason = String(reasons[batch.batch_id] || '').trim()
      decisions.push({
        batch_id: batch.batch_id,
        route,
        reason: trimmedReason || null,
      })
    }

    if (decisions.length === 0) {
      showToast('Daftar keputusan alokasi tidak boleh kosong.', 'error')
      return
    }

    setSubmittingMode('save')
    try {
      await submitRoutingDecisions({ decisions })
      await triggerRefresh()
      const approvedAllocations = decisions.map((decision) => ({
        batch_id: decision.batch_id,
        route_label: ROUTE_LABELS[decision.route] || decision.route,
      }))
      navigate('/hub/stok')
      showSuccessToast({
        title: 'Alokasi Batch Disetujui',
        description: `Keputusan alokasi untuk ${approvedAllocations.length} batch berhasil disimpan.`,
        details: approvedAllocations.map((item, idx) => ({
          label: item.batch_id,
          value: item.route_label,
          monoLabel: true,
          accent: true,
          divider: idx > 0,
        })),
      })
      pushActivity({
        role: 'hub',
        type: 'success',
        categoryLabel: 'Alokasi Batch',
        title: `Keputusan alokasi ${approvedAllocations.length} batch disimpan`,
        message: approvedAllocations
          .map((item) => `${item.batch_id} → ${item.route_label}`)
          .join(', '),
        route: '/hub/stok',
      })
    } catch (error) {
      handleApiError(error)
    } finally {
      setSubmittingMode(null)
    }
  }

  if (loading && pendingBatches.length === 0) {
    return (
      <section className="rounded-xl border border-[#D8DCE2] bg-white p-6 text-sm text-[#44474B]">
        Memuat daftar batch yang menunggu keputusan alokasi...
      </section>
    )
  }

  if (pendingBatches.length === 0) {
    return (
      <section className="rounded-xl border border-[#D8DCE2] bg-white p-8 text-center space-y-4">
        <div className="space-y-1.5 max-w-md mx-auto">
          <h2 className="text-lg font-semibold text-[#141A21]">
            Tidak ada batch yang menunggu keputusan alokasi
          </h2>
          <p className="text-sm text-[#44474B] leading-relaxed">
            Seluruh batch setoran sudah memiliki keputusan alokasi. Anda dapat
            mencatat setoran panen baru atau memantau stok yang sudah aktif.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <Button variant="primary" onClick={onGoToStep1}>
            Input Setoran Baru
          </Button>
          <Button variant="secondary" to="/hub/stok">
            Lihat Stok &amp; Umur Simpan
          </Button>
        </div>
      </section>
    )
  }

  const isSubmitting = submittingMode !== null

  const getOptionsToRender = (batch) => {
    const rec = batch.routing_recommendation
    if (Array.isArray(rec?.options) && rec.options.length > 0) {
      return rec.options
    }
    return (
      rec?.allowed_routes ||
      DEFAULT_ROUTES_BY_MATURITY[batch.maturity_level] || [
        'COLD_STORAGE',
        'LANGSUNG_JUAL',
      ]
    ).map((route) => ({
      route,
      feasible: false,
      projected_remaining_hours_at_sale: null,
      estimated_net_margin_per_kg: null,
      risk: null,
      blockers: [],
      notes: [],
    }))
  }

  // Kartu batch yang konsisten untuk mobile, tablet & desktop (Figma 2128:742 & 2431:908)
  const renderBatchCard = (batch) => {
    const rec = batch.routing_recommendation
    const analysisStatus = rec?.analysis_status || 'MENUNGGU'
    const isAnalyzing = analysisStatus === 'MENUNGGU'
    const maturityLabel =
      MATURITY_LABELS[batch.maturity_level] || batch.maturity_level
    const activeRoute = getEffectiveRoute(batch)
    const optionsToRender = getOptionsToRender(batch)

    return (
      <article
        key={batch.batch_id}
        className="rounded-xl border border-[#D8DCE2] bg-white p-4 md:p-5 space-y-4"
      >
        {/* Header Batch: 2 baris di mobile & tablet (kode di atas, detail di bawah), 1 baris di >= lg */}
        <p className="text-[13px] md:text-[13.5px] leading-snug text-[#44474B]">
          <span className="block lg:inline font-mono font-semibold text-[#141A21]">
            {batch.batch_id}
          </span>
          <span className="hidden lg:inline"> · </span>
          <span className="block lg:inline mt-0.5 lg:mt-0">
            {batch.farmer_name} · {formatWeight(batch.weight_kg)} · Grade{' '}
            {batch.grade} · {maturityLabel}
          </span>
        </p>

        {/* Grid 2 Kartu Pilihan Sejajar */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {optionsToRender.map((option) => {
            const routeLabel = ROUTE_LABELS[option.route] || option.route
            const isRecommended =
              !isAnalyzing && rec?.recommended_route === option.route
            const isFeasible = !isAnalyzing && option.feasible !== false
            const isSelected =
              !isAnalyzing && isFeasible && activeRoute === option.route
            const isUserOverride =
              isSelected &&
              Boolean(rec?.recommended_route) &&
              option.route !== rec.recommended_route
            const shelfLifeLabel =
              option.route === 'EKSPOR'
                ? 'Sisa umur saat serah'
                : 'Sisa umur saat dijual'
            const riskMeta = formatRiskMeta(option.risk)

            const hasHours =
              option.projected_remaining_hours_at_sale !== null &&
              option.projected_remaining_hours_at_sale !== undefined
            const hasMargin =
              option.estimated_net_margin_per_kg !== null &&
              option.estimated_net_margin_per_kg !== undefined

            // Kondisi sedang dianalisis AI (frame 2430:345): kartu opsi tetap putih lengkap dengan notes rute
            if (isAnalyzing) {
              return (
                <div
                  key={option.route}
                  className="rounded-xl border border-[#D8DCE2] bg-white p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-3">
                    <p className="text-[14.5px] font-semibold text-[#141A21]">
                      {routeLabel}
                    </p>
                    <dl className="space-y-1.5 text-[12.5px]">
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-[#44474B]">{shelfLifeLabel}</dt>
                        <dd className="font-mono font-semibold text-[#141A21]">
                          {hasHours
                            ? formatShelfLifeAtSale(option)
                            : '...'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-[#44474B]">Margin bersih</dt>
                        <dd className="font-mono font-semibold text-[#141A21]">
                          {hasMargin
                            ? `${formatRupiah(option.estimated_net_margin_per_kg)} / kg`
                            : '—'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-[#44474B]">Risiko</dt>
                        <dd
                          className={[
                            'font-medium',
                            option.risk ? riskMeta.className : 'text-[#44474B]',
                          ].join(' ')}
                        >
                          {option.risk ? riskMeta.label : '...'}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {option.feasible === false &&
                  Array.isArray(option.blockers) &&
                  option.blockers.length > 0 ? (
                    <p className="border-t border-[#E6E9EE] pt-2.5 text-[12px] font-medium text-[#AE2D3F] leading-snug">
                      Penghalang: {option.blockers.join('; ')}
                    </p>
                  ) : Array.isArray(option.notes) && option.notes.length > 0 ? (
                    <p className="border-t border-[#EFF1F4] pt-2.5 text-[12px] text-[#44474B] leading-snug">
                      {option.notes.join(' ')}
                    </p>
                  ) : null}
                </div>
              )
            }

            return (
              <button
                key={option.route}
                type="button"
                disabled={!isFeasible || isSubmitting}
                aria-pressed={isSelected}
                onClick={() => {
                  if (isFeasible) {
                    handleSelectRoute(batch.batch_id, option.route)
                  }
                }}
                className={[
                  'text-left rounded-xl p-4 flex flex-col justify-between gap-3 transition-colors',
                  !isFeasible
                    ? 'bg-[#F7F8FA] border border-[#E6E9EE] cursor-not-allowed'
                    : isSelected
                      ? 'bg-white border-[1.5px] border-[#141A21]'
                      : 'bg-white border border-[#D8DCE2] hover:border-[#94A3B8]',
                ].join(' ')}
              >
                <div className="space-y-3">
                  {/* Baris Atas: Radio + Nama Rute | Badge kanan atas */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        aria-hidden="true"
                        className={[
                          'inline-flex items-center justify-center w-4 h-4 rounded-full shrink-0 transition-colors',
                          isSelected
                            ? 'bg-[#141A21]'
                            : 'border border-[#B8C0CC] bg-white',
                        ].join(' ')}
                      >
                        {isSelected ? (
                          <span className="w-1.5 h-1.5 rounded-full bg-white" />
                        ) : null}
                      </span>

                      <span
                        className={[
                          'text-[14.5px] font-semibold truncate',
                          !isFeasible ? 'text-[#44474B]' : 'text-[#141A21]',
                        ].join(' ')}
                      >
                        {routeLabel}
                      </span>
                    </div>

                    {isUserOverride ? (
                      <span className="inline-flex items-center rounded bg-[#E6E9EE] px-2 py-0.5 text-[12px] leading-[14px] font-medium tracking-[0.2px] text-[#141A21] shrink-0">
                        Pilihan Anda
                      </span>
                    ) : isRecommended ? (
                      <span className="inline-flex items-center rounded bg-[#DBF5FF] px-2 py-0.5 text-[12px] leading-[14px] font-medium tracking-[0.2px] text-[#001F27] shrink-0">
                        Disarankan
                      </span>
                    ) : !isFeasible ? (
                      <span className="inline-flex items-center rounded bg-[#FFEDEC] px-2 py-0.5 text-[12px] leading-[14px] font-medium tracking-[0.2px] text-[#680018] shrink-0">
                        Tidak layak
                      </span>
                    ) : null}
                  </div>

                  {/* Baris Metrik */}
                  <dl className="space-y-1.5 text-[12.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[#44474B]">{shelfLifeLabel}</dt>
                      <dd
                        className={[
                          'font-mono font-semibold',
                          !isFeasible ? 'text-[#44474B]' : 'text-[#141A21]',
                        ].join(' ')}
                      >
                        {hasHours
                          ? formatShelfLifeAtSale(option)
                          : '—'}
                      </dd>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[#44474B]">Margin bersih</dt>
                      <dd
                        className={[
                          'font-mono font-semibold',
                          !isFeasible ? 'text-[#44474B]' : 'text-[#141A21]',
                        ].join(' ')}
                      >
                        {hasMargin
                          ? `${formatRupiah(option.estimated_net_margin_per_kg)} / kg`
                          : '—'}
                      </dd>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[#44474B]">Risiko</dt>
                      <dd
                        className={[
                          'font-semibold',
                          !isFeasible ? 'text-[#AE2D3F]' : riskMeta.className,
                        ].join(' ')}
                      >
                        {riskMeta.label}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Garis pembatas tipis & Catatan / Penghalang / Override */}
                {!isFeasible &&
                Array.isArray(option.blockers) &&
                option.blockers.length > 0 ? (
                  <p className="border-t border-[#E6E9EE] pt-2.5 text-[12px] font-medium text-[#AE2D3F] leading-snug">
                    Penghalang: {option.blockers.join('; ')}
                  </p>
                ) : isUserOverride ? (
                  <div className="border-t border-[#EFF1F4] pt-2.5 space-y-1 text-[12.5px] text-[#44474B] leading-snug">
                    <p>Dipilih pengelola, berbeda dari saran AI.</p>
                    {Array.isArray(option.notes) && option.notes.length > 0 ? (
                      <p className="text-[12px]">{option.notes.join(' ')}</p>
                    ) : null}
                  </div>
                ) : Array.isArray(option.notes) && option.notes.length > 0 ? (
                  <p className="border-t border-[#EFF1F4] pt-2.5 text-[12px] text-[#44474B] leading-snug">
                    {option.notes.join(' ')}
                  </p>
                ) : null}
              </button>
            )
          })}
        </div>

        {/* Kotak Ringkasan analisis / State AI sedang menganalisis (frame 2430:345) */}
        {isAnalyzing ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-lg border border-[#D8DCE2] bg-[#EFF1F4] p-4 space-y-1.5"
          >
            <div className="flex items-center gap-2">
              <Loader2
                aria-hidden="true"
                className="w-3.5 h-3.5 text-[#004E5E] animate-spin shrink-0"
              />
              <p className="text-[12px] leading-[16px] font-medium tracking-[0.1px] text-[#141A21]">
                AI sedang menganalisis...
              </p>
            </div>
            <p className="text-[13px] leading-[19px] text-[#44474B]">
              Ringkasan dan rekomendasi batch ini sedang disusun.
            </p>
            <div className="pt-1.5 space-y-1.5" aria-hidden="true">
              <div className="h-2 w-3/4 max-w-[738px] rounded bg-[#D8DCE2] animate-pulse" />
              <div className="h-2 w-1/2 max-w-[474px] rounded bg-[#D8DCE2] animate-pulse" />
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-[#D8DCE2] bg-[#EFF1F4] p-4 space-y-1">
            <p className="text-[12px] font-semibold text-[#141A21]">
              Ringkasan analisis
            </p>
            <p className="text-[12.5px] leading-relaxed text-[#44474B]">
              {rec?.summary || 'Analisis rekomendasi alokasi selesai.'}
            </p>
          </div>
        )}

        {/* Input Alasan Opsional (tampil saat analisis selesai) */}
        {!isAnalyzing ? (
          <div className="space-y-1.5">
            <label
              htmlFor={`reason-${batch.batch_id}`}
              className="block text-[12px] text-[#44474B]"
            >
              Alasan jika memilih rute berbeda dari rekomendasi (opsional)
            </label>
            <input
              id={`reason-${batch.batch_id}`}
              type="text"
              maxLength={300}
              value={reasons[batch.batch_id] || ''}
              placeholder="Mis. ada pembeli hotel hari ini"
              disabled={isSubmitting}
              onChange={(event) =>
                handleReasonChange(batch.batch_id, event.target.value)
              }
              className="w-full h-[40px] rounded-lg border border-[#D8DCE2] bg-white px-3.5 text-[13px] text-[#141A21] placeholder:text-[#44474B]/60 focus:outline-none focus:border-[#004E5E]"
            />
          </div>
        ) : null}
      </article>
    )
  }

  return (
    <div className="space-y-4 md:space-y-5">
      {/* Kartu Ringkasan Atas */}
      <section className="rounded-xl border border-[#D8DCE2] bg-white p-4 md:px-6 md:py-5 flex flex-col md:flex-row md:items-center justify-between gap-3.5 md:gap-4">
        <div className="space-y-1">
          <p className="text-[15px] leading-[22px] font-semibold text-[#141A21]">
            {hasAnalyzingBatch
              ? `${pendingBatches.length} setoran tersimpan, AI sedang menganalisis`
              : `${pendingBatches.length} batch menunggu keputusan alokasi`}
          </p>
          <p className="text-[13px] leading-[19px] text-[#44474B]">
            {hasAnalyzingBatch
              ? 'Angka kelayakan tiap rute sudah dihitung sistem. Rekomendasi AI menyusul; Anda bisa memutuskan setelah analisis selesai.'
              : 'Anda boleh menyetujui semua rekomendasi, atau mengubah rute per batch. Batch yang masih dianalisis aktif setelah analisis selesai.'}
          </p>
        </div>

        <button
          type="button"
          disabled={isSubmitting || approveableBatches.length === 0}
          onClick={handleApproveAllRecommended}
          className="w-full md:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-[#004E5E] hover:bg-[#003A46] text-white border border-[#004E5E] lg:bg-[#EFF1F4] lg:hover:bg-[#E6E9EE] lg:border-[#D8DCE2] lg:text-[#141A21] px-5 py-2.5 text-[13px] md:text-[12px] font-semibold tracking-[0.1px] transition-colors disabled:bg-[#EFF1F4] disabled:border-[#D8DCE2] disabled:text-[#6B7280] disabled:opacity-75 disabled:cursor-not-allowed shrink-0"
        >
          {submittingMode === 'approve_all' ? (
            <>
              <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" />
              <span>Memproses...</span>
            </>
          ) : (
            'Setujui semua rekomendasi'
          )}
        </button>
      </section>

      {/* Daftar Kartu Batch (semua bertumpuk vertikal di mobile & desktop) */}
      <div className="space-y-4">
        {pendingBatches.map((batch) => renderBatchCard(batch))}
      </div>

      {/* Footer Navigasi Langkah 3 (Inline di Mobile & Desktop) */}
      <div className="grid grid-cols-2 gap-3 w-full md:flex md:items-center md:justify-end pt-1">
        <Button
          variant="secondary"
          disabled={isSubmitting}
          onClick={onBack}
          className="w-full md:w-auto rounded-lg px-5 py-2.5 text-[13.5px] font-medium"
        >
          Kembali
        </Button>
        <Button
          variant="primary"
          loading={submittingMode === 'save'}
          loadingText="Menyimpan..."
          disabled={isSubmitting || pendingDecisions.length === 0}
          onClick={handleSaveDecisions}
          className="w-full md:w-auto rounded-lg px-6 py-2.5 text-[13.5px] font-medium"
        >
          Simpan Keputusan
        </Button>
      </div>
    </div>
  )
}
