import { useEffect, useState } from 'react'
import { ChevronLeft, X } from 'lucide-react'
import { getBatchWeightLogs } from '../../../services/api'
import {
  MATURITY_LABELS,
  canRecordOfflineSale as canRecordOfflineSaleForBatch,
  canUpdateBatchPrice,
  formatHours,
  formatRupiah,
  formatTemp,
  formatWeight,
  formatWitaDateTime,
} from '../../../utils/formatters'
import AiBadge from '../../ui/AiBadge'
import Badge from '../../ui/Badge'
import Button from '../../ui/Button'

const SHRINKAGE_REASON_LABELS = {
  PENYUSUTAN_ALAMI: 'Penyusutan Alami',
  RUSAK_SORTIR: 'Rusak Sortir',
  KOREKSI_TIMBANG: 'Koreksi Timbang',
}

const MAX_SHELF_LIFE_HOURS = 200

function isExportBatch(batch) {
  return (
    batch.storage_route === 'EKSPOR' ||
    batch.status === 'DIALOKASIKAN_EKSPOR' ||
    batch.status === 'DALAM_PENGIRIMAN_KE_ARMADA_EKSPOR' ||
    batch.status === 'DISERAHKAN_KE_ARMADA_EKSPOR'
  )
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

function getMobileStatusBadge(batch) {
  if (batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI') {
    return 'MENUNGGU'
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

function getMobileCategoryTitle(batch) {
  if (batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI') {
    return 'Menunggu Alokasi'
  }
  if (isExportBatch(batch)) {
    return 'Ekspor'
  }
  if (batch.category === 'FLASH_SALE') {
    return 'Flash Sale'
  }
  if (batch.category === 'PREMIUM') {
    return 'Premium'
  }
  return String(batch.status || '-').replace(/_/g, ' ')
}

function getMobileLocationText(batch) {
  if (batch.current_location === 'COLD_STORAGE') {
    return 'Cold Storage'
  }
  if (batch.current_location === 'DALAM_PERJALANAN') {
    return 'Dalam Perjalanan'
  }
  if (batch.current_location === 'ARMADA_EKSPOR') {
    return 'Armada Ekspor'
  }
  if (batch.current_location === 'PEMBELI') {
    return 'Pembeli'
  }
  return 'Hub'
}

function getTabletStatusBadge(batch) {
  if (batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI') {
    return 'MENUNGGU KEPUTUSAN'
  }
  return getMobileStatusBadge(batch)
}

function getCompactMaturityPill(maturityLevel, grade) {
  const shortLabel =
    maturityLevel === 'SIAP_EKSPOR'
      ? 'SIAP EKSPOR'
      : (MATURITY_LABELS[maturityLevel] || maturityLevel || '-').toUpperCase()
  return `${shortLabel} · ${grade}`
}

function getActiveFlashSaleTier(batch, schedule) {
  if (!Array.isArray(schedule) || schedule.length === 0) {
    return null
  }
  if (
    batch.category !== 'FLASH_SALE' ||
    batch.remaining_shelf_life_hours === null ||
    batch.remaining_shelf_life_hours === undefined
  ) {
    return null
  }
  const sorted = [...schedule].sort((a, b) => a.max_hours - b.max_hours)
  const hours = Number(batch.remaining_shelf_life_hours)
  return (
    sorted.find((tier) => hours <= Number(tier.max_hours)) ||
    sorted[sorted.length - 1]
  )
}

/**
 * Modal Detail Batch monokrom:
 * menampilkan bobot & invarian, pemantauan 2 fase (null-safe),
 * jadwal flash sale, catatan konfirmasi petani, riwayat timbang ulang,
 * serta aksi Catat Penjualan Offline bila berada di HUB & available_kg > 0.
 */
export default function BatchDetailModal({
  batch,
  onClose,
  onOpenOfflineSale,
  onOpenAdvisory,
  onOpenUpdatePrice,
  hasActiveAdvisory = false,
  disableEscapeClose = false,
  handleApiError,
}) {
  const [weightLogs, setWeightLogs] = useState([])
  const [loadingLogs, setLoadingLogs] = useState(false)

  useEffect(() => {
    if (disableEscapeClose) {
      return undefined
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, disableEscapeClose])

  useEffect(() => {
    if (!batch?.batch_id) {
      return undefined
    }
    let cancelled = false

    async function loadLogs() {
      setLoadingLogs(true)
      try {
        const logs = await getBatchWeightLogs(batch.batch_id)
        if (!cancelled) {
          setWeightLogs(Array.isArray(logs) ? logs : [])
        }
      } catch (error) {
        if (!cancelled) {
          handleApiError(error, 'Gagal memuat riwayat timbang ulang batch.')
        }
      } finally {
        if (!cancelled) {
          setLoadingLogs(false)
        }
      }
    }

    loadLogs()
    return () => {
      cancelled = true
    }
  }, [batch?.batch_id, handleApiError])

  if (!batch) {
    return null
  }

  const phase1 = batch.monitoring_phase_1_outside
  const phase2 = batch.monitoring_phase_2_cold_storage
  const schedule = Array.isArray(batch.flash_sale_schedule)
    ? batch.flash_sale_schedule
    : null
  const canRecordOfflineSale = canRecordOfflineSaleForBatch(batch)
  const canEditPrice =
    batch.status === 'TERSEDIA_DI_KATALOG' && canUpdateBatchPrice(batch)
  const maturityLabel =
    MATURITY_LABELS[batch.maturity_level] || batch.maturity_level
  const mobileMaturityLabel =
    batch.maturity_level === 'SIAP_EKSPOR' ? 'Siap Ekspor' : maturityLabel

  const isExport = isExportBatch(batch)
  const isPendingAlloc = batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI'
  const showMobilePricingCard = !isExport
  const displayKg =
    isExport || isPendingAlloc || batch.status === 'MENUNGGU_LOGISTIK'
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
      : Math.max(0, Math.min(100, (hours / MAX_SHELF_LIFE_HOURS) * 100))
  const netMargin = Number(batch.hub_net_margin_per_kg || 0)
  const isNegativeMargin = netMargin < 0
  const activeTier = getActiveFlashSaleTier(batch, schedule)
  const aiAdviceMessage = hasActiveAdvisory
    ? batch.hub_advisory_message ||
      'Pindahkan ke Cold Storage agar tetap layak jual premium.'
    : batch.routing_recommendation?.summary || null

  const mobileSellableBadgeText = isExport
    ? 'TIDAK MASUK KATALOG'
    : isPendingAlloc
      ? 'MENUNGGU KEPUTUSAN ALOKASI'
      : !batch.is_sellable
        ? 'TIDAK LAYAK JUAL'
        : `LAYAK JUAL S.D. ${formatSellableUntilCompact(batch.sellable_until).toUpperCase()}`

  return (
    <>
      {/* Sub-layar Penuh Mobile (< md) persis wireframe Stok – Detail Batch */}
      <div
        className="fixed inset-0 z-40 bg-[var(--bg-surface)] flex flex-col md:hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-detail-mobile-title"
      >
        {/* Sticky Header */}
        <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Kembali ke daftar stok"
            className="w-10 h-10 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] flex items-center justify-center text-[var(--text-primary)] shrink-0"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2
              id="batch-detail-mobile-title"
              className="text-lg font-bold tracking-tight text-[var(--text-primary)] truncate leading-tight"
            >
              {batch.batch_id}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] truncate">
              {getMobileCategoryTitle(batch)} · {mobileMaturityLabel} ·{' '}
              {batch.grade}
            </p>
          </div>
        </header>

        {/* Konten Scrollable */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 pb-32">
          {/* 1. Kartu Ringkasan Batch */}
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold text-[var(--text-primary)]">
                Ringkasan batch
              </h3>
              <Badge
                uppercase
                variant="outline"
                className="bg-[var(--badge-bg)] text-[10px] font-bold text-[var(--text-primary)] shrink-0"
              >
                {getMobileStatusBadge(batch)}
              </Badge>
            </div>

            <p className="text-xs text-[var(--text-secondary)]">
              {batch.farmer_name} · {formatWeight(displayKg)} · di{' '}
              {getMobileLocationText(batch)}
            </p>

            <div className="flex items-center gap-3">
              <div
                role="progressbar"
                aria-label={`Sisa umur simpan ${batch.batch_id}`}
                aria-valuenow={hours === null ? 0 : Math.round(hours)}
                aria-valuemin={0}
                aria-valuemax={MAX_SHELF_LIFE_HOURS}
                className="h-2 flex-1 max-w-[140px] rounded-[var(--radius-pill)] bg-[var(--progress-track)] overflow-hidden"
              >
                <div
                  className="h-full rounded-[var(--radius-pill)] bg-[var(--progress-fill)] transition-all"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <span className="text-xs font-bold text-[var(--text-primary)] whitespace-nowrap">
                Sisa umur {hours === null ? '—' : formatHours(hours)}
              </span>
            </div>

            <div>
              <Badge
                uppercase
                variant="outline"
                className="bg-[var(--badge-bg)] text-[11px] font-bold text-[var(--text-primary)]"
              >
                {mobileSellableBadgeText}
              </Badge>
            </div>
          </section>

          {/* 2. Kartu Harga & Rincian Margin Hub */}
          {showMobilePricingCard ? (
            <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3">
              <h3 className="text-[15px] font-bold text-[var(--text-primary)]">
                Harga
              </h3>

              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-[var(--text-secondary)]">
                  Harga jual
                </span>
                <span className="text-xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                  {formatRupiah(batch.recommended_price_per_kg)} / kg
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-secondary)]">
                  Harga dasar petani {formatRupiah(batch.floor_price_per_kg)}
                </span>
                <Badge
                  uppercase
                  variant="outline"
                  className="bg-[var(--badge-bg)] text-[10px] font-bold text-[var(--text-primary)] shrink-0"
                >
                  TERLINDUNGI
                </Badge>
              </div>

              {/* Kotak Rincian Margin Hub / kg (monokrom penuh) */}
              <div
                className={[
                  'rounded-xl border p-3.5 space-y-2',
                  isNegativeMargin
                    ? 'border-[var(--border-warning)] bg-[var(--bg-warning-subtle)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-subtle)]',
                ].join(' ')}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[var(--text-primary)]">
                    Rincian margin hub / kg
                  </p>
                  <Badge
                    uppercase
                    variant="outline"
                    className="bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-primary)] shrink-0"
                  >
                    {isNegativeMargin ? 'NEGATIF' : 'POSITIF'}
                  </Badge>
                </div>

                <dl className="space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">
                      Harga jual (setelah diskon)
                    </dt>
                    <dd className="font-medium text-[var(--text-primary)] tabular-nums">
                      {formatRupiah(batch.recommended_price_per_kg)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">
                      Harga dasar petani (dilindungi)
                    </dt>
                    <dd className="font-medium text-[var(--text-primary)] tabular-nums">
                      − {formatRupiah(batch.floor_price_per_kg)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">
                      Biaya logistik &amp; penyimpanan
                    </dt>
                    <dd className="font-medium text-[var(--text-primary)] tabular-nums">
                      −{' '}
                      {formatRupiah(
                        batch.estimated_logistics_and_storage_cost_per_kg
                      )}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1 font-bold text-[var(--text-primary)]">
                    <dt>Margin hub</dt>
                    <dd className="tabular-nums">
                      {isNegativeMargin
                        ? `− ${formatRupiah(Math.abs(netMargin))}`
                        : formatRupiah(netMargin)}
                    </dd>
                  </div>
                </dl>

                {isNegativeMargin ? (
                  <p className="pt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    Petani tetap menerima harga dasar penuh. Selisih negatif ini
                    mengurangi kas kelompok tani (hub dikelola kelompok tani).
                  </p>
                ) : null}
              </div>

              {activeTier ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  Tier diskon aktif: ≤ {activeTier.max_hours} jam, diskon{' '}
                  {activeTier.discount_percent}%.
                </p>
              ) : schedule && schedule.length > 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  Jadwal flash sale:{' '}
                  {schedule
                    .map(
                      (tier) =>
                        `≤${tier.max_hours}j (${tier.discount_percent}% → ${formatRupiah(tier.price_per_kg)})`
                    )
                    .join(' · ')}
                </p>
              ) : null}

              {!loadingLogs && weightLogs.length > 0 ? (
                <div className="pt-2 border-t border-[var(--border-default)] space-y-1.5">
                  <p className="text-xs font-bold text-[var(--text-primary)]">
                    Riwayat timbang ulang ({weightLogs.length})
                  </p>
                  {weightLogs.slice(0, 2).map((log) => (
                    <p
                      key={log.log_id}
                      className="text-[11px] leading-relaxed text-[var(--text-secondary)]"
                    >
                      {SHRINKAGE_REASON_LABELS[log.reason] || log.reason}:{' '}
                      {formatWeight(log.expected_kg)} →{' '}
                      {formatWeight(log.actual_kg)} (susut{' '}
                      {formatWeight(log.shrinkage_kg)})
                    </p>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          {/* 3. Kartu Saran AI (dashed) */}
          {aiAdviceMessage ? (
            <section className="rounded-2xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-surface)] p-4 space-y-2.5">
              <AiBadge />
              <h3 className="text-[15px] font-bold text-[var(--text-primary)]">
                Saran AI
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {aiAdviceMessage}
              </p>
            </section>
          ) : null}
        </div>

        {/* Sticky Bottom CTA */}
        <div className="shrink-0 border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3.5 space-y-2.5">
          {hasActiveAdvisory ? (
            <>
              <Button
                variant="primary"
                fullWidth
                onClick={() => onOpenAdvisory?.(batch)}
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Buka Pilihan Advisory
              </Button>
              {canEditPrice ? (
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={() => onOpenUpdatePrice?.(batch)}
                  className="rounded-xl py-3 text-sm font-semibold"
                >
                  Ubah Harga
                </Button>
              ) : null}
            </>
          ) : canEditPrice ? (
            <>
              <Button
                variant="primary"
                fullWidth
                onClick={() => onOpenUpdatePrice?.(batch)}
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Ubah Harga
              </Button>
              {canRecordOfflineSale ? (
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={() => onOpenOfflineSale?.(batch)}
                  className="rounded-xl py-3 text-sm font-semibold"
                >
                  Catat Penjualan Offline
                </Button>
              ) : null}
            </>
          ) : isPendingAlloc ? (
            <Button
              variant="primary"
              fullWidth
              to="/hub/input-setoran?step=3"
              onClick={onClose}
              className="rounded-xl py-3 text-sm font-semibold"
            >
              Tinjau Alokasi
            </Button>
          ) : canRecordOfflineSale ? (
            <Button
              variant="primary"
              fullWidth
              onClick={() => onOpenOfflineSale?.(batch)}
              className="rounded-xl py-3 text-sm font-semibold"
            >
              Catat Penjualan Offline
            </Button>
          ) : (
            <Button
              variant="secondary"
              fullWidth
              onClick={onClose}
              className="rounded-xl py-3 text-sm font-semibold"
            >
              Tutup
            </Button>
          )}
        </div>
      </div>

      {/* Tampilan Halaman Detail Batch Tablet (md sampai < lg) persis desain Stok – Detail Batch */}
      <div className="hidden md:block lg:hidden space-y-5">
        {/* Header 1 Baris Tablet */}
        <header className="flex items-end justify-between gap-4">
          <div>
            <nav
              aria-label="Breadcrumb detail batch"
              className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"
            >
              <button
                type="button"
                onClick={onClose}
                className="font-medium hover:text-[var(--text-primary)] hover:underline"
              >
                Stok
              </button>
              <span aria-hidden="true">›</span>
              <span>{batch.batch_id}</span>
            </nav>
            <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Detail Batch
            </h1>
          </div>

          <Badge
            uppercase
            className="px-3 py-1 text-[11px] font-bold shrink-0"
          >
            {getTabletStatusBadge(batch)}
          </Badge>
        </header>

        {/* Grid 2 Kolom Kartu Detail Batch Tablet */}
        <div className="grid grid-cols-2 gap-4 items-start">
          {/* Kolom Kiri: Ringkasan batch + Harga */}
          <div className="space-y-4">
            {/* Kartu Ringkasan batch */}
            <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
                  Ringkasan batch
                </h2>
                <Badge
                  uppercase
                  className="text-[10px] font-bold px-2.5 py-0.5 shrink-0"
                >
                  {getCompactMaturityPill(batch.maturity_level, batch.grade)}
                </Badge>
              </div>

              <p className="text-xs text-[var(--text-secondary)]">
                {batch.farmer_name} · {formatWeight(displayKg)} · di{' '}
                {getMobileLocationText(batch)}
              </p>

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

              <div>
                <Badge
                  uppercase
                  className="text-[10px] font-bold px-2.5 py-1"
                >
                  {mobileSellableBadgeText}
                </Badge>
              </div>
            </section>

            {/* Kartu Harga (non-EKSPOR) atau Ringkasan Ekspor (EKSPOR) */}
            {showMobilePricingCard ? (
              <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
                <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
                  Harga
                </h2>

                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs text-[var(--text-secondary)]">
                    Harga jual
                  </span>
                  <span className="text-2xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                    {formatRupiah(batch.recommended_price_per_kg)} / kg
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[var(--text-secondary)]">
                    Harga dasar petani {formatRupiah(batch.floor_price_per_kg)}
                  </span>
                  <Badge
                    uppercase
                    className="text-[10px] font-bold px-2.5 py-0.5 shrink-0"
                  >
                    TERLINDUNGI
                  </Badge>
                </div>

                {activeTier ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Tier diskon aktif: ≤ {activeTier.max_hours} jam, diskon{' '}
                    {activeTier.discount_percent}%.
                  </p>
                ) : schedule && schedule.length > 0 ? (
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    Jadwal flash sale:{' '}
                    {schedule
                      .map(
                        (tier) =>
                          `≤${tier.max_hours}j (${tier.discount_percent}% → ${formatRupiah(tier.price_per_kg)})`
                      )
                      .join(' · ')}
                  </p>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Sumber harga:{' '}
                    {batch.price_source === 'MANUAL'
                      ? 'Manual (dikonfirmasi petani)'
                      : 'Otomatis sesuai jadwal'}.
                  </p>
                )}
              </section>
            ) : (
              <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
                <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
                  Informasi Ekspor &amp; Bobot
                </h2>
                <dl className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">Bobot awal</dt>
                    <dd className="font-medium text-[var(--text-primary)] tabular-nums">
                      {formatWeight(batch.weight_kg)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">
                      Harga dasar petani
                    </dt>
                    <dd className="font-medium text-[var(--text-primary)] tabular-nums">
                      {formatRupiah(batch.floor_price_per_kg)} / kg
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">
                      Status pengiriman
                    </dt>
                    <dd className="font-medium text-[var(--text-primary)] text-right">
                      {String(batch.status || '-').replace(/_/g, ' ')}
                    </dd>
                  </div>
                </dl>
              </section>
            )}
          </div>

          {/* Kolom Kanan: Rincian margin hub / kg + Saran AI */}
          <div className="space-y-4">
            {showMobilePricingCard ? (
              <section
                className={[
                  'rounded-2xl border p-5 space-y-3',
                  isNegativeMargin
                    ? 'border-[var(--border-warning)] bg-[var(--bg-warning-subtle)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)]',
                ].join(' ')}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
                    Rincian margin hub / kg
                  </h2>
                  {isNegativeMargin ? (
                    <Badge
                      uppercase
                      variant="outline"
                      className="bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-primary)] shrink-0"
                    >
                      NEGATIF
                    </Badge>
                  ) : (
                    <Badge
                      uppercase
                      className="text-[10px] font-bold shrink-0"
                    >
                      POSITIF
                    </Badge>
                  )}
                </div>

                <dl className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">
                      Harga jual (setelah diskon)
                    </dt>
                    <dd className="font-medium text-[var(--text-primary)] tabular-nums">
                      {formatRupiah(batch.recommended_price_per_kg)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">
                      Harga dasar petani (dilindungi)
                    </dt>
                    <dd className="font-medium text-[var(--text-primary)] tabular-nums">
                      − {formatRupiah(batch.floor_price_per_kg)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">
                      Biaya logistik &amp; penyimpanan
                    </dt>
                    <dd className="font-medium text-[var(--text-primary)] tabular-nums">
                      −{' '}
                      {formatRupiah(
                        batch.estimated_logistics_and_storage_cost_per_kg
                      )}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1 font-bold text-[var(--text-primary)]">
                    <dt>Margin hub</dt>
                    <dd className="tabular-nums">
                      {isNegativeMargin
                        ? `− ${formatRupiah(Math.abs(netMargin))}`
                        : formatRupiah(netMargin)}
                    </dd>
                  </div>
                </dl>

                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  {isNegativeMargin
                    ? 'Petani tetap menerima harga dasar penuh. Selisih negatif ini mengurangi kas kelompok tani (hub dikelola kelompok tani).'
                    : 'Petani tetap menerima harga dasar penuh. Selisih positif ini menjadi tambahan kas kelompok tani (hub dikelola kelompok tani).'}
                </p>
              </section>
            ) : null}

            {/* Kartu Saran AI (border putus-putus) */}
            {aiAdviceMessage ? (
              <section className="rounded-2xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-surface)] p-5 space-y-3">
                <AiBadge />
                <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
                  Saran AI
                </h2>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {aiAdviceMessage}
                </p>
              </section>
            ) : null}

            {/* Riwayat Timbang Ulang bila ada */}
            {!loadingLogs && weightLogs.length > 0 ? (
              <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-2.5">
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Riwayat timbang ulang ({weightLogs.length})
                </h2>
                <div className="space-y-1.5">
                  {weightLogs.slice(0, 3).map((log) => (
                    <p
                      key={`tablet-log-${log.log_id}`}
                      className="text-xs leading-relaxed text-[var(--text-secondary)]"
                    >
                      {SHRINKAGE_REASON_LABELS[log.reason] || log.reason}:{' '}
                      {formatWeight(log.expected_kg)} →{' '}
                      {formatWeight(log.actual_kg)} (susut{' '}
                      {formatWeight(log.shrinkage_kg)})
                    </p>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        </div>

        {/* Baris Aksi Bawah Tablet */}
        <div className="flex items-center justify-between gap-3 pt-1">
          <div>
            {canEditPrice ? (
              <Button
                variant="secondary"
                onClick={() => onOpenUpdatePrice?.(batch)}
                className="rounded-xl px-5"
              >
                Ubah Harga
              </Button>
            ) : canRecordOfflineSale && !hasActiveAdvisory ? (
              <Button
                variant="secondary"
                onClick={() => onOpenOfflineSale?.(batch)}
                className="rounded-xl px-5"
              >
                Catat Penjualan Offline
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={onClose}
                className="rounded-xl px-5"
              >
                Kembali ke Stok
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {hasActiveAdvisory ? (
              <Button
                variant="primary"
                onClick={() => onOpenAdvisory?.(batch)}
                className="rounded-xl px-5"
              >
                Buka Pilihan Advisory
              </Button>
            ) : isPendingAlloc ? (
              <Button
                variant="primary"
                to="/hub/input-setoran?step=3"
                onClick={onClose}
                className="rounded-xl px-5"
              >
                Tinjau Alokasi
              </Button>
            ) : canRecordOfflineSale && canEditPrice ? (
              <Button
                variant="secondary"
                onClick={() => onOpenOfflineSale?.(batch)}
                className="rounded-xl px-5"
              >
                Catat Penjualan Offline
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Modal Desktop (>= lg) — identik tanpa perubahan */}
      <div
        className="hidden lg:flex fixed inset-0 z-40 items-center justify-center bg-[var(--text-primary)]/45 p-4"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-detail-modal-title"
      >
      <div
        className="w-full max-w-2xl max-h-[88vh] rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col overflow-hidden"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-default)] px-6 py-4">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Detail Batch · {batch.farmer_name} ({batch.farmer_phone || '-'})
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <h2
                id="batch-detail-modal-title"
                className="text-lg font-bold text-[var(--text-primary)]"
              >
                {batch.batch_id}
              </h2>
              <Badge uppercase>{batch.status.replace(/_/g, ' ')}</Badge>
              <Badge uppercase variant="outline">
                {maturityLabel} · Grade {batch.grade}
              </Badge>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail batch"
            className="rounded-[var(--radius-md)] border border-[var(--border-default)] p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Isi Scrollable */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Ringkasan Bobot & Stok */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
              Ringkasan Bobot &amp; Stok
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2.5">
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Bobot awal
                </p>
                <p className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                  {formatWeight(batch.weight_kg)}
                </p>
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2.5">
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Stok bebas
                </p>
                <p className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                  {formatWeight(batch.available_kg)}
                </p>
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2.5">
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Total susut
                </p>
                <p className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                  {formatWeight(batch.total_shrinkage_kg)}
                </p>
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2.5">
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Terjual offline
                </p>
                <p className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                  {formatWeight(batch.total_offline_sold_kg)}
                </p>
              </div>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 pt-1 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">Waktu setor</dt>
                <dd className="font-medium text-[var(--text-primary)]">
                  {formatWitaDateTime(batch.intake_time)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">Lokasi saat ini</dt>
                <dd className="font-medium text-[var(--text-primary)]">
                  {String(batch.current_location || '-').replace(/_/g, ' ')}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">Rute alokasi</dt>
                <dd className="font-medium text-[var(--text-primary)]">
                  {batch.storage_route
                    ? batch.storage_route.replace(/_/g, ' ')
                    : 'Belum diputuskan'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">Layak jual s.d.</dt>
                <dd className="font-medium text-[var(--text-primary)]">
                  {batch.sellable_until
                    ? formatWitaDateTime(batch.sellable_until)
                    : '—'}
                </dd>
              </div>
            </dl>
          </section>

          {/* Pemantauan Dua Fase (Null-Safe) */}
          <section className="space-y-2.5 pt-4 border-t border-[var(--border-default)]">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
              Pemantauan Umur Simpan Dua Fase
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Fase 1 */}
              <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[var(--text-primary)]">
                    Fase 1: Di Luar Cold Storage
                  </p>
                  {phase1?.source ? (
                    <Badge variant="outline" className="text-[10px]">
                      {phase1.source === 'STATIC_FALLBACK'
                        ? 'Fallback Statis'
                        : 'BMKG API'}
                    </Badge>
                  ) : null}
                </div>
                {phase1 ? (
                  <dl className="space-y-1 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--text-secondary)]">Suhu ruang</dt>
                      <dd className="font-medium text-[var(--text-primary)]">
                        {formatTemp(phase1.ambient_temp_c)} (lembap{' '}
                        {phase1.humidity_percent}%)
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--text-secondary)]">
                        Durasi di luar
                      </dt>
                      <dd className="font-medium text-[var(--text-primary)]">
                        {formatHours(phase1.hours_outside)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--text-secondary)]">
                        Estimasi sisa pasca fase 1
                      </dt>
                      <dd className="font-medium text-[var(--text-primary)]">
                        {formatHours(
                          phase1.estimated_shelf_life_after_phase_1_hours
                        )}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Tidak berlaku atau belum tercatat untuk batch ini.
                  </p>
                )}
              </div>

              {/* Fase 2 */}
              <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[var(--text-primary)]">
                    Fase 2: Di Cold Storage
                  </p>
                  {phase2?.prediction_method ? (
                    <Badge variant="outline" className="text-[10px]">
                      {phase2.prediction_method}
                    </Badge>
                  ) : null}
                </div>
                {phase2 ? (
                  <dl className="space-y-1 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--text-secondary)]">Mitra</dt>
                      <dd className="font-medium text-[var(--text-primary)] text-right">
                        {phase2.cold_storage_partner}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--text-secondary)]">
                        Suhu fasilitas
                      </dt>
                      <dd className="font-medium text-[var(--text-primary)]">
                        {formatTemp(phase2.storage_temp_c)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--text-secondary)]">
                        Durasi simpan
                      </dt>
                      <dd className="font-medium text-[var(--text-primary)]">
                        {formatHours(phase2.hours_in_storage)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--text-secondary)]">
                        Sisa umur simpan
                      </dt>
                      <dd className="font-medium text-[var(--text-primary)]">
                        {formatHours(phase2.remaining_shelf_life_hours)}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Batch belum masuk ke fasilitas cold storage.
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Harga & Konfirmasi Petani */}
          <section className="space-y-2.5 pt-4 border-t border-[var(--border-default)]">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
              Harga &amp; Konfirmasi Petani
            </h3>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">
                  Biaya produksi + margin
                </dt>
                <dd className="font-medium text-[var(--text-primary)]">
                  {formatRupiah(batch.production_cost_per_kg)} +{' '}
                  {formatRupiah(batch.farmer_margin_per_kg)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">
                  Harga dasar (floor)
                </dt>
                <dd className="font-bold text-[var(--text-primary)]">
                  {formatRupiah(batch.floor_price_per_kg)} / kg
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">
                  Harga jual aktif ({batch.price_source})
                </dt>
                <dd className="font-bold text-[var(--text-primary)]">
                  {formatRupiah(batch.recommended_price_per_kg)} / kg
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">
                  Margin kas hub / kg
                </dt>
                <dd className="font-medium text-[var(--text-primary)]">
                  {formatRupiah(batch.hub_net_margin_per_kg)} / kg
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">
                  Dikonfirmasi petani pada
                </dt>
                <dd className="font-medium text-[var(--text-primary)]">
                  {batch.farmer_price_confirmed_at
                    ? formatWitaDateTime(batch.farmer_price_confirmed_at)
                    : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">
                  Catatan konfirmasi
                </dt>
                <dd className="font-medium text-[var(--text-primary)] text-right">
                  {batch.farmer_price_confirmation_notes || '—'}
                </dd>
              </div>
            </dl>
          </section>

          {/* Jadwal Diskon Flash Sale (jika tidak null) */}
          {schedule && schedule.length > 0 ? (
            <section className="space-y-2.5 pt-4 border-t border-[var(--border-default)]">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                Jadwal Diskon Flash Sale (Disetujui di Muka)
              </h3>
              <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-default)]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[var(--bg-subtle)] border-b border-[var(--border-default)] text-[var(--text-primary)]">
                      <th className="px-3 py-2 font-semibold">Sisa umur ≤</th>
                      <th className="px-3 py-2 font-semibold">Diskon</th>
                      <th className="px-3 py-2 font-semibold">Harga / kg</th>
                      <th className="px-3 py-2 font-semibold">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {schedule.map((tier) => (
                      <tr key={tier.max_hours} className="bg-[var(--bg-surface)]">
                        <td className="px-3 py-2">{tier.max_hours} jam</td>
                        <td className="px-3 py-2">{tier.discount_percent}%</td>
                        <td className="px-3 py-2 font-medium">
                          {formatRupiah(tier.price_per_kg)}
                        </td>
                        <td className="px-3 py-2 text-[var(--text-secondary)]">
                          {tier.is_at_floor_price ? 'Di harga dasar' : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {/* Riwayat Timbang Ulang */}
          <section className="space-y-2.5 pt-4 border-t border-[var(--border-default)]">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
              Riwayat Timbang Ulang
            </h3>
            {loadingLogs ? (
              <p className="text-xs text-[var(--text-secondary)]">
                Memuat riwayat timbang ulang...
              </p>
            ) : weightLogs.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                Belum ada catatan timbang ulang atau penyusutan pada batch ini.
              </p>
            ) : (
              <div className="space-y-2">
                {weightLogs.map((log) => (
                  <div
                    key={log.log_id}
                    className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {SHRINKAGE_REASON_LABELS[log.reason] || log.reason} ·{' '}
                        Susut {formatWeight(log.shrinkage_kg)}
                      </span>
                      <span className="text-[var(--text-secondary)]">
                        {formatWitaDateTime(log.recorded_at)}
                      </span>
                    </div>
                    <p className="text-[var(--text-secondary)]">
                      Tercatat {formatWeight(log.expected_kg)} → Aktual{' '}
                      {formatWeight(log.actual_kg)} · Lokasi:{' '}
                      {String(log.recorded_location || '-').replace(/_/g, ' ')}
                      {log.order_id
                        ? ` · Pesanan ${log.order_id}${
                            log.order_item_id !== null &&
                            log.order_item_id !== undefined
                              ? ` (Item #${log.order_item_id})`
                              : ''
                          }`
                        : ' · Stok bebas'}
                    </p>
                    {log.notes ? (
                      <p className="text-[var(--text-primary)]">{log.notes}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Footer Modal */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-default)] px-6 py-4 bg-[var(--bg-surface)]">
          <div>
            {canRecordOfflineSale ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onOpenOfflineSale(batch)}
              >
                Catat Penjualan Offline
              </Button>
            ) : null}
          </div>
          <Button variant="primary" size="sm" onClick={onClose}>
            Tutup
          </Button>
        </div>
      </div>
    </div>
    </>
  )
}
