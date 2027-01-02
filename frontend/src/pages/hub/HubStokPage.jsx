import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { AlertCircle, AlertTriangle, Check } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { useInbox } from '../../context/InboxContext'
import { useSuccessToast } from '../../context/SuccessToastContext'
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
import Button from '../../components/ui/Button'
import FadeUp from '../../components/ui/FadeUp'
import InfoTooltip from '../../components/ui/InfoTooltip'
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

function getCardMaturityLabel(maturityLevel) {
  if (maturityLevel === 'SANGAT_MATANG') {
    return 'Sangat matang'
  }
  if (maturityLevel === 'CUKUP_MATANG') {
    return 'Matang'
  }
  if (maturityLevel === 'SIAP_EKSPOR') {
    return 'Siap ekspor'
  }
  return MATURITY_LABELS[maturityLevel] || maturityLevel || '-'
}

function getStatusPillMeta(batch) {
  if (batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI') {
    if (batch.routing_recommendation?.analysis_status === 'MENUNGGU') {
      return {
        label: 'Menganalisis AI...',
        className: 'bg-[#DBF5FF] text-[#004E5E]',
      }
    }
    return {
      label: 'Menunggu keputusan',
      className: 'bg-[#EFF1F4] text-[#44474B]',
    }
  }
  if (batch.status === 'MENUNGGU_LOGISTIK') {
    return {
      label: 'Menunggu logistik',
      className: 'bg-[#EFF1F4] text-[#44474B]',
    }
  }
  if (batch.status === 'DALAM_PENGIRIMAN_KE_COLD_STORAGE') {
    return {
      label: 'Ke cold storage',
      className: 'bg-[#EFF1F4] text-[#44474B]',
    }
  }
  if (isExportBatch(batch)) {
    return {
      label: 'Ekspor',
      className: 'bg-[#E6E9EE] text-[#141A21]',
    }
  }
  if (batch.status === 'HABIS_TERJUAL') {
    return {
      label: 'Habis terjual',
      className: 'bg-[#EFF1F4] text-[#44474B]',
    }
  }
  if (batch.is_sellable === false) {
    return {
      label: 'Tidak layak',
      className: 'bg-[#FFEDEC] text-[#680018]',
    }
  }
  if (batch.category === 'FLASH_SALE') {
    return {
      label: 'Flash sale',
      className: 'bg-[#FDEAE9] text-[#AE2D3F]',
    }
  }
  if (batch.category === 'PREMIUM') {
    return {
      label: 'Premium',
      className: 'bg-[#DBF5FF] text-[#004E5E]',
    }
  }
  return {
    label: String(batch.status || '-').replace(/_/g, ' '),
    className: 'bg-[#EFF1F4] text-[#44474B]',
  }
}

function getCardLocationLabel(batch) {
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
    return 'Cold storage'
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
  return 'Di Hub'
}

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

function getSellabilityLabel(batch) {
  if (isExportBatch(batch)) {
    return 'Tidak masuk katalog'
  }
  if (batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI') {
    return 'Layak jual (sementara)'
  }
  if (!batch.is_sellable) {
    return 'Tidak layak jual · tidak tampil di katalog'
  }
  return `Layak jual s.d. ${formatSellableUntilCompact(batch.sellable_until)}`
}

