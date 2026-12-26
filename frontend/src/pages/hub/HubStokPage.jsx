import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAppData } from '../../context/AppDataContext'
import { submitRoutingDecisions } from '../../services/api'
import {
  MATURITY_LABELS,
  canRecordOfflineSale,
  canUpdateBatchPrice,
  formatHours,
  formatRupiah,
  formatWeight,
  formatWitaDateTime,
} from '../../utils/formatters'
import AiBadge from '../../components/ui/AiBadge'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import CapacityWarningBanner from '../../components/hub/CapacityWarningBanner'
import AdvisoryChoiceSheet from '../../components/hub/stok/AdvisoryChoiceSheet'
import BatchDetailModal from '../../components/hub/stok/BatchDetailModal'
import OfflineSaleModal from '../../components/hub/stok/OfflineSaleModal'
import UpdatePriceModal from '../../components/hub/stok/UpdatePriceModal'

const FILTER_OPTIONS = [
  { id: 'ALL', label: 'Semua' },
  { id: 'PREMIUM', label: 'Premium' },
  { id: 'FLASH_SALE', label: 'Flash Sale' },
  { id: 'EKSPOR', label: 'Ekspor' },
  { id: 'MENUNGGU_ALOKASI', label: 'Menunggu alokasi' },
]

// Skala visual maksimum progress bar umur simpan (sesuai basis CUKUP_MATANG 200 jam)
const MAX_SHELF_LIFE_HOURS = 200

function isExportBatch(batch) {
  return (
    batch.storage_route === 'EKSPOR' ||
    batch.status === 'DIALOKASIKAN_EKSPOR' ||
    batch.status === 'DALAM_PENGIRIMAN_KE_ARMADA_EKSPOR' ||
    batch.status === 'DISERAHKAN_KE_ARMADA_EKSPOR'
  )
}

function getStatusPillLabel(batch) {
  if (batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI') {
    return 'MENUNGGU KEPUTUSAN'
  }
  if (batch.status === 'MENUNGGU_LOGISTIK') {
    return 'MENUNGGU LOGISTIK'
  }
  if (batch.status === 'DALAM_PENGIRIMAN_KE_COLD_STORAGE') {
    return 'KE COLD STORAGE'
  }
  if (isExportBatch(batch)) {
    return 'EKSPOR'
  }
  if (batch.status === 'HABIS_TERJUAL') {
    return 'HABIS TERJUAL'
  }
  if (batch.category === 'FLASH_SALE') {
    return 'FLASH SALE'
  }
  if (batch.category === 'PREMIUM') {
    return 'PREMIUM'
  }
  return String(batch.status || '-').replace(/_/g, ' ')
}

function getCompactMaturityPill(maturityLevel, grade) {
  const shortLabel =
    maturityLevel === 'SIAP_EKSPOR'
      ? 'SIAP EKSPOR'
      : (MATURITY_LABELS[maturityLevel] || maturityLevel || '-').toUpperCase()
  return `${shortLabel} · ${grade}`
}

function getLocationPillLabel(batch) {
  if (batch.status === 'DIALOKASIKAN_EKSPOR') {
    return 'DIALOKASIKAN EKSPOR'
  }
  if (batch.status === 'DALAM_PENGIRIMAN_KE_ARMADA_EKSPOR') {
    return 'KE ARMADA EKSPOR'
  }
  if (batch.status === 'DISERAHKAN_KE_ARMADA_EKSPOR') {
    return 'ARMADA EKSPOR'
  }
  if (batch.current_location === 'COLD_STORAGE') {
    return 'COLD STORAGE'
  }
  if (batch.current_location === 'DALAM_PERJALANAN') {
    return 'DALAM PERJALANAN'
  }
  if (batch.current_location === 'ARMADA_EKSPOR') {
    return 'ARMADA EKSPOR'
  }
  if (batch.current_location === 'PEMBELI') {
    return 'PEMBELI'
  }
  if (
    batch.status === 'MENUNGGU_LOGISTIK' ||
    batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI'
  ) {
    return 'DI HUB'
  }
  return 'HUB'
}

/**
 * Format ringkas sellable_until menggunakan formatWitaDateTime (mis. "25 Des 06.00")
 * agar muat rapi di pill kartu 3 kolom persis wireframe.
 */
function formatSellableUntilCompact(isoString) {
  if (!isoString) {
    return '—'
  }
  const full = formatWitaDateTime(isoString)
  if (full === '-') {
    return '—'
  }
  return full
    .replace(/\s+\d{4},/, '')
    .replace(/\s+WITA$/, '')
    .replace(':', '.')
}

function getSellabilityPillLabel(batch) {
  if (isExportBatch(batch)) {
    return 'Tidak masuk katalog'
  }
  if (batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI') {
    return 'Layak jual (sementara)'
  }
  if (!batch.is_sellable) {
    return 'Tidak layak jual'
  }
  return `Layak jual s.d. ${formatSellableUntilCompact(batch.sellable_until)}`
}

function getShortBatchId(batchId) {
  return String(batchId || '').replace(/^BATCH-/, '')
}

function getMobileStatusPillLabel(batch) {
  if (batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI') {
    return 'MENUNGGU'
  }
  return getStatusPillLabel(batch)
}

