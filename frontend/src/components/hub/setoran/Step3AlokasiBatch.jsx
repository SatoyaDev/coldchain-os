import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getBatches, submitRoutingDecisions } from '../../../services/api'
import {
  MATURITY_LABELS,
  formatHours,
  formatRupiah,
  formatWeight,
} from '../../../utils/formatters'
import AiBadge from '../../ui/AiBadge'
import Badge from '../../ui/Badge'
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

function getAnalysisBadgeLabel(status) {
  if (status === 'FALLBACK') {
    return 'FALLBACK'
  }
  if (status === 'MENUNGGU') {
    return 'AI SEDANG MENGANALISIS'
  }
  return 'ANALISIS SELESAI'
}

/**
 * Langkah 3 Input Setoran: Rekomendasi Alokasi per Batch (BR-24).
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

  const hasAnalyzingBatch = useMemo(
    () =>
      pendingBatches.some(
        (batch) => batch.routing_recommendation?.analysis_status === 'MENUNGGU'
      ),
    [pendingBatches]
  )

  // Polling berkala ke getBatches() selama masih ada batch yang sedang dianalisis AI
  useEffect(() => {
    if (!hasAnalyzingBatch) {
      return undefined
    }

    let cancelled = false
    const intervalId = window.setInterval(async () => {
      try {
        const latest = await getBatches({
          status: 'MENUNGGU_KEPUTUSAN_ALOKASI',
        })
        if (cancelled || !Array.isArray(latest)) {
          return
        }
        const statusChanged = latest.some((fresh) => {
          const prev = pendingBatches.find((b) => b.batch_id === fresh.batch_id)
          return (
            prev?.routing_recommendation?.analysis_status !==
            fresh?.routing_recommendation?.analysis_status
          )
        })
        if (statusChanged) {
          await triggerRefresh()
        }
      } catch {
        // Abaikan error polling sementara agar tidak mengganggu pengguna
      }
    }, 3000)

    return () => {
      cancelled = true
      window.clearInterval(intervalId)
    }
  }, [hasAnalyzingBatch, pendingBatches, triggerRefresh])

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
    if (selectedRoutes[batch.batch_id]) {
      return selectedRoutes[batch.batch_id]
    }
    if (rec?.recommended_route) {
      return rec.recommended_route
    }
    const firstFeasible = (rec?.options || []).find((opt) => opt.feasible)
    return firstFeasible?.route || null
  }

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

    // Sinkronkan pilihan radio ke rekomendasi AI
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
      showToast(
        `${eligible.length} rekomendasi alokasi berhasil disetujui.`,
        'success'
      )
      navigate('/hub/stok')
    } catch (error) {
      handleApiError(error)
    } finally {
      setSubmittingMode(null)
    }
  }

  const handleSaveDecisions = async () => {
    if (readyBatches.length === 0) {
      showToast(
        'Belum ada batch yang selesai dianalisis untuk disimpan.',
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

    setSubmittingMode('save')
    try {
      await submitRoutingDecisions({ decisions })
      await triggerRefresh()
      showToast(
        `Keputusan alokasi untuk ${decisions.length} batch berhasil disimpan.`,
        'success'
      )
      navigate('/hub/stok')
    } catch (error) {
      handleApiError(error)
    } finally {
      setSubmittingMode(null)
    }
  }

  if (loading && pendingBatches.length === 0) {
    return (
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
        Memuat daftar batch yang menunggu keputusan alokasi...
      </section>
    )
  }

  if (pendingBatches.length === 0) {
    return (
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center space-y-4">
        <div className="space-y-1.5 max-w-md mx-auto">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            Tidak ada batch yang menunggu keputusan alokasi
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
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

  return (
    <div className="space-y-5">
      {/* Bar Ringkasan Atas */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <p className="text-sm font-bold text-[var(--text-primary)]">
            {pendingBatches.length} batch menunggu keputusan alokasi
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            Anda boleh menyetujui semua rekomendasi, atau mengubah rute per
            batch. Batch yang masih dianalisis aktif setelah analisis selesai.
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          loading={submittingMode === 'approve_all'}
          disabled={isSubmitting || readyBatches.length === 0}
          onClick={handleApproveAllRecommended}
        >
          Setujui semua rekomendasi
        </Button>
      </section>

      {/* Daftar Kartu Batch */}
      <div className="space-y-4">
        {pendingBatches.map((batch) => {
          const rec = batch.routing_recommendation
          const analysisStatus = rec?.analysis_status || 'MENUNGGU'
          const isAnalyzing = analysisStatus === 'MENUNGGU'
          const maturityLabel =
            MATURITY_LABELS[batch.maturity_level] || batch.maturity_level
          const activeRoute = getEffectiveRoute(batch)

          const optionsToRender =
            Array.isArray(rec?.options) && rec.options.length > 0
              ? rec.options
              : (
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

          return (
            <article
              key={batch.batch_id}
              className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-dashed)] bg-[var(--bg-subtle)]/35 p-5 space-y-4"
            >
              <AiBadge />

              {/* Header Batch */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  {batch.batch_id} · {batch.farmer_name} ·{' '}
                  {formatWeight(batch.weight_kg)} · Grade {batch.grade} ·{' '}
                  {maturityLabel}
                </h3>
                <Badge uppercase className="shrink-0">
                  {getAnalysisBadgeLabel(analysisStatus)}
                </Badge>
              </div>

              {/* Grid 2 Kolom Opsi Rute */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {optionsToRender.map((option) => {
                  const routeLabel =
                    ROUTE_LABELS[option.route] || option.route
                  const isRecommended =
                    !isAnalyzing && rec?.recommended_route === option.route
                  const isFeasible = !isAnalyzing && option.feasible !== false
                  const isSelected =
                    !isAnalyzing && isFeasible && activeRoute === option.route
                  const shelfLifeLabel =
                    option.route === 'EKSPOR'
                      ? 'Sisa umur saat serah'
                      : 'Sisa umur saat dijual'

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
                        'text-left rounded-[var(--radius-md)] border p-4 space-y-3 transition-colors',
                        isAnalyzing
                          ? 'bg-[var(--bg-surface)] border-[var(--border-default)] opacity-75 cursor-not-allowed'
                          : !isFeasible
                            ? 'bg-[var(--bg-subtle)] border-[var(--border-default)] opacity-75 cursor-not-allowed'
                            : isSelected
                              ? 'bg-[var(--bg-surface)] border-[var(--text-primary)] ring-1 ring-[var(--text-primary)]'
                              : 'bg-[var(--bg-surface)] border-[var(--border-default)] hover:border-[var(--border-dashed)]',
                      ].join(' ')}
                    >
                      {/* Judul Opsi + Indikator Radio + Pill Status */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={[
                            'inline-flex items-center justify-center w-4 h-4 rounded-full border shrink-0',
                            isSelected
                              ? 'border-[var(--text-primary)]'
                              : 'border-[var(--border-dashed)]',
                          ].join(' ')}
                        >
                          {isSelected ? (
                            <span className="w-2 h-2 rounded-full bg-[var(--text-primary)]" />
                          ) : null}
                        </span>

                        <span
                          className={[
                            'text-sm font-bold',
                            !isFeasible && !isAnalyzing
                              ? 'text-[var(--text-secondary)]'
                              : 'text-[var(--text-primary)]',
                          ].join(' ')}
                        >
                          {routeLabel}
                        </span>

                        {isRecommended ? (
                          <Badge uppercase className="text-[10px]">
                            REKOMENDASI AI
                          </Badge>
                        ) : null}

                        {!isAnalyzing && !isFeasible ? (
                          <Badge
                            uppercase
                            variant="outline"
                            className="text-[10px]"
                          >
                            TIDAK LAYAK
                          </Badge>
                        ) : null}
                      </div>

                      {/* Baris Metrik */}
                      <dl className="space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-[var(--text-secondary)]">
                            {shelfLifeLabel}
                          </dt>
                          <dd className="font-semibold text-[var(--text-primary)]">
                            {isAnalyzing
                              ? '...'
                              : option.projected_remaining_hours_at_sale !==
                                    null &&
                                  option.projected_remaining_hours_at_sale !==
                                    undefined
                                ? formatHours(
                                    option.projected_remaining_hours_at_sale
                                  )
                                : '—'}
                          </dd>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-[var(--text-secondary)]">
                            Margin bersih
                          </dt>
                          <dd className="font-semibold text-[var(--text-primary)]">
                            {isAnalyzing
                              ? '...'
                              : option.estimated_net_margin_per_kg !== null &&
                                  option.estimated_net_margin_per_kg !==
                                    undefined
                                ? `${formatRupiah(option.estimated_net_margin_per_kg)} / kg`
                                : '—'}
                          </dd>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-[var(--text-secondary)]">
                            Risiko
                          </dt>
                          <dd className="font-semibold text-[var(--text-primary)]">
                            {isAnalyzing ? '...' : option.risk || '—'}
                          </dd>
                        </div>
                      </dl>

                      {/* Catatan Opsi atau Penghalang */}
                      {!isAnalyzing &&
                      !isFeasible &&
                      Array.isArray(option.blockers) &&
                      option.blockers.length > 0 ? (
                        <p className="pt-1 text-xs font-medium text-[var(--text-secondary)] leading-relaxed">
                          Penghalang: {option.blockers.join('; ')}
                        </p>
                      ) : !isAnalyzing &&
                        Array.isArray(option.notes) &&
                        option.notes.length > 0 ? (
                        <p className="pt-1 text-xs text-[var(--text-secondary)] leading-relaxed">
                          {option.notes.join(' ')}
                        </p>
                      ) : null}
                    </button>
                  )
                })}
              </div>

              {/* Kotak Ringkasan AI */}
              <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 space-y-1.5">
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Ringkasan AI
                </p>
                {isAnalyzing ? (
                  <div className="space-y-2">
                    <p className="text-xs text-[var(--text-secondary)]">
                      AI sedang menganalisis...
                    </p>
                    <div className="h-2 w-2/5 rounded-[var(--radius-sm)] bg-[var(--progress-track)] animate-pulse" />
                    <div className="h-2 w-1/4 rounded-[var(--radius-sm)] bg-[var(--progress-track)] animate-pulse" />
                  </div>
                ) : (
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    {rec?.summary || 'Analisis rekomendasi alokasi selesai.'}
                  </p>
                )}
              </div>

              {/* Input Alasan Opsional (tampil saat analisis selesai) */}
              {!isAnalyzing ? (
                <div className="space-y-1.5">
                  <label
                    htmlFor={`reason-${batch.batch_id}`}
                    className="block text-xs text-[var(--text-secondary)]"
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
                    className="w-full h-[40px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]"
                  />
                </div>
              ) : null}
            </article>
          )
        })}
      </div>

      {/* Footer Navigasi Langkah 3 */}
      <div className="flex items-center justify-end gap-3 pt-1">
        <Button variant="secondary" disabled={isSubmitting} onClick={onBack}>
          Kembali
        </Button>
        <Button
          variant="primary"
          loading={submittingMode === 'save'}
          disabled={isSubmitting || readyBatches.length === 0}
          onClick={handleSaveDecisions}
        >
          Simpan Keputusan
        </Button>
      </div>
    </div>
  )
}