/**
 * Halaman Pengelola Hub – Stok & Umur Simpan (`/hub/stok`, Berry Slate).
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
  const { showSuccessToast } = useSuccessToast()
  const { pushActivity } = useInbox()

  const location = useLocation()
  const navigate = useNavigate()
  const outletContext = useOutletContext()
  const setHideRoleBackButton = outletContext?.setHideRoleBackButton

  const [activeFilter, setActiveFilter] = useState('ALL')
  const [dismissedAdvisories, setDismissedAdvisories] = useState({})
  const [busyAdvisoryBatchId, setBusyAdvisoryBatchId] = useState(null)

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

  // Sembunyikan tombol Kembali level HubLayout saat Detail Batch inline terbuka agar tidak bertumpuk dengan "< Kembali ke Stok"
  useEffect(() => {
    if (!setHideRoleBackButton) {
      return undefined
    }
    setHideRoleBackButton(Boolean(detailBatch))
    return () => {
      setHideRoleBackButton(false)
    }
  }, [detailBatch, setHideRoleBackButton])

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
      setAdvisorySheetBatchId(null)
      showSuccessToast({
        title: 'Pemindahan ke Cold Storage Dijadwalkan',
        description:
          'Batch telah dijadwalkan untuk dipindahkan ke Cold Storage agar umur simpan tetap terjaga.',
        details: [
          { label: 'Kode batch', value: batch.batch_id, mono: true },
          { label: 'Tujuan', value: 'Cold Storage', accent: true, divider: true },
        ],
      })
      pushActivity({
        role: 'hub',
        type: 'stock',
        categoryLabel: 'Pindah Cold Storage',
        title: `${batch.batch_id} dijadwalkan ke Cold Storage`,
        message: 'Batch dipindahkan dari hub sesuai advisory batas simpan.',
        route: '/hub/stok',
      })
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
      {/* Daftar Stok & Umur Simpan (tersembunyi saat Detail Batch aktif) */}
      <div className={detailBatch ? 'hidden' : 'space-y-4 md:space-y-6'}>
        {/* Header Sejajar di Desktop (>= lg), Bertumpuk Vertikal di Mobile & Tablet (Figma 2187:969) */}
        <FadeUp>
        <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 md:gap-4">
          <div className="flex items-center gap-2">
            <h1 className="font-display font-semibold text-[26px] md:text-[30px] lg:text-[34px] leading-[1.15] md:leading-[1.1] tracking-[-0.01em] text-[#141A21]">
              Stok &amp; Umur Simpan
            </h1>
            <InfoTooltip
              title="Stok & Umur Simpan (FEFO)"
              content="Memantau sisa umur simpan tiap batch agar stok paling dekat masa kritis keluar lebih dulu (FEFO), dengan perlindungan harga dasar petani yang tidak boleh dilanggar diskon."
            />
          </div>

          <div
            role="tablist"
            aria-label="Filter kategori stok"
            className="flex flex-nowrap overflow-x-auto no-scrollbar md:flex-wrap items-center gap-2 pb-0.5 md:pb-0"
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
                    'rounded-lg px-3.5 md:px-4 py-2 text-[12.5px] md:text-[13px] font-medium border transition-colors whitespace-nowrap shrink-0',
                    isActive
                      ? 'bg-[#004E5E] text-white border-[#004E5E]'
                      : 'bg-white text-[#44474B] border-[#D8DCE2] hover:bg-[#EFF1F4]',
                  ].join(' ')}
                >
                  {option.label}
                </button>
              )
            })}
          </div>
        </header>
        </FadeUp>

        {/* Banner Peringatan Kapasitas Cold Storage (§5.8) */}
        <CapacityWarningBanner message={environment?.capacity_warning} />

        {/* Kartu Advisory Batas Simpan di Hub (BR-22) */}
        {advisoryBatches.length > 0 ? (
          <FadeUp delay={40}>
          <section
            aria-label="Advisory batas simpan di hub"
            className="space-y-3"
          >
            {advisoryBatches.map((batch) => {
              const isBusy = busyAdvisoryBatchId === batch.batch_id
              return (
                <article
                  key={`advisory-${batch.batch_id}`}
                  className="rounded-xl border border-[#AE2D3F]/30 bg-white p-4 md:p-5 space-y-3.5"
                >
                  <div className="flex items-start md:items-center justify-between gap-2.5 md:gap-3">
                    <div className="flex items-start md:items-center gap-2 md:gap-2.5 min-w-0">
                      <AlertCircle
                        aria-hidden="true"
                        className="w-[18px] h-[18px] text-[#AE2D3F] shrink-0 mt-0.5 md:mt-0"
                      />
                      <h2 className="text-[14.5px] md:text-[15.5px] font-semibold text-[#141A21] leading-snug">
                        Advisory: {batch.batch_id} melewati batas simpan di hub
                      </h2>
                    </div>
                    <span className="inline-flex items-center rounded-md bg-[#AE2D3F] px-2.5 md:px-3 py-1 text-[11px] font-semibold text-white shrink-0 whitespace-nowrap">
                      Batas simpan terlewati
                    </span>
                  </div>

                  <p className="text-[12.5px] md:text-[13px] leading-relaxed text-[#44474B]">
                    {batch.hub_advisory_message ||
                      `Stok ${MATURITY_LABELS[batch.maturity_level] || batch.maturity_level} ${formatWeight(batch.available_kg)} melewati batas simpan di hub. Sistem menyarankan memindahkannya ke Cold Storage agar tetap layak jual. Anda yang memutuskan; sistem tidak memindahkan otomatis.`}
                  </p>

                  {/* Tombol Advisory Mobile (< md): baris 1 full-width, baris 2 grid 2 kolom (Figma 2128:1396) */}
                  <div className="md:hidden space-y-2 pt-0.5">
                    <Button
                      variant="primary"
                      size="sm"
                      fullWidth
                      loading={isBusy}
                      disabled={Boolean(busyAdvisoryBatchId)}
                      onClick={() => handleMoveAdvisoryToColdStorage(batch)}
                      className="rounded-lg px-4 py-2.5 text-[12.5px] font-medium"
                    >
                      Pindahkan ke Cold Storage
                    </Button>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        fullWidth
                        disabled={Boolean(busyAdvisoryBatchId)}
                        onClick={() => handleDismissAdvisory(batch)}
                        className="rounded-lg px-2.5 py-2 text-[12px] font-medium text-center leading-tight"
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
                        className="rounded-lg px-2.5 py-2 text-[12px] font-medium text-center leading-tight"
                      >
                        Catat Penjualan Offline
                      </Button>
                    </div>
                  </div>

                  {/* Tombol Advisory Tablet & Desktop (>= md) */}
                  <div className="hidden md:flex flex-wrap items-center justify-end gap-2.5 pt-0.5">
                    <Button
                      variant="primary"
                      size="sm"
                      loading={isBusy}
                      disabled={Boolean(busyAdvisoryBatchId)}
                      onClick={() => handleMoveAdvisoryToColdStorage(batch)}
                      className="rounded-lg px-4 py-2 text-[12.5px] font-medium"
                    >
                      Pindahkan ke Cold Storage
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={Boolean(busyAdvisoryBatchId)}
                      onClick={() => handleDismissAdvisory(batch)}
                      className="rounded-lg px-4 py-2 text-[12.5px] font-medium"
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
                      className="rounded-lg px-4 py-2 text-[12.5px] font-medium"
                    >
                      Catat Penjualan Offline
                    </Button>
                  </div>
                </article>
              )
            })}
          </section>
          </FadeUp>
        ) : null}

        {/* Grid 3 Kolom Kartu Batch */}
        <FadeUp delay={70}>
        {loading && (!batches || batches.length === 0) ? (
          <section className="rounded-xl border border-[#D8DCE2] bg-white p-6 text-sm text-[#44474B]">
            Memuat daftar stok dan umur simpan batch...
          </section>
        ) : filteredBatches.length === 0 ? (
          <section className="rounded-xl border border-[#D8DCE2] bg-white p-8 text-center space-y-2">
            <h2 className="text-base font-semibold text-[#141A21]">
              Belum ada batch pada filter ini
            </h2>
            <p className="text-sm text-[#44474B]">
              Pilih filter lain atau catat setoran panen baru melalui menu Input
              Setoran.
            </p>
          </section>
        ) : (
          <section
            aria-label="Daftar batch stroberi"
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-5"
          >
            {filteredBatches.map((batch) => {
              const isExport = isExportBatch(batch)
              const isPendingAlloc =
                batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI'
              const isWaitingLogistics = batch.status === 'MENUNGGU_LOGISTIK'
              const isCatalogSellable =
                batch.status === 'TERSEDIA_DI_KATALOG' &&
                !isExport &&
                !isWaitingLogistics &&
                batch.is_sellable !== false
              const canEditPrice =
                isCatalogSellable && canUpdateBatchPrice(batch)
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

              const isCriticalShelfLife = hours !== null && hours < 48
              const progressPercent =
                hours === null
                  ? 0
                  : Math.max(
                      0,
                      Math.min(100, (hours / MAX_SHELF_LIFE_HOURS) * 100)
                    )

              const progressFillClass = isExport
                ? 'bg-[#141A21]'
                : isCriticalShelfLife
                  ? 'bg-[#AE2D3F]'
                  : 'bg-[#004E5E]'

              const netMargin = Number(batch.hub_net_margin_per_kg || 0)
              const isNegativeMargin = netMargin < 0
              const statusPill = getStatusPillMeta(batch)
              const hasAlertBorder =
                batch.hub_advisory === 'SEGERA_PINDAH_COLD_STORAGE' ||
                isCriticalShelfLife

              return (
                <article
                  key={batch.batch_id}
                  className={[
                    'rounded-xl bg-white p-4 md:p-5 flex flex-col justify-between gap-4 border transition-colors',
                    hasAlertBorder
                      ? 'border-[#AE2D3F]/35'
                      : 'border-[#D8DCE2]',
                  ].join(' ')}
                >
                  <div className="space-y-3.5">
                    {/* Baris Atas: Kematangan + Grade & Kode Batch (kiri) | Pil Status (kanan) */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="text-[14.5px] font-semibold text-[#141A21] leading-snug">
                          {getCardMaturityLabel(batch.maturity_level)} Grade{' '}
                          {batch.grade}
                        </h2>
                        <p className="mt-0.5 font-mono text-[12px] font-semibold text-[#141A21]">
                          {batch.batch_id}
                        </p>
                      </div>
                      <span
                        className={[
                          'inline-flex items-center rounded-md px-2.5 py-1 text-[11.5px] font-semibold shrink-0 whitespace-nowrap',
                          statusPill.className,
                        ].join(' ')}
                      >
                        {statusPill.label}
                      </span>
                    </div>

                    {/* Baris Petani & Berat */}
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-[15px] font-semibold text-[#141A21] truncate">
                        {batch.farmer_name}
                      </p>
                      <span className="font-mono text-[13px] text-[#44474B] shrink-0">
                        {formatWeight(displayKg)}
                      </span>
                    </div>

                    {/* Baris Umur Simpan + Progress Bar + Masa Layak Jual & Lokasi */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[12.5px]">
                        <span className="inline-flex items-center gap-1 text-[#44474B]">
                          <span>Sisa umur simpan</span>
                          <InfoTooltip
                            title="Sisa Umur Simpan (FEFO)"
                            content="Batch dengan sisa umur di bawah 48 jam ditandai kritis (merah). Stok yang melewati masa layak jual otomatis disembunyikan dari katalog pembeli."
                            iconClassName="w-[13.5px] h-[13.5px]"
                          />
                        </span>
                        <span
                          className={[
                            'font-mono font-semibold',
                            isCriticalShelfLife
                              ? 'text-[#AE2D3F]'
                              : 'text-[#141A21]',
                          ].join(' ')}
                        >
                          {hours === null ? '—' : formatHours(hours)}
                        </span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={`Sisa umur simpan ${batch.batch_id}`}
                        aria-valuenow={hours === null ? 0 : Math.round(hours)}
                        aria-valuemin={0}
                        aria-valuemax={MAX_SHELF_LIFE_HOURS}
                        className="h-1.5 w-full rounded-full bg-[#E6E9EE] overflow-hidden"
                      >
                        <div
                          className={[
                            'h-full rounded-full transition-all',
                            progressFillClass,
                          ].join(' ')}
                          style={{ width: `${progressPercent}%` }}
                        />
                      </div>
                      <p className="pt-0.5 text-[12px] text-[#44474B] leading-snug">
                        {getSellabilityLabel(batch)}{' '}
                        <span className="font-semibold text-[#141A21]">
                          ({getCardLocationLabel(batch)})
                        </span>
                      </p>
                    </div>

                    {/* Bagian Harga & Margin (bila sudah ada harga & bukan ekspor/menunggu keputusan) */}
                    {showPricingSection ? (
                      <div className="pt-3 border-t border-[#EFF1F4] space-y-2.5">
                        <div className="flex items-end justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5">
                              <p className="text-[11.5px] text-[#44474B]">
                                Harga jual
                              </p>
                              {batch.price_source === 'MANUAL' ? (
                                <span className="inline-flex items-center rounded bg-[#EFF1F4] px-1.5 py-0.5 text-[10px] font-semibold text-[#44474B]">
                                  Manual
                                </span>
                              ) : null}
                            </div>
                            <p className="text-[18px] font-bold text-[#141A21] leading-tight tracking-tight">
                              {formatRupiah(batch.recommended_price_per_kg)} /
                              kg
                            </p>
                          </div>
                          <p className="text-[12px] text-[#44474B] text-right">
                            Harga dasar{' '}
                            {formatRupiah(batch.floor_price_per_kg)}
                          </p>
                        </div>

                        <div>
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#DBF5FF] px-2.5 py-1 text-[11px] font-semibold text-[#004E5E]">
                            <Check className="w-3 h-3" aria-hidden="true" />
                            Harga Dasar Petani Terlindungi
                          </span>
                        </div>

                        {isNegativeMargin ? (
                          <div className="rounded-lg border border-[#E0C68C] bg-[#FEF3C7] px-3 py-2 flex items-start justify-between gap-2 text-[12px] font-medium text-[#78350F] leading-snug">
                            <div className="flex items-start gap-1.5 min-w-0">
                              <AlertTriangle
                                aria-hidden="true"
                                className="w-3.5 h-3.5 shrink-0 text-[#B45309] mt-0.5"
                              />
                              <span>
                                Proyeksi margin kas negatif:{' '}
                                <span className="font-mono font-semibold">
                                  {formatRupiah(netMargin)}
                                </span>{' '}
                                / kg setoran
                              </span>
                            </div>
                            <InfoTooltip
                              title="Proyeksi Margin Kas"
                              content="Estimasi selisih bersih kas kelompok per kg setoran setelah hak petani penuh (harga dasar), biaya, serta perkiraan porsi flash sale dan susut."
                              iconClassName="w-[13.5px] h-[13.5px]"
                            />
                          </div>
                        ) : (
                          <div className="rounded-lg bg-[#EFF1F4] px-3 py-2 flex items-center justify-between gap-2 text-[12px] text-[#141A21] leading-snug">
                            <span className="min-w-0">
                              <span className="text-[#44474B]">
                                Proyeksi margin kas:
                              </span>{' '}
                              <span className="font-mono font-semibold text-[#141A21]">
                                {netMargin > 0
                                  ? `+${formatRupiah(netMargin)}`
                                  : formatRupiah(netMargin)}
                              </span>{' '}
                              <span className="text-[#44474B]">/ kg setoran</span>
                            </span>
                            <InfoTooltip
                              title="Proyeksi Margin Kas"
                              content="Estimasi selisih bersih kas kelompok per kg setoran setelah hak petani penuh (harga dasar), biaya, serta perkiraan porsi flash sale dan susut."
                              iconClassName="w-[13.5px] h-[13.5px]"
                            />
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>

                  {/* Baris Tombol Bawah Sejajar Rata Lebar */}
                  <div className="pt-1">
                    {isPendingAlloc ? (
                      <Button
                        variant="primary"
                        size="sm"
                        fullWidth
                        to="/hub/input-setoran?step=3"
                        className="rounded-lg py-2.5 text-[13px] font-medium"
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
                          className="rounded-lg py-2 text-[12.5px] font-medium"
                        >
                          Ubah Harga
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          fullWidth
                          onClick={() => setDetailBatchId(batch.batch_id)}
                          className="rounded-lg py-2 text-[12.5px] font-medium"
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
                        className="rounded-lg py-2 text-[12.5px] font-medium"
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
        </FadeUp>

        {/* Catatan Kaki */}
        <FadeUp delay={100}>
          <footer className="pt-1">
            <p className="text-[12.5px] text-[#44474B]">
              Batch yang belum diputuskan alokasinya tidak tampil di katalog dan
              belum masuk rencana pengiriman. Harga dasar hanya terlihat oleh
              pengelola.
            </p>
          </footer>
        </FadeUp>
      </div>

        {/* Halaman Detail Batch inline (tanpa mengubah rute URL) */}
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
            setOfflineModalBatchId(targetBatch.batch_id)
          }}
          handleApiError={handleApiError}
        />
      ) : null}

      {/* Bottom Sheet Pilihan Advisory */}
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#141A21]/50 p-4"
          onClick={handleCloseApprovedDialog}
          role="dialog"
          aria-modal="true"
          aria-labelledby="approved-allocations-dialog-title"
        >
          <div
            className="w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-white p-6 shadow-2xl space-y-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="space-y-1">
              <h2
                id="approved-allocations-dialog-title"
                className="font-display text-2xl font-semibold tracking-tight text-[#141A21]"
              >
                Alokasi disetujui
              </h2>
              <p className="text-xs text-[#44474B]">
                Rute alokasi untuk {approvedAllocations.length} batch berhasil
                disimpan.
              </p>
            </div>

            <div className="rounded-xl bg-[#EFF1F4] px-4 py-1 divide-y divide-[#D8DCE2]">
              {approvedAllocations.map((item) => (
                <div
                  key={item.batch_id}
                  className="flex items-center justify-between gap-3 py-3 text-sm"
                >
                  <span className="font-mono font-semibold text-[#141A21]">
                    {item.batch_id}
                  </span>
                  <span className="font-semibold text-[#004E5E] text-right">
                    {item.route_label}
                  </span>
                </div>
              ))}
            </div>

            <Button
              variant="primary"
              fullWidth
              onClick={handleCloseApprovedDialog}
              className="rounded-lg py-2.5 text-sm font-medium"
            >
              Selesai
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