function getMobileMaturityLabel(maturityLevel) {
  if (maturityLevel === 'SIAP_EKSPOR') {
    return 'Siap Ekspor'
  }
  return MATURITY_LABELS[maturityLevel] || maturityLevel || '-'
}

function getMobileLocationText(batch) {
  if (batch.status === 'DIALOKASIKAN_EKSPOR') {
    return 'Dialokasikan ekspor'
  }
  if (batch.status === 'DALAM_PENGIRIMAN_KE_ARMADA_EKSPOR') {
    return 'Ke armada ekspor'
  }
  if (batch.status === 'DISERAHKAN_KE_ARMADA_EKSPOR') {
    return 'Armada ekspor'
  }
  if (batch.current_location === 'COLD_STORAGE') {
    return 'Cold Storage'
  }
  if (batch.current_location === 'DALAM_PERJALANAN') {
    return 'Dalam perjalanan'
  }
  if (batch.current_location === 'ARMADA_EKSPOR') {
    return 'Armada ekspor'
  }
  if (batch.current_location === 'PEMBELI') {
    return 'Pembeli'
  }
  return 'Hub'
}

function getMobileBottomStatusText(batch) {
  if (isExportBatch(batch)) {
    return 'Tidak masuk katalog'
  }
  if (batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI') {
    return 'Menunggu keputusan alokasi'
  }
  if (!batch.is_sellable) {
    return 'Tidak layak jual'
  }
  return `Layak jual s.d. ${formatSellableUntilCompact(batch.sellable_until)}`
}

/**
 * Halaman Pengelola Hub – Stok & Umur Simpan (`/hub/stok`).
 */
