import { useEffect, useMemo, useRef, useState } from 'react'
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

function getMobileAnalysisBadgeLabel(status) {
  if (status === 'FALLBACK') {
    return 'FALLBACK'
  }
  if (status === 'MENUNGGU') {
    return 'MENGANALISIS'
  }
  return 'SELESAI'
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
  activeBatchIndex = 0,
  onSelectBatchIndex,
}) {
  const navigate = useNavigate()
  const touchStartXRef = useRef(null)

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
  const [tabletExpandedOverrides, setTabletExpandedOverrides] = useState({})

  const isTabletBatchExpanded = (batch, index) => {
    const isAnalyzing =
      (batch.routing_recommendation?.analysis_status || 'MENUNGGU') ===
      'MENUNGGU'
    if (isAnalyzing) {
      return true
    }
    if (
      Object.prototype.hasOwnProperty.call(
        tabletExpandedOverrides,
        batch.batch_id
      )
    ) {
      return tabletExpandedOverrides[batch.batch_id]
    }
    return index === 0
  }

  const toggleTabletBatchExpand = (batchId, currentlyExpanded) => {
    setTabletExpandedOverrides((prev) => ({
      ...prev,
      [batchId]: !currentlyExpanded,
    }))
  }

  const hasAnalyzingBatch = useMemo(
    () =>
      pendingBatches.some(
        (batch) =>
          (batch.routing_recommendation?.analysis_status || 'MENUNGGU') ===
          'MENUNGGU'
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

  const approveableBatches = readyBatches.filter(
    (batch) => Boolean(batch.routing_recommendation?.recommended_route)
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
      const approvedAllocations = eligible.map((batch) => ({
        batch_id: batch.batch_id,
        route_label:
          ROUTE_LABELS[batch.routing_recommendation.recommended_route] ||
          batch.routing_recommendation.recommended_route,
      }))
      navigate('/hub/stok', { state: { approvedAllocations } })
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
      showToast(
        `Keputusan alokasi untuk ${decisions.length} batch berhasil disimpan.`,
        'success'
      )
      const approvedAllocations = decisions.map((decision) => ({
        batch_id: decision.batch_id,
        route_label: ROUTE_LABELS[decision.route] || decision.route,
      }))
      navigate('/hub/stok', { state: { approvedAllocations } })
    } catch (error) {
      handleApiError(error)
    } finally {
      setSubmittingMode(null)
    }
  }

  const handleSaveSingleBatchDecision = async (batch) => {
    if (!batch) {
      return
    }
    const route = getEffectiveRoute(batch)
    if (!route) {
      showToast(
        `Pilih rute alokasi yang layak untuk ${batch.batch_id}.`,
        'error'
      )
      return
    }
    const trimmedReason = String(reasons[batch.batch_id] || '').trim()

    setSubmittingMode('save_single')
    try {
      await submitRoutingDecisions({
        decisions: [
          {
            batch_id: batch.batch_id,
            route,
            reason: trimmedReason || null,
          },
        ],
      })
      await triggerRefresh()
      showToast(
        `Keputusan alokasi untuk ${batch.batch_id} berhasil disimpan.`,
        'success'
      )
      if (pendingBatches.length <= 1) {
        navigate('/hub/stok', {
          state: {
            approvedAllocations: [
              {
                batch_id: batch.batch_id,
                route_label: ROUTE_LABELS[route] || route,
              },
            ],
          },
        })
      }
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

  const safeBatchIndex = Math.min(
    activeBatchIndex,
    Math.max(0, pendingBatches.length - 1)
  )
  const activeMobileBatch = pendingBatches[safeBatchIndex]
  const activeMobileRec = activeMobileBatch?.routing_recommendation
  const activeMobileStatus = activeMobileRec?.analysis_status || 'MENUNGGU'
  const isActiveMobileAnalyzing = activeMobileStatus === 'MENUNGGU'
  const activeMobileMaturityLabel = activeMobileBatch
    ? MATURITY_LABELS[activeMobileBatch.maturity_level] ||
      activeMobileBatch.maturity_level
    : ''
  const activeMobileRoute = activeMobileBatch
    ? getEffectiveRoute(activeMobileBatch)
    : null
  const activeMobileOptions = activeMobileBatch
    ? Array.isArray(activeMobileRec?.options) &&
      activeMobileRec.options.length > 0
      ? activeMobileRec.options
      : (
          activeMobileRec?.allowed_routes ||
          DEFAULT_ROUTES_BY_MATURITY[activeMobileBatch.maturity_level] || [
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
    : []

  const otherBatches = pendingBatches
    .map((batch, index) => ({ batch, index }))
    .filter(({ index }) => index !== safeBatchIndex)

  const handleTouchStart = (event) => {
    if (event.changedTouches && event.changedTouches.length > 0) {
      touchStartXRef.current = event.changedTouches[0].clientX
    }
  }

  const handleTouchEnd = (event) => {
    if (
      touchStartXRef.current === null ||
      !onSelectBatchIndex ||
      pendingBatches.length <= 1
    ) {
      return
    }
    const endX = event.changedTouches?.[0]?.clientX
    if (typeof endX !== 'number') {
      touchStartXRef.current = null
      return
    }
    const deltaX = endX - touchStartXRef.current
    touchStartXRef.current = null

    if (deltaX < -45 && safeBatchIndex < pendingBatches.length - 1) {
      onSelectBatchIndex(safeBatchIndex + 1)
    } else if (deltaX > 45 && safeBatchIndex > 0) {
      onSelectBatchIndex(safeBatchIndex - 1)
    }
  }

  return (
    <>
      {/* Tampilan Mobile (< md) persis wireframe Setoran 3a & 3b */}
      <div
        className="md:hidden space-y-3.5 pb-36"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <p className="text-xs text-[var(--text-secondary)]">
          Batch {safeBatchIndex + 1} dari {pendingBatches.length} ·{' '}
          {isActiveMobileAnalyzing
            ? 'AI sedang menganalisis'
            : 'geser untuk batch lain'}
        </p>

        {activeMobileBatch ? (
          <article className="rounded-2xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-surface)] p-4 space-y-3.5">
            <AiBadge />

            {/* Judul & Pill Status */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
                  {activeMobileBatch.batch_id} ·{' '}
                  {formatWeight(activeMobileBatch.weight_kg)}
                </h2>
                <Badge
                  uppercase
                  variant="outline"
                  className="bg-[var(--badge-bg)] shrink-0"
                >
                  {getMobileAnalysisBadgeLabel(activeMobileStatus)}
                </Badge>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                {activeMobileBatch.farmer_name} · Grade{' '}
                {activeMobileBatch.grade} · {activeMobileMaturityLabel}
              </p>
            </div>

            {isActiveMobileAnalyzing ? (
              /* Kondisi 3b: AI sedang menganalisis */
              <div className="space-y-2.5">
                <p className="text-sm font-bold text-[var(--text-primary)]">
                  AI sedang menganalisis...
                </p>

                {activeMobileOptions.map((option) => (
                  <div
                    key={option.route}
                    className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="inline-block w-4 h-4 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] shrink-0"
                      />
                      <span className="text-sm font-semibold text-[var(--text-secondary)]">
                        {ROUTE_LABELS[option.route] || option.route}
                      </span>
                    </div>
                    <div className="h-2 w-4/5 rounded-[var(--radius-pill)] bg-[var(--progress-track)] animate-pulse" />
                    <div className="h-2 w-1/2 rounded-[var(--radius-pill)] bg-[var(--progress-track)] animate-pulse" />
                  </div>
                ))}
              </div>
            ) : (
              /* Kondisi 3a: SELESAI / FALLBACK */
              <>
                <div className="space-y-2.5">
                  {activeMobileOptions.map((option) => {
                    const routeLabel =
                      ROUTE_LABELS[option.route] || option.route
                    const isRecommended =
                      activeMobileRec?.recommended_route === option.route
                    const isFeasible = option.feasible !== false
                    const isSelected =
                      isFeasible && activeMobileRoute === option.route

                    return (
                      <button
                        key={option.route}
                        type="button"
                        disabled={!isFeasible || isSubmitting}
                        aria-pressed={isSelected}
                        onClick={() => {
                          if (isFeasible) {
                            handleSelectRoute(
                              activeMobileBatch.batch_id,
                              option.route
                            )
                          }
                        }}
                        className={[
                          'w-full text-left rounded-xl border p-3.5 space-y-1.5 transition-colors',
                          !isFeasible
                            ? 'bg-[var(--bg-subtle)] border-[var(--border-default)] cursor-not-allowed'
                            : isSelected
                              ? 'bg-[var(--bg-surface)] border-[var(--text-primary)] ring-1 ring-[var(--text-primary)]'
                              : 'bg-[var(--bg-surface)] border-[var(--border-default)]',
                        ].join(' ')}
                      >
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
                              !isFeasible
                                ? 'text-[var(--text-secondary)]'
                                : 'text-[var(--text-primary)]',
                            ].join(' ')}
                          >
                            {routeLabel}
                          </span>

                          {isRecommended ? (
                            <Badge
                              uppercase
                              variant="outline"
                              className="bg-[var(--badge-bg)] text-[10px]"
                            >
                              REKOMENDASI AI
                            </Badge>
                          ) : null}

                          {!isFeasible ? (
                            <Badge
                              uppercase
                              variant="outline"
                              className="bg-[var(--bg-surface)] text-[10px]"
                            >
                              TIDAK LAYAK
                            </Badge>
                          ) : null}
                        </div>

                        <p className="text-xs text-[var(--text-secondary)]">
                          Sisa umur{' '}
                          {option.projected_remaining_hours_at_sale !== null &&
                          option.projected_remaining_hours_at_sale !== undefined
                            ? formatHours(
                                option.projected_remaining_hours_at_sale
                              )
                            : '—'}{' '}
                          · Risiko {option.risk || '—'}
                        </p>

                        {!isFeasible &&
                        Array.isArray(option.blockers) &&
                        option.blockers.length > 0 ? (
                          <p className="text-xs font-medium text-[var(--border-warning)] leading-snug">
                            {option.blockers.join('; ')}
                          </p>
                        ) : (
                          <p className="text-xs text-[var(--text-secondary)]">
                            Margin bersih{' '}
                            {option.estimated_net_margin_per_kg !== null &&
                            option.estimated_net_margin_per_kg !== undefined
                              ? `${formatRupiah(option.estimated_net_margin_per_kg)} / kg`
                              : '—'}
                          </p>
                        )}
                      </button>
                    )
                  })}
                </div>

                {/* Kotak Ringkasan AI */}
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-1">
                  <p className="text-xs font-bold text-[var(--text-primary)]">
                    Ringkasan AI
                  </p>
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    {activeMobileRec?.summary ||
                      'Analisis rekomendasi alokasi selesai.'}
                  </p>
                </div>

                {/* Input Alasan Opsional */}
                <div className="space-y-1">
                  <label
                    htmlFor={`mobile-reason-${activeMobileBatch.batch_id}`}
                    className="block text-xs text-[var(--text-secondary)]"
                  >
                    Alasan jika memilih rute lain (opsional)
                  </label>
                  <input
                    id={`mobile-reason-${activeMobileBatch.batch_id}`}
                    type="text"
                    maxLength={300}
                    value={reasons[activeMobileBatch.batch_id] || ''}
                    placeholder="Mis. ada pembeli hotel hari ini"
                    disabled={isSubmitting}
                    onChange={(event) =>
                      handleReasonChange(
                        activeMobileBatch.batch_id,
                        event.target.value
                      )
                    }
                    className="w-full h-[42px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]"
                  />
                </div>
              </>
            )}
          </article>
        ) : null}

        {/* Kartu solid "Batch lain" saat batch aktif menganalisis (3b) */}
        {isActiveMobileAnalyzing && otherBatches.length > 0 ? (
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Batch lain
            </h3>
            <div className="space-y-2.5">
              {otherBatches.map(({ batch: other, index: otherIndex }) => {
                const otherRec = other.routing_recommendation
                const otherAnalyzing = otherRec?.analysis_status === 'MENUNGGU'
                const otherRoute = otherRec?.recommended_route
                return (
                  <button
                    key={other.batch_id}
                    type="button"
                    onClick={() => {
                      if (onSelectBatchIndex) {
                        onSelectBatchIndex(otherIndex)
                      }
                    }}
                    className="w-full flex items-center justify-between gap-3 text-left py-1"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                        {other.batch_id}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] truncate">
                        {otherAnalyzing
                          ? 'AI sedang menganalisis...'
                          : `Analisis selesai · saran ${ROUTE_LABELS[otherRoute] || otherRoute || '-'}`}
                      </p>
                    </div>
                    <Badge
                      uppercase
                      variant="outline"
                      className="bg-[var(--badge-bg)] shrink-0"
                    >
                      {otherAnalyzing ? 'PROSES' : 'SIAP'}
                    </Badge>
                  </button>
                )
              })}
            </div>
          </section>
        ) : null}

        {/* Sticky Bottom CTA Langkah 3 Mobile */}
        <div className="fixed bottom-0 inset-x-0 z-30 md:hidden border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 space-y-2">
          {hasAnalyzingBatch ? (
            <>
              <Button
                variant="primary"
                fullWidth
                disabled
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Setujui semua rekomendasi
              </Button>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Tombol aktif setelah semua batch selesai dianalisis.
              </p>
            </>
          ) : (
            <>
              <Button
                variant="primary"
                fullWidth
                loading={submittingMode === 'approve_all'}
                disabled={isSubmitting || approveableBatches.length === 0}
                onClick={handleApproveAllRecommended}
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Setujui semua rekomendasi ({approveableBatches.length})
              </Button>
              <Button
                variant="secondary"
                fullWidth
                loading={submittingMode === 'save_single'}
                disabled={
                  isSubmitting ||
                  !activeMobileBatch ||
                  isActiveMobileAnalyzing ||
                  !activeMobileRoute
                }
                onClick={() => handleSaveSingleBatchDecision(activeMobileBatch)}
                className="rounded-xl py-2.5 text-sm font-semibold"
              >
                Simpan perubahan batch ini
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Tampilan Tablet (md sampai < lg) persis desain Input Setoran 3 tablet */}
      <div className="hidden md:block lg:hidden space-y-4">
        {/* Bar Ringkasan Atas */}
        <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-5 py-4 flex items-center justify-between gap-4">
          <div className="space-y-0.5 min-w-0">
            <p className="text-sm font-bold text-[var(--text-primary)]">
              {pendingBatches.length} batch menunggu keputusan alokasi
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Setujui semua rekomendasi, atau ubah rute per batch.
            </p>
          </div>

          <Button
            variant="primary"
            size="sm"
            loading={submittingMode === 'approve_all'}
            disabled={isSubmitting || approveableBatches.length === 0}
            onClick={handleApproveAllRecommended}
            className="rounded-xl px-4 py-2.5 shrink-0"
          >
            Setujui semua rekomendasi
          </Button>
        </section>

        {/* Daftar Kartu Batch AI Bertumpuk Vertikal */}
        <div className="space-y-4">
          {pendingBatches.map((batch, index) => {
            const rec = batch.routing_recommendation
            const analysisStatus = rec?.analysis_status || 'MENUNGGU'
            const isAnalyzing = analysisStatus === 'MENUNGGU'
            const maturityLabel =
              MATURITY_LABELS[batch.maturity_level] || batch.maturity_level
            const activeRoute = getEffectiveRoute(batch)
            const isExpanded = isTabletBatchExpanded(batch, index)

            if (!isExpanded) {
              const suggestedRouteLabel =
                ROUTE_LABELS[rec?.recommended_route] ||
                rec?.recommended_route ||
                '-'
              return (
                <article
                  key={batch.batch_id}
                  className="rounded-2xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-subtle)]/35 px-5 py-3.5"
                >
                  <button
                    type="button"
                    onClick={() => toggleTabletBatchExpand(batch.batch_id, false)}
                    className="w-full flex items-center justify-between gap-3 text-left"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="inline-flex items-center justify-center rounded-[var(--radius-sm)] bg-[var(--btn-primary-bg)] px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-[var(--btn-primary-text)] leading-none shrink-0">
                          AI
                        </span>
                        <h3 className="text-sm font-bold text-[var(--text-primary)] truncate">
                          {batch.batch_id} · {batch.farmer_name} ·{' '}
                          {formatWeight(batch.weight_kg)} · Grade {batch.grade}{' '}
                          · {maturityLabel}
                        </h3>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Saran AI: {suggestedRouteLabel} (disetujui otomatis
                        dengan &ldquo;Setujui semua&rdquo;)
                      </p>
                    </div>
                    <Badge uppercase className="shrink-0">
                      {getAnalysisBadgeLabel(analysisStatus)}
                    </Badge>
                  </button>
                </article>
              )
            }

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
                className="rounded-2xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-subtle)]/35 p-5 space-y-4"
              >
                <AiBadge />

                {/* Header Batch */}
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-[15px] font-bold text-[var(--text-primary)]">
                    {batch.batch_id} · {batch.farmer_name} ·{' '}
                    {formatWeight(batch.weight_kg)} · Grade {batch.grade} ·{' '}
                    {maturityLabel}
                  </h3>
                  <Badge uppercase className="shrink-0">
                    {getAnalysisBadgeLabel(analysisStatus)}
                  </Badge>
                </div>

                {/* 2 Kartu Opsi Rute Sejajar 2 Kolom */}
                <div className="grid grid-cols-2 gap-3">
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
                          'text-left rounded-xl border p-3.5 space-y-2.5 transition-colors',
                          isAnalyzing
                            ? 'bg-[var(--bg-surface)] border-[var(--border-default)] opacity-75 cursor-not-allowed'
                            : !isFeasible
                              ? 'bg-[var(--bg-subtle)] border-[var(--border-default)] opacity-75 cursor-not-allowed'
                              : isSelected
                                ? 'bg-[var(--bg-surface)] border-[var(--text-primary)] ring-1 ring-[var(--text-primary)]'
                                : 'bg-[var(--bg-surface)] border-[var(--border-default)] hover:border-[var(--border-dashed)]',
                        ].join(' ')}
                      >
                        {/* Judul Opsi + Radio + Badge */}
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2">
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
                          </div>

                          {isRecommended ? (
                            <div>
                              <Badge uppercase className="text-[10px]">
                                REKOMENDASI AI
                              </Badge>
                            </div>
                          ) : null}

                          {!isAnalyzing && !isFeasible ? (
                            <div>
                              <Badge
                                uppercase
                                variant="outline"
                                className="text-[10px]"
                              >
                                TIDAK LAYAK
                              </Badge>
                            </div>
                          ) : null}
                        </div>

                        {/* Baris Metrik */}
                        <dl className="space-y-1 text-xs">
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

                        {/* Catatan atau Penghalang */}
                        {!isAnalyzing &&
                        !isFeasible &&
                        Array.isArray(option.blockers) &&
                        option.blockers.length > 0 ? (
                          <p className="pt-0.5 text-xs font-medium text-[var(--border-warning)] leading-snug">
                            Penghalang: {option.blockers.join('; ')}
                          </p>
                        ) : !isAnalyzing &&
                          Array.isArray(option.notes) &&
                          option.notes.length > 0 ? (
                          <p className="pt-0.5 text-xs text-[var(--text-secondary)] leading-snug">
                            {option.notes.join(' ')}
                          </p>
                        ) : null}
                      </button>
                    )
                  })}
                </div>

                {/* Kotak Ringkasan AI */}
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 space-y-1.5">
                  <p className="text-xs font-bold text-[var(--text-primary)]">
                    Ringkasan AI
                  </p>
                  {isAnalyzing ? (
                    <div className="space-y-2">
                      <p className="text-xs text-[var(--text-secondary)]">
                        AI sedang menganalisis...
                      </p>
                      <div className="h-2 w-1/2 rounded-[var(--radius-sm)] bg-[var(--progress-track)] animate-pulse" />
                      <div className="h-2 w-1/3 rounded-[var(--radius-sm)] bg-[var(--progress-track)] animate-pulse" />
                    </div>
                  ) : (
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      {rec?.summary || 'Analisis rekomendasi alokasi selesai.'}
                    </p>
                  )}
                </div>

                {/* Input Alasan Opsional */}
                {!isAnalyzing ? (
                  <div className="space-y-1.5">
                    <label
                      htmlFor={`tablet-reason-${batch.batch_id}`}
                      className="block text-xs text-[var(--text-secondary)]"
                    >
                      Alasan jika memilih rute berbeda dari rekomendasi
                      (opsional)
                    </label>
                    <input
                      id={`tablet-reason-${batch.batch_id}`}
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

        {/* Baris Aksi Bawah Tablet: Kembali kiri, Simpan Keputusan kanan */}
        <div className="flex items-center justify-between gap-3 pt-1">
          <Button
            variant="secondary"
            disabled={isSubmitting}
            onClick={onBack}
            className="rounded-xl px-5"
          >
            Kembali
          </Button>
          <Button
            variant="primary"
            loading={submittingMode === 'save'}
            disabled={isSubmitting || pendingDecisions.length === 0}
            onClick={handleSaveDecisions}
            className="rounded-xl px-5"
          >
            Simpan Keputusan
          </Button>
        </div>
      </div>

      {/* Tampilan Desktop (>= lg) — identik tanpa perubahan */}
      <div className="hidden lg:block space-y-5">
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
          disabled={isSubmitting || approveableBatches.length === 0}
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
          disabled={isSubmitting || pendingDecisions.length === 0}
          onClick={handleSaveDecisions}
        >
          Simpan Keputusan
        </Button>
      </div>
      </div>
    </>
  )
}