export default function HubStokPage() {
  const {
    environment,
    batches,
    loading,
    triggerRefresh,
    showToast,
    handleApiError,
  } = useAppData()

  const location = useLocation()
  const navigate = useNavigate()

  const [activeFilter, setActiveFilter] = useState('ALL')
  const [dismissedAdvisories, setDismissedAdvisories] = useState({})
  const [busyAdvisoryBatchId, setBusyAdvisoryBatchId] = useState(null)
  const [showAllMobileBatches, setShowAllMobileBatches] = useState(false)

  const [advisorySheetBatchId, setAdvisorySheetBatchId] = useState(null)
  const [priceModalBatchId, setPriceModalBatchId] = useState(null)
  const [offlineModalBatchId, setOfflineModalBatchId] = useState(null)
  const [detailBatchId, setDetailBatchId] = useState(null)

  const approvedAllocations = useMemo(() => {
    const list = location.state?.approvedAllocations
    return Array.isArray(list) && list.length > 0 ? list : []
  }, [location.state])

  const handleCloseApprovedDialog = () => {
    navigate(location.pathname, { replace: true, state: {} })
  }

  useEffect(() => {
    if (approvedAllocations.length === 0) {
      return undefined
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        navigate(location.pathname, { replace: true, state: {} })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [approvedAllocations.length, location.pathname, navigate])

  const advisoryBatches = useMemo(
    () =>
      (batches || []).filter(
        (batch) =>
          batch.hub_advisory === 'SEGERA_PINDAH_COLD_STORAGE' &&
          !dismissedAdvisories[batch.batch_id]
      ),
    [batches, dismissedAdvisories]
  )

  const filteredBatches = useMemo(() => {
    const list = batches || []
    if (activeFilter === 'ALL') {
      return list
    }
    if (activeFilter === 'PREMIUM') {
      return list.filter(
        (batch) =>
          batch.category === 'PREMIUM' &&
          batch.status !== 'MENUNGGU_KEPUTUSAN_ALOKASI' &&
          !isExportBatch(batch)
      )
    }
    if (activeFilter === 'FLASH_SALE') {
      return list.filter(
        (batch) =>
          batch.category === 'FLASH_SALE' &&
          batch.status !== 'MENUNGGU_KEPUTUSAN_ALOKASI' &&
          !isExportBatch(batch)
      )
    }
    if (activeFilter === 'EKSPOR') {
      return list.filter(isExportBatch)
    }
    if (activeFilter === 'MENUNGGU_ALOKASI') {
      return list.filter(
        (batch) => batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI'
      )
    }
    return list
  }, [batches, activeFilter])

  const advisorySheetBatch = useMemo(
    () =>
      (batches || []).find((b) => b.batch_id === advisorySheetBatchId) || null,
    [batches, advisorySheetBatchId]
  )
  const priceModalBatch = useMemo(
    () => (batches || []).find((b) => b.batch_id === priceModalBatchId) || null,
    [batches, priceModalBatchId]
  )
  const offlineModalBatch = useMemo(
    () =>
      (batches || []).find((b) => b.batch_id === offlineModalBatchId) || null,
    [batches, offlineModalBatchId]
  )
  const detailBatch = useMemo(
    () => (batches || []).find((b) => b.batch_id === detailBatchId) || null,
    [batches, detailBatchId]
  )

  const mobileVisibleBatches = useMemo(() => {
    if (
      activeFilter === 'ALL' &&
      !showAllMobileBatches &&
      filteredBatches.length > 4
    ) {
      return filteredBatches.slice(0, 4)
    }
    return filteredBatches
  }, [activeFilter, showAllMobileBatches, filteredBatches])

  const hasMoreMobileBatches =
    activeFilter === 'ALL' &&
    !showAllMobileBatches &&
    filteredBatches.length > 4

  const handleMoveAdvisoryToColdStorage = async (batch) => {
    setBusyAdvisoryBatchId(batch.batch_id)
    try {
      await submitRoutingDecisions([
        {
          batch_id: batch.batch_id,
          route: 'COLD_STORAGE',
          reason: 'Mengikuti advisory batas simpan hub',
        },
      ])
      await triggerRefresh()
      showToast(
        `${batch.batch_id} dijadwalkan pindah ke Cold Storage.`,
        'success'
      )
      return true
    } catch (error) {
      handleApiError(error)
      return false
    } finally {
      setBusyAdvisoryBatchId(null)
    }
  }

  const handleDismissAdvisory = (batch) => {
    setDismissedAdvisories((prev) => ({
      ...prev,
      [batch.batch_id]: true,
    }))
    showToast(
      `Advisory ${batch.batch_id} ditunda. Batch tetap dibiarkan di hub menunggu pembeli.`,
      'info'
    )
  }

  return (
    <div>
      {/* Tampilan Mobile (< md) persis wireframe Stokmobile.png */}
      <div className="md:hidden space-y-4">
        {/* Header Ringkas Mobile */}
        <header className="space-y-0.5">
          <h1 className="text-[22px] font-bold tracking-tight text-[var(--text-primary)] leading-tight">
            Stok &amp; Umur Simpan
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Hub Stroberi Bedugul
          </p>
        </header>

        {/* Baris Pill Filter Mobile */}
        <div
          role="tablist"
          aria-label="Filter kategori stok"
          className="flex items-center gap-2 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
        >
          {FILTER_OPTIONS.map((option) => {
            const isActive = activeFilter === option.id
            return (
              <button
                key={`mobile-filter-${option.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setActiveFilter(option.id)
                  setShowAllMobileBatches(false)
                }}
                className={[
                  'shrink-0 whitespace-nowrap rounded-[var(--radius-pill)] px-4 py-1.5 text-sm font-medium border transition-colors',
                  isActive
                    ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border-[var(--btn-primary-bg)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-default)]',
                ].join(' ')}
              >
                {option.label}
              </button>
            )
          })}
        </div>

        {/* Banner Peringatan Kapasitas Cold Storage (§5.8) */}
        <CapacityWarningBanner message={environment?.capacity_warning} />

        {/* Banner Advisory Batas Simpan Mobile (BR-22) */}
        {advisoryBatches.length > 0 ? (
          <section
            aria-label="Advisory batas simpan di hub"
            className="space-y-3"
          >
            {advisoryBatches.map((batch) => (
              <article
                key={`mobile-advisory-${batch.batch_id}`}
                className="rounded-2xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-surface)] p-4 space-y-3"
              >
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center rounded-[var(--radius-sm)] bg-[var(--btn-primary-bg)] px-2 py-0.5 text-[11px] font-bold tracking-wider text-[var(--btn-primary-text)] leading-none shrink-0">
                    AI
                  </span>
                  <h2 className="text-[15px] font-bold text-[var(--text-primary)] leading-snug">
                    Advisory batas simpan: {getShortBatchId(batch.batch_id)}
                  </h2>
                </div>

                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {formatWeight(batch.available_kg)} sudah 4 jam di hub. AI
                  menyarankan pindah ke Cold Storage.
                </p>

                <Button
                  variant="primary"
                  fullWidth
                  disabled={Boolean(busyAdvisoryBatchId)}
                  onClick={() => setAdvisorySheetBatchId(batch.batch_id)}
                  className="rounded-xl py-2.5 text-sm font-semibold"
                >
                  Lihat 3 Pilihan
                </Button>
              </article>
            ))}
          </section>
        ) : null}

        {/* Daftar Kartu Batch 1 Kolom Mobile */}
        {loading && (!batches || batches.length === 0) ? (
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-sm text-[var(--text-secondary)]">
            Memuat daftar stok dan umur simpan batch...
          </section>
        ) : filteredBatches.length === 0 ? (
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-center space-y-1.5">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Belum ada batch pada filter ini
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Pilih filter lain atau catat setoran panen baru melalui menu Input
              Setoran.
            </p>
          </section>
        ) : (
          <section
            aria-label="Daftar batch stroberi"
            className="space-y-3"
          >
            {mobileVisibleBatches.map((batch) => {
              const isExport = isExportBatch(batch)
              const isPendingAlloc =
                batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI'
              const showPricingSection = !isExport && !isPendingAlloc

              const displayKg =
                isExport ||
                isPendingAlloc ||
                batch.status === 'MENUNGGU_LOGISTIK'
                  ? batch.weight_kg
                  : Number(batch.available_kg || 0) > 0
                    ? batch.available_kg
                    : batch.status === 'HABIS_TERJUAL'
                      ? 0
                      : batch.weight_kg

              const hours =
                isExport ||
                batch.remaining_shelf_life_hours === null ||
                batch.remaining_shelf_life_hours === undefined
                  ? null
                  : Number(batch.remaining_shelf_life_hours)

              const progressPercent =
                hours === null
                  ? 0
                  : Math.max(
                      0,
                      Math.min(100, (hours / MAX_SHELF_LIFE_HOURS) * 100)
                    )

              const netMargin = Number(batch.hub_net_margin_per_kg || 0)
              const isNegativeMargin = netMargin < 0

              return (
                <button
                  key={`mobile-batch-${batch.batch_id}`}
                  type="button"
                  onClick={() => {
                    if (isPendingAlloc) {
                      navigate('/hub/input-setoran?step=3')
                    } else {
                      setDetailBatchId(batch.batch_id)
                    }
                  }}
                  className="w-full text-left rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-2 transition-colors active:bg-[var(--bg-subtle)]"
                >
                  {/* Baris Atas: ID Batch + Pill Status + Pill Margin Negatif */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[15px] font-bold text-[var(--text-primary)] whitespace-nowrap">
                      {batch.batch_id}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        uppercase
                        variant="outline"
                        className="bg-[var(--badge-bg)] text-[10px] font-bold text-[var(--text-primary)] px-2.5 py-0.5"
                      >
                        {getMobileStatusPillLabel(batch)}
                      </Badge>
                      {showPricingSection && isNegativeMargin ? (
                        <Badge
                          uppercase
                          variant="outline"
                          className="bg-[var(--bg-warning-subtle)] border-[var(--border-warning)] text-[10px] font-bold text-[var(--text-primary)] px-2.5 py-0.5"
                        >
                          MARGIN HUB NEGATIF
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  {/* Subteks */}
                  <p className="text-xs text-[var(--text-secondary)]">
                    {getMobileMaturityLabel(batch.maturity_level)} ·{' '}
                    {batch.grade} · {formatWeight(displayKg)} ·{' '}
                    {getMobileLocationText(batch)}
                  </p>

                  {/* Baris Progress Bar + Jam */}
                  <div className="flex items-center gap-3 pt-0.5">
                    <div
                      role="progressbar"
                      aria-label={`Sisa umur simpan ${batch.batch_id}`}
                      aria-valuenow={hours === null ? 0 : Math.round(hours)}
                      aria-valuemin={0}
                      aria-valuemax={MAX_SHELF_LIFE_HOURS}
                      className="h-1.5 flex-1 max-w-[120px] rounded-[var(--radius-pill)] bg-[var(--progress-track)] overflow-hidden"
                    >
                      <div
                        className="h-full rounded-[var(--radius-pill)] bg-[var(--progress-fill)] transition-all"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                    <span className="text-xs font-bold text-[var(--text-primary)] whitespace-nowrap">
                      {hours === null ? '—' : formatHours(hours)}
                    </span>
                  </div>

                  {/* Baris Status Bawah */}
                  <p className="text-xs text-[var(--text-secondary)]">
                    {getMobileBottomStatusText(batch)}
                  </p>
                </button>
              )
            })}

            {hasMoreMobileBatches ? (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowAllMobileBatches(true)}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <span>Lihat semua {filteredBatches.length} batch</span>
                  <span aria-hidden="true">›</span>
                </button>
              </div>
            ) : null}
          </section>
        )}
      </div>

      {/* Tampilan Tablet (md sampai < lg) persis desain Stok tablet.jpg */}
      <div
        className={
          detailBatch ? 'hidden' : 'hidden md:block lg:hidden space-y-5'
        }
      >
        {/* Header 1 Baris Tablet */}
        <header className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Pengelola Hub
            </p>
            <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Stok &amp; Umur Simpan
            </h1>
          </div>

          <Button
            variant="primary"
            size="sm"
            to="/hub/input-setoran"
            className="rounded-xl px-4 py-2.5 text-xs font-semibold shrink-0"
          >
            + Input Setoran
          </Button>
        </header>

        {/* Baris Filter Pill Horizontal Tablet */}
        <div
          role="tablist"
          aria-label="Filter kategori stok"
          className="flex flex-wrap items-center gap-2"
        >
          {FILTER_OPTIONS.map((option) => {
            const isActive = activeFilter === option.id
            return (
              <button
                key={`tablet-filter-${option.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveFilter(option.id)}
                className={[
                  'rounded-[var(--radius-pill)] px-4 py-1.5 text-xs font-medium border transition-colors',
                  isActive
                    ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border-[var(--btn-primary-bg)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-default)] hover:bg-[var(--bg-subtle)]',
                ].join(' ')}
              >
                {option.label}
              </button>
            )
          })}
        </div>

        {/* Banner Peringatan Kapasitas Cold Storage (§5.8) */}
        <CapacityWarningBanner message={environment?.capacity_warning} />

        {/* Banner Advisory AI Tablet (BR-22) */}
        {advisoryBatches.length > 0 ? (
          <section
            aria-label="Advisory batas simpan di hub"
            className="space-y-3"
          >
            {advisoryBatches.map((batch) => {
              const isBusy = busyAdvisoryBatchId === batch.batch_id
              return (
                <article
                  key={`tablet-advisory-${batch.batch_id}`}
                  className="rounded-2xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-surface)] p-5 space-y-3.5"
                >
                  <AiBadge />

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-base font-bold text-[var(--text-primary)]">
                      Advisory: {batch.batch_id} melewati batas simpan di hub
                    </h2>
                    <Badge uppercase className="shrink-0">
                      BATAS SIMPAN 4 JAM
                    </Badge>
                  </div>

                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    {batch.hub_advisory_message ||
                      `Stok ${MATURITY_LABELS[batch.maturity_level] || batch.maturity_level} ${formatWeight(batch.available_kg)} sudah 4 jam di hub. AI menyarankan memindahkannya ke Cold Storage agar tetap layak jual. Anda yang memutuskan; sistem tidak memindahkan otomatis.`}
                  </p>

                  <div className="grid grid-cols-3 gap-2.5 pt-0.5">
                    <Button
                      variant="primary"
                      size="sm"
                      fullWidth
                      loading={isBusy}
                      disabled={Boolean(busyAdvisoryBatchId)}
                      onClick={() => handleMoveAdvisoryToColdStorage(batch)}
                      className="rounded-xl py-2.5 text-xs font-semibold"
                    >
                      Pindahkan ke Cold Storage
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      fullWidth
                      disabled={Boolean(busyAdvisoryBatchId)}
                      onClick={() => handleDismissAdvisory(batch)}
                      className="rounded-xl py-2.5 text-xs font-semibold"
                    >
                      Biarkan (tunggu pembeli)
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      fullWidth
                      disabled={
                        Boolean(busyAdvisoryBatchId) ||
                        !canRecordOfflineSale(batch)
                      }
                      onClick={() => setOfflineModalBatchId(batch.batch_id)}
                      className="rounded-xl py-2.5 text-xs font-semibold"
                    >
                      Catat Penjualan Offline
                    </Button>
                  </div>
                </article>
              )
            })}
          </section>
        ) : null}

        {/* Daftar Kartu Batch Grid 2 Kolom Tablet */}
        {loading && (!batches || batches.length === 0) ? (
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
            Memuat daftar stok dan umur simpan batch...
          </section>
        ) : filteredBatches.length === 0 ? (
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center space-y-2">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Belum ada batch pada filter ini
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Pilih filter lain atau catat setoran panen baru melalui menu Input
              Setoran.
            </p>
          </section>
        ) : (
          <section
            aria-label="Daftar batch stroberi"
            className="grid grid-cols-2 gap-4"
          >
            {filteredBatches.map((batch) => {
              const isExport = isExportBatch(batch)
              const isPendingAlloc =
                batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI'
              const isCatalogAvailable = batch.status === 'TERSEDIA_DI_KATALOG'
              const canEditPrice =
                isCatalogAvailable && canUpdateBatchPrice(batch)
              const showPricingSection = !isExport && !isPendingAlloc

              const displayKg =
                isExport ||
                isPendingAlloc ||
                batch.status === 'MENUNGGU_LOGISTIK'
                  ? batch.weight_kg
                  : Number(batch.available_kg || 0) > 0
                    ? batch.available_kg
                    : batch.status === 'HABIS_TERJUAL'
                      ? 0
                      : batch.weight_kg

              const hours =
                isExport ||
                batch.remaining_shelf_life_hours === null ||
                batch.remaining_shelf_life_hours === undefined
                  ? null
                  : Number(batch.remaining_shelf_life_hours)

              const progressPercent =
                hours === null
                  ? 0
                  : Math.max(
                      0,
                      Math.min(100, (hours / MAX_SHELF_LIFE_HOURS) * 100)
                    )

              const netMargin = Number(batch.hub_net_margin_per_kg || 0)
              const isNegativeMargin = netMargin < 0

              return (
                <article
                  key={`tablet-batch-${batch.batch_id}`}
                  className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    {/* Header: ID Batch + Pill Status */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-[15px] font-bold text-[var(--text-primary)] whitespace-nowrap">
                          {batch.batch_id}
                        </h2>
                        <Badge
                          uppercase
                          className="text-[10px] px-2.5 py-0.5 shrink-0"
                        >
                          {getStatusPillLabel(batch)}
                        </Badge>
                      </div>

                      {/* Metadata: Petani · Kematangan · Grade · Berat · Lokasi */}
                      <p className="text-xs text-[var(--text-secondary)]">
                        {batch.farmer_name} ·{' '}
                        {getMobileMaturityLabel(batch.maturity_level)} ·{' '}
                        {batch.grade} · {formatWeight(displayKg)}
                        {isExport ? '' : ` · ${getMobileLocationText(batch)}`}
                      </p>
                    </div>

                    {/* Sisa Umur Simpan + Progress Bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-[var(--text-secondary)]">
                          Sisa umur simpan
                        </span>
                        <span className="font-bold text-[var(--text-primary)] tabular-nums">
                          {hours === null ? '—' : formatHours(hours)}
                        </span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={`Sisa umur simpan ${batch.batch_id}`}
                        aria-valuenow={hours === null ? 0 : Math.round(hours)}
                        aria-valuemin={0}
                        aria-valuemax={MAX_SHELF_LIFE_HOURS}
                        className="h-1.5 w-full rounded-[var(--radius-pill)] bg-[var(--progress-track)] overflow-hidden"
                      >
                        <div
                          className="h-full rounded-[var(--radius-pill)] bg-[var(--progress-fill)] transition-all"
                          style={{ width: `${progressPercent}%` }}
                        />
                      </div>
                    </div>

                    {/* Pill Kelayakan Jual */}
                    <div>
                      <Badge className="text-[11px] font-medium">
                        {getSellabilityPillLabel(batch)}
                      </Badge>
                    </div>

                    {/* Harga & Margin (untuk non-EKSPOR & non-MENUNGGU_KEPUTUSAN) */}
                    {showPricingSection ? (
                      <div className="space-y-2.5 pt-0.5">
                        <div className="flex items-end justify-between gap-2">
                          <div>
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              Harga jual
                            </p>
                            <p className="text-lg font-bold text-[var(--text-primary)] leading-tight tabular-nums">
                              {formatRupiah(batch.recommended_price_per_kg)} /
                              kg
                            </p>
                          </div>
                          <div className="text-right space-y-1">
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              Harga dasar petani{' '}
                              {formatRupiah(batch.floor_price_per_kg)}
                            </p>
                            <Badge uppercase className="text-[10px] px-2 py-0.5">
                              TERLINDUNGI
                            </Badge>
                          </div>
                        </div>

                        {isNegativeMargin ? (
                          <div className="rounded-xl border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-3 py-2 flex flex-wrap items-center gap-2 text-xs text-[var(--text-primary)]">
                            <Badge
                              uppercase
                              variant="outline"
                              className="bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-primary)]"
                            >
                              MARGIN HUB NEGATIF
                            </Badge>
                            <span className="font-medium tabular-nums">
                              Margin hub: {formatRupiah(netMargin)} / kg
                            </span>
                          </div>
                        ) : (
                          <div className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] tabular-nums">
                            Margin hub: {formatRupiah(netMargin)} / kg
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>

                  {/* Tombol Aksi Bawah Kartu */}
                  <div className="pt-0.5">
                    {isPendingAlloc ? (
                      <Button
                        variant="primary"
                        size="sm"
                        fullWidth
                        to="/hub/input-setoran?step=3"
                        className="rounded-xl py-2.5 text-xs font-semibold"
                      >
                        Tinjau Alokasi
                      </Button>
                    ) : canEditPrice ? (
                      <div className="grid grid-cols-2 gap-2.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          fullWidth
                          onClick={() => setPriceModalBatchId(batch.batch_id)}
                          className="rounded-xl py-2.5 text-xs font-semibold"
                        >
                          Ubah Harga
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          fullWidth
                          onClick={() => setDetailBatchId(batch.batch_id)}
                          className="rounded-xl py-2.5 text-xs font-semibold"
                        >
                          Detail
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        fullWidth
                        onClick={() => setDetailBatchId(batch.batch_id)}
                        className="rounded-xl py-2.5 text-xs font-semibold"
                      >
                        Detail
                      </Button>
                    )}
                  </div>
                </article>
              )
            })}
          </section>
        )}

        {/* Catatan Kaki Muted Tablet */}
        <footer className="pt-1">
          <p className="text-xs text-[var(--text-secondary)]">
            Batch yang belum diputuskan alokasinya tidak tampil di katalog dan
            belum masuk rencana pengiriman. Harga dasar hanya terlihat oleh
            pengelola.
          </p>
        </footer>
      </div>

      {/* Tampilan Desktop (>= lg) — identik tanpa perubahan */}
      <div className="hidden lg:block space-y-6">
        {/* Header Halaman + 5 Filter Pill */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            Pengelola Hub
          </p>
          <h1 className="mt-0.5 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Stok &amp; Umur Simpan
          </h1>
        </div>

        <div
          role="tablist"
          aria-label="Filter kategori stok"
          className="flex flex-wrap items-center gap-2"
        >
          {FILTER_OPTIONS.map((option) => {
            const isActive = activeFilter === option.id
            return (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveFilter(option.id)}
                className={[
                  'rounded-[var(--radius-pill)] px-4 py-1.5 text-xs sm:text-sm font-medium border transition-colors',
                  isActive
                    ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border-[var(--btn-primary-bg)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-default)] hover:bg-[var(--bg-subtle)]',
                ].join(' ')}
              >
                {option.label}
              </button>
            )
          })}
        </div>
      </header>

      {/* Banner Peringatan Kapasitas Cold Storage (§5.8) */}
      <CapacityWarningBanner message={environment?.capacity_warning} />

      {/* Banner Advisory Batas Simpan di Hub (BR-22) */}
      {advisoryBatches.length > 0 ? (
        <section aria-label="Advisory batas simpan di hub" className="space-y-3">
          {advisoryBatches.map((batch) => {
            const isBusy = busyAdvisoryBatchId === batch.batch_id
            return (
              <article
                key={`advisory-${batch.batch_id}`}
                className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-dashed)] bg-[var(--bg-surface)] p-5 space-y-3.5"
              >
                <AiBadge />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    Advisory: {batch.batch_id} melewati batas simpan di hub
                  </h2>
                  <Badge uppercase className="shrink-0">
                    BATAS SIMPAN 4 JAM
                  </Badge>
                </div>

                <p className="text-xs sm:text-sm leading-relaxed text-[var(--text-secondary)]">
                  {batch.hub_advisory_message ||
                    `Stok ${MATURITY_LABELS[batch.maturity_level] || batch.maturity_level} ${formatWeight(batch.available_kg)} sudah 4 jam di hub. AI menyarankan memindahkannya ke Cold Storage agar tetap layak jual. Anda yang memutuskan; sistem tidak memindahkan otomatis.`}
                </p>

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                  <Button
                    variant="primary"
                    size="sm"
                    loading={isBusy}
                    disabled={Boolean(busyAdvisoryBatchId)}
                    onClick={() => handleMoveAdvisoryToColdStorage(batch)}
                  >
                    Pindahkan ke Cold Storage
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={Boolean(busyAdvisoryBatchId)}
                    onClick={() => handleDismissAdvisory(batch)}
                  >
                    Biarkan (tunggu pembeli)
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={
                      Boolean(busyAdvisoryBatchId) ||
                      !canRecordOfflineSale(batch)
                    }
                    onClick={() => setOfflineModalBatchId(batch.batch_id)}
                  >
                    Catat Penjualan Offline
                  </Button>
                </div>
              </article>
            )
          })}
        </section>
      ) : null}

      {/* Grid 3 Kolom Kartu Batch */}
      {loading && (!batches || batches.length === 0) ? (
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
          Memuat daftar stok dan umur simpan batch...
        </section>
      ) : filteredBatches.length === 0 ? (
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center space-y-2">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Belum ada batch pada filter ini
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Pilih filter lain atau catat setoran panen baru melalui menu Input
            Setoran.
          </p>
        </section>
      ) : (
        <section
          aria-label="Daftar batch stroberi"
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          {filteredBatches.map((batch) => {
            const isExport = isExportBatch(batch)
            const isPendingAlloc = batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI'
            const isCatalogAvailable = batch.status === 'TERSEDIA_DI_KATALOG'
            const canEditPrice =
              isCatalogAvailable && canUpdateBatchPrice(batch)
            const showPricingSection = !isExport && !isPendingAlloc

            const displayKg =
              isExport ||
              isPendingAlloc ||
              batch.status === 'MENUNGGU_LOGISTIK'
                ? batch.weight_kg
                : Number(batch.available_kg || 0) > 0
                  ? batch.available_kg
                  : batch.status === 'HABIS_TERJUAL'
                    ? 0
                    : batch.weight_kg

            const hours =
              isExport ||
              batch.remaining_shelf_life_hours === null ||
              batch.remaining_shelf_life_hours === undefined
                ? null
                : Number(batch.remaining_shelf_life_hours)

            const progressPercent =
              hours === null
                ? 0
                : Math.max(
                    0,
                    Math.min(100, (hours / MAX_SHELF_LIFE_HOURS) * 100)
                  )

            const netMargin = Number(batch.hub_net_margin_per_kg || 0)
            const isNegativeMargin = netMargin < 0

            return (
              <article
                key={batch.batch_id}
                className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3.5">
                  {/* Baris Atas: ID Batch + 2 Pill */}
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <h2 className="text-[15px] font-bold text-[var(--text-primary)] whitespace-nowrap">
                        {batch.batch_id}
                      </h2>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge uppercase className="text-[10px] px-2 py-0.5">
                          {getStatusPillLabel(batch)}
                        </Badge>
                        <Badge uppercase className="text-[10px] px-2 py-0.5">
                          {getCompactMaturityPill(
                            batch.maturity_level,
                            batch.grade
                          )}
                        </Badge>
                      </div>
                    </div>

                    {/* Subjudul: Petani · Berat */}
                    <p className="text-xs text-[var(--text-secondary)]">
                      {batch.farmer_name} · {formatWeight(displayKg)}
                    </p>
                  </div>

                  {/* Baris Umur Simpan + Progress Bar Monokrom */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[var(--text-secondary)]">
                        Sisa umur simpan
                      </span>
                      <span className="font-bold text-[var(--text-primary)]">
                        {hours === null ? '—' : formatHours(hours)}
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`Sisa umur simpan ${batch.batch_id}`}
                      aria-valuenow={hours === null ? 0 : Math.round(hours)}
                      aria-valuemin={0}
                      aria-valuemax={MAX_SHELF_LIFE_HOURS}
                      className="h-1.5 w-full rounded-[var(--radius-pill)] bg-[var(--progress-track)] overflow-hidden"
                    >
                      <div
                        className="h-full rounded-[var(--radius-pill)] bg-[var(--progress-fill)] transition-all"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                  </div>

                  {/* Dua Pill Info di Bawah Bar */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge className="text-[11px] font-medium">
                      {getSellabilityPillLabel(batch)}
                    </Badge>
                    <Badge uppercase className="text-[10px]">
                      {getLocationPillLabel(batch)}
                    </Badge>
                  </div>

                  {/* Bagian Harga & Margin (untuk non-EKSPOR & non-MENUNGGU_KEPUTUSAN) */}
                  {showPricingSection ? (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex items-end justify-between gap-2">
                        <div>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            Harga jual
                          </p>
                          <p className="text-lg font-bold text-[var(--text-primary)] leading-tight">
                            {formatRupiah(batch.recommended_price_per_kg)} / kg
                          </p>
                        </div>
                        <div className="text-right space-y-1">
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            Harga dasar petani{' '}
                            {formatRupiah(batch.floor_price_per_kg)}
                          </p>
                          <Badge uppercase className="text-[9px] px-2 py-0.5">
                            HARGA DASAR PETANI TERLINDUNGI
                          </Badge>
                        </div>
                      </div>

                      {isNegativeMargin ? (
                        <div className="rounded-[var(--radius-md)] border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-3 py-2 flex flex-wrap items-center gap-2 text-xs text-[var(--text-primary)]">
                          <Badge
                            uppercase
                            variant="outline"
                            className="text-[10px]"
                          >
                            PERINGATAN
                          </Badge>
                          <span className="font-medium">
                            Margin hub negatif: {formatRupiah(netMargin)} / kg
                          </span>
                        </div>
                      ) : (
                        <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]">
                          Margin hub: {formatRupiah(netMargin)} / kg
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>

                {/* Tombol Aksi Kanan Bawah */}
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {isPendingAlloc ? (
                    <Button
                      variant="primary"
                      size="sm"
                      to="/hub/input-setoran?step=3"
                    >
                      Tinjau Alokasi
                    </Button>
                  ) : canEditPrice ? (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setPriceModalBatchId(batch.batch_id)}
                      >
                        Ubah Harga
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setDetailBatchId(batch.batch_id)}
                      >
                        Detail
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setDetailBatchId(batch.batch_id)}
                    >
                      Detail
                    </Button>
                  )}
                </div>
              </article>
            )
          })}
        </section>
      )}

      {/* Footer Keterangan */}
      <footer className="pt-1">
        <p className="text-xs text-[var(--text-secondary)]">
          Batch yang belum diputuskan alokasinya tidak tampil di katalog dan
          belum masuk rencana pengiriman. Harga dasar hanya terlihat oleh
          pengelola.
        </p>
      </footer>
      </div>

      {/* Bottom Sheet Pilihan Advisory Mobile (< md) */}
      {advisorySheetBatch ? (
        <AdvisoryChoiceSheet
          batch={advisorySheetBatch}
          busy={busyAdvisoryBatchId === advisorySheetBatch.batch_id}
          onClose={() => setAdvisorySheetBatchId(null)}
          onConfirmMoveToColdStorage={handleMoveAdvisoryToColdStorage}
          onConfirmDismiss={handleDismissAdvisory}
          onOpenOfflineSale={(targetBatch) => {
            setOfflineModalBatchId(targetBatch.batch_id)
          }}
        />
      ) : null}

      {/* Modal Ubah Harga */}
      {priceModalBatch ? (
        <UpdatePriceModal
          batch={priceModalBatch}
          onClose={() => setPriceModalBatchId(null)}
          onSaved={triggerRefresh}
          showToast={showToast}
          handleApiError={handleApiError}
        />
      ) : null}

      {/* Modal Detail Batch */}
      {detailBatch ? (
        <BatchDetailModal
          batch={detailBatch}
          hasActiveAdvisory={
            detailBatch.hub_advisory === 'SEGERA_PINDAH_COLD_STORAGE' &&
            !dismissedAdvisories[detailBatch.batch_id]
          }
          disableEscapeClose={Boolean(
            advisorySheetBatch || priceModalBatch || offlineModalBatch
          )}
          onClose={() => setDetailBatchId(null)}
          onOpenAdvisory={(targetBatch) => {
            setAdvisorySheetBatchId(targetBatch.batch_id)
          }}
          onOpenUpdatePrice={(targetBatch) => {
            setPriceModalBatchId(targetBatch.batch_id)
          }}
          onOpenOfflineSale={(targetBatch) => {
            setDetailBatchId(null)
            setOfflineModalBatchId(targetBatch.batch_id)
          }}
          handleApiError={handleApiError}
        />
      ) : null}

      {/* Modal Catat Penjualan Offline */}
      {offlineModalBatch ? (
        <OfflineSaleModal
          batch={offlineModalBatch}
          onClose={() => setOfflineModalBatchId(null)}
          onSaved={triggerRefresh}
          showToast={showToast}
          handleApiError={handleApiError}
        />
      ) : null}

      {/* Dialog Konfirmasi Alokasi Disetujui (dari Langkah 3 Input Setoran) */}
      {approvedAllocations.length > 0 ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--text-primary)]/45 p-4"
          onClick={handleCloseApprovedDialog}
          role="dialog"
          aria-modal="true"
          aria-labelledby="approved-allocations-dialog-title"
        >
          <div
            className="w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="space-y-1">
              <h2
                id="approved-allocations-dialog-title"
                className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
              >
                Alokasi disetujui
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Rute alokasi untuk {approvedAllocations.length} batch.
              </p>
            </div>

            <div className="rounded-xl bg-[var(--bg-subtle)] px-4 py-1 divide-y divide-[var(--border-default)]">
              {approvedAllocations.map((item) => (
                <div
                  key={item.batch_id}
                  className="flex items-center justify-between gap-3 py-3 text-sm"
                >
                  <span className="font-bold text-[var(--text-primary)]">
                    {item.batch_id}
                  </span>
                  <span className="font-semibold text-[var(--text-primary)] text-right">
                    {item.route_label}
                  </span>
                </div>
              ))}
            </div>

            <Button
              variant="primary"
              fullWidth
              onClick={handleCloseApprovedDialog}
              className="rounded-xl py-3 text-sm font-semibold"
            >
              Selesai
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
