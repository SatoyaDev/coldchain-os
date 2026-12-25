import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { getFarmerStatements, getImpactSummary } from '../../services/api'
import {
  formatRupiah,
  formatWeight,
  formatWitaDate,
} from '../../utils/formatters'
import Badge from '../../components/ui/Badge'
import StatCard from '../../components/ui/StatCard'

function formatPercentNumber(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) {
    return '0'
  }
  return num.toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  })
}

function formatShortBatchId(batchId) {
  return String(batchId || '').replace(/^BATCH-/, '')
}

function getStatementFloorPriceLabel(lines) {
  const validFloors = (Array.isArray(lines) ? lines : [])
    .map((line) => Number(line?.floor_price_per_kg))
    .filter((value) => Number.isFinite(value))

  if (validFloors.length === 0) {
    return '—'
  }

  const minFloor = Math.min(...validFloors)
  const maxFloor = Math.max(...validFloors)

  if (minFloor === maxFloor) {
    return `${formatRupiah(minFloor)} / kg`
  }

  return `${formatRupiah(minFloor)} – ${formatRupiah(maxFloor)} / kg`
}

/**
 * Halaman Pengelola Hub – Kas Kelompok & Dampak (`/hub/dampak`).
 * 100% hanya-baca (BR-27): mencatat kas kelompok tani, dampak susut pangan,
 * perbandingan harga petani, biaya logistik, dan nota hak per petani dari pesanan SELESAI.
 */
export default function HubDampakPage() {
  const { refreshTrigger, handleApiError } = useAppData()

  const [summary, setSummary] = useState(null)
  const [statements, setStatements] = useState([])
  const [pageLoading, setPageLoading] = useState(true)
  const [selectedFarmerName, setSelectedFarmerName] = useState(null)

  useEffect(() => {
    let cancelled = false

    async function loadImpactData() {
      try {
        const [summaryData, statementsData] = await Promise.all([
          getImpactSummary(),
          getFarmerStatements(),
        ])
        if (cancelled) {
          return
        }
        setSummary(summaryData || null)
        setStatements(Array.isArray(statementsData) ? statementsData : [])
      } catch (error) {
        if (!cancelled) {
          handleApiError(error, 'Gagal memuat ringkasan kas kelompok & dampak.')
        }
      } finally {
        if (!cancelled) {
          setPageLoading(false)
        }
      }
    }

    loadImpactData()
    return () => {
      cancelled = true
    }
  }, [handleApiError, refreshTrigger])

  // KPI 1: Kas kelompok tani (mendukung nilai 0 / negatif, null-safe)
  const kasNetRaw = summary?.kas_kelompok_tani?.net
  const hasKasNet =
    kasNetRaw !== null &&
    kasNetRaw !== undefined &&
    Number.isFinite(Number(kasNetRaw))
  const kasNetValue = pageLoading
    ? '...'
    : formatRupiah(hasKasNet ? kasNetRaw : 0)
  const kasSubtext = pageLoading
    ? 'Memuat kas kelompok...'
    : 'Margin hub dari pesanan selesai'

  // KPI 2: Susut pangan terhindar
  const foodLossAvoidedRaw = summary?.food_loss_avoided_kg
  const hasFoodLossAvoided =
    foodLossAvoidedRaw !== null &&
    foodLossAvoidedRaw !== undefined &&
    Number.isFinite(Number(foodLossAvoidedRaw))
  const foodLossAvoidedValue = pageLoading
    ? '...'
    : formatWeight(hasFoodLossAvoided ? foodLossAvoidedRaw : 0)
  const foodLossSubtext = pageLoading
    ? 'Memuat data susut pangan...'
    : `Dibanding baseline susut ${formatPercentNumber(summary?.baseline_food_loss_rate_percent ?? 0)}%`

  // KPI 3: Harga petani vs baseline (nullable saat sold_kg = 0)
  const hasPriceUplift =
    summary?.farmer_price_uplift_percent !== null &&
    summary?.farmer_price_uplift_percent !== undefined
  const upliftNumber = hasPriceUplift
    ? Number(summary.farmer_price_uplift_percent)
    : null
  const farmerPriceUpliftValue = pageLoading
    ? '...'
    : !hasPriceUplift || !Number.isFinite(upliftNumber)
      ? '—'
      : `${upliftNumber > 0 ? '+' : ''}${formatPercentNumber(upliftNumber)}%`

  const hasAvgFarmerPrice =
    summary?.avg_farmer_price_per_kg !== null &&
    summary?.avg_farmer_price_per_kg !== undefined &&
    Number.isFinite(Number(summary.avg_farmer_price_per_kg))
  const farmerPriceSubtext = pageLoading
    ? 'Memuat harga petani...'
    : !hasAvgFarmerPrice
      ? 'Belum ada pesanan selesai'
      : `${formatRupiah(summary.avg_farmer_price_per_kg)} vs ${formatRupiah(summary.baseline_farmer_price_per_kg ?? 0)} / kg`

  // KPI 4: Biaya logistik per kg & penghematan vs perjalanan terpisah (nullable)
  const hasLogisticsCostPerKg =
    summary?.logistics_cost_per_kg !== null &&
    summary?.logistics_cost_per_kg !== undefined &&
    Number.isFinite(Number(summary.logistics_cost_per_kg))
  const logisticsCostValue = pageLoading
    ? '...'
    : !hasLogisticsCostPerKg
      ? '—'
      : formatRupiah(summary.logistics_cost_per_kg)

  const savingsRaw = summary?.savings_vs_separate_trips_percent
  const hasSavingsPercent =
    savingsRaw !== null &&
    savingsRaw !== undefined &&
    Number.isFinite(Number(savingsRaw))
  const savingsPercentDisplay = hasSavingsPercent
    ? `${formatPercentNumber(savingsRaw)}%`
    : '—'

  const logisticsSubtext = pageLoading
    ? 'Memuat biaya logistik...'
    : `Hemat vs terpisah: ${savingsPercentDisplay}`

  const asOfDateLabel = summary?.as_of ? formatWitaDate(summary.as_of) : null

  const mobileFarmerPriceSubtext = pageLoading
    ? 'Memuat...'
    : !hasAvgFarmerPrice
      ? 'belum ada selesai'
      : `${formatRupiah(summary.avg_farmer_price_per_kg)} vs ${formatRupiah(summary.baseline_farmer_price_per_kg ?? 0)} / kg`

  const selectedStatement = useMemo(() => {
    if (!selectedFarmerName) {
      return null
    }
    return (
      statements.find(
        (statement) => statement.farmer_name === selectedFarmerName
      ) || null
    )
  }, [selectedFarmerName, statements])

  const selectedLines = useMemo(
    () =>
      Array.isArray(selectedStatement?.lines) ? selectedStatement.lines : [],
    [selectedStatement]
  )

  return (
    <div>
      {/* Tampilan Mobile (< md): Kas & Dampak + daftar kartu petani */}
      <div className="md:hidden space-y-4">
        <header className="-mx-4 px-4 pb-3 border-b border-[var(--border-default)]">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Kas &amp; Dampak
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Hanya baca · pencatatan
          </p>
        </header>

        <div className="flex flex-wrap items-center gap-2">
          <Badge
            uppercase
            className="border border-[var(--border-default)] text-[var(--text-primary)]"
          >
            HANYA BACA
          </Badge>
          <Badge
            uppercase
            className="border border-[var(--border-default)] text-[var(--text-primary)]"
          >
            ESTIMASI DATA SIMULASI
          </Badge>
        </div>

        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          Hub dikelola kelompok tani. Ini pencatatan, bukan pembayaran atau
          pembagian kas.
        </p>

        {/* Grid 2x2 KPI solid */}
        <section
          aria-label="Ringkasan Kas Kelompok dan Dampak"
          className="grid grid-cols-2 gap-3"
        >
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-1">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Kas kelompok tani
            </p>
            <p className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              {kasNetValue}
            </p>
            <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
              {pageLoading ? 'Memuat...' : 'dari pesanan selesai'}
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-1">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Susut terhindar
            </p>
            <p className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              {foodLossAvoidedValue}
            </p>
            <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
              {pageLoading ? 'Memuat...' : 'vs baseline'}
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-1">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Harga petani vs baseline
            </p>
            <p className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              {farmerPriceUpliftValue}
            </p>
            <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
              {mobileFarmerPriceSubtext}
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-1">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Biaya logistik / kg
            </p>
            <p className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              {logisticsCostValue}
            </p>
            <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
              {pageLoading
                ? 'Memuat...'
                : `hemat vs terpisah: ${savingsPercentDisplay}`}
            </p>
          </div>
        </section>

        {/* Seksi Nota per petani */}
        <section aria-label="Nota per petani" className="space-y-3 pt-1">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Nota per petani
          </h2>

          {pageLoading ? (
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-xs text-[var(--text-secondary)]">
              Memuat daftar nota per petani...
            </div>
          ) : statements.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-1">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Belum ada nota petani tercatat
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Nota petani akan muncul setelah terdapat penjualan online pada
                pesanan berstatus Terselesaikan.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {statements.map((statement) => {
                const lines = Array.isArray(statement.lines)
                  ? statement.lines
                  : []
                const totalSoldKg = lines.reduce(
                  (sum, line) => sum + Number(line?.sold_kg || 0),
                  0
                )

                return (
                  <button
                    key={statement.farmer_name}
                    type="button"
                    onClick={() => setSelectedFarmerName(statement.farmer_name)}
                    className="w-full text-left rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] transition-colors px-4 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <span className="block text-sm font-bold text-[var(--text-primary)] truncate">
                        {statement.farmer_name}
                      </span>
                      <span className="mt-0.5 block text-xs text-[var(--text-secondary)]">
                        {formatWeight(totalSoldKg)} terjual
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-sm font-bold text-[var(--text-primary)]">
                        {formatRupiah(statement.farmer_payable_amount ?? 0)}
                      </span>
                      <ChevronRight
                        className="w-4 h-4 text-[var(--text-secondary)]"
                        aria-hidden="true"
                      />
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* Sub-layar Penuh Nota Petani Mobile (< md) */}
      {selectedStatement ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Nota ${selectedStatement.farmer_name}`}
          className="fixed inset-0 z-40 bg-[var(--bg-surface)] flex flex-col md:hidden"
        >
          <header className="border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setSelectedFarmerName(null)}
              aria-label="Kembali ke Kas dan Dampak"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0 leading-tight">
              <h2 className="text-base font-bold tracking-tight text-[var(--text-primary)] truncate">
                Nota: {selectedStatement.farmer_name}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)] truncate">
                {asOfDateLabel
                  ? `Periode s.d. ${asOfDateLabel} · hanya baca`
                  : 'Hanya baca'}
              </p>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                uppercase
                className="border border-[var(--border-default)] text-[var(--text-primary)]"
              >
                PENCATATAN
              </Badge>
              <Badge
                uppercase
                className="border border-[var(--border-default)] text-[var(--text-primary)]"
              >
                ESTIMASI DATA SIMULASI
              </Badge>
            </div>

            {/* Tabel 3 kolom: Batch, Kg terjual, Subtotal */}
            <div className="overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-subtle)] border-b border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)]">
                    <th className="px-4 py-3">Batch</th>
                    <th className="px-4 py-3">Kg terjual</th>
                    <th className="px-4 py-3">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)]">
                  {selectedLines.length === 0 ? (
                    <tr>
                      <td
                        colSpan={3}
                        className="px-4 py-4 text-xs text-[var(--text-secondary)]"
                      >
                        Belum ada penjualan selesai.
                      </td>
                    </tr>
                  ) : (
                    selectedLines.map((line) => (
                      <tr key={line.batch_id}>
                        <td className="px-4 py-3 font-medium whitespace-nowrap">
                          {formatShortBatchId(line.batch_id)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {formatWeight(line.sold_kg)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {formatRupiah(line.amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Kartu info 1 baris Harga dasar */}
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3.5 flex items-center justify-between gap-3">
              <span className="text-sm text-[var(--text-secondary)]">
                Harga dasar
              </span>
              <span className="text-sm font-bold text-[var(--text-primary)]">
                {getStatementFloorPriceLabel(selectedLines)}
              </span>
            </div>

            {/* Bar sorotan Total hak petani */}
            <div className="rounded-2xl bg-[var(--bg-subtle)] px-4 py-4 flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-[var(--text-primary)]">
                Total hak petani
              </span>
              <span className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                {formatRupiah(selectedStatement.farmer_payable_amount ?? 0)}
              </span>
            </div>

            {/* Catatan kaki muted */}
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Catatan hak petani berdasarkan harga dasar. Pembagian kas
              ditentukan oleh kelompok tani.
            </p>
          </div>
        </div>
      ) : null}

      {/* Tampilan Tablet (md sampai < lg): 2x2 KPI + 2 kolom Nota per petani */}
      <div className="hidden md:block lg:hidden space-y-5">
        {/* Header Halaman 1 baris + paragraf penjelas */}
        <header className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                Pengelola Hub
              </p>
              <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                Kas Kelompok &amp; Dampak
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0 pb-0.5">
              <Badge uppercase>HANYA BACA</Badge>
              <Badge uppercase>ESTIMASI BERDASARKAN DATA SIMULASI</Badge>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            Hub dikelola kelompok tani. Halaman ini hanya mencatat hak tiap
            petani dan dampak dari pesanan yang sudah Terselesaikan; bukan fitur
            pembayaran atau pembagian kas.
          </p>
        </header>

        {/* 4 Kartu KPI dalam grid 2x2 */}
        <section
          aria-label="Ringkasan Kas Kelompok dan Dampak"
          className="grid grid-cols-2 gap-4"
        >
          <StatCard
            label="Kas kelompok tani"
            value={kasNetValue}
            subtext={
              pageLoading
                ? 'Memuat kas kelompok...'
                : 'Setelah hak petani & logistik'
            }
            className="rounded-2xl"
          />
          <StatCard
            label="Susut pangan terhindar"
            value={foodLossAvoidedValue}
            subtext={foodLossSubtext}
            className="rounded-2xl"
          />
          <StatCard
            label="Harga petani vs baseline"
            value={farmerPriceUpliftValue}
            subtext={farmerPriceSubtext}
            className="rounded-2xl"
          />
          <StatCard
            label="Biaya logistik per kg"
            value={logisticsCostValue}
            subtext={logisticsSubtext}
            className="rounded-2xl"
          />
        </section>

        {/* Bagian Nota per Petani — grid 2 kolom */}
        <section aria-label="Nota per petani" className="space-y-4">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Nota per petani
          </h2>

          {pageLoading ? (
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-sm text-[var(--text-secondary)]">
              Memuat daftar nota per petani...
            </div>
          ) : statements.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-1.5">
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                Belum ada nota petani tercatat
              </h3>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                Nota petani akan muncul secara otomatis setelah terdapat setoran
                batch dan penjualan online pada pesanan berstatus Terselesaikan.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 items-start">
              {statements.map((statement) => {
                const lines = Array.isArray(statement.lines)
                  ? statement.lines
                  : []
                const floorPriceLabel = getStatementFloorPriceLabel(lines)

                return (
                  <article
                    key={`tablet-statement-${statement.farmer_name}`}
                    className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3.5"
                  >
                    <div>
                      <h3 className="text-base font-bold text-[var(--text-primary)]">
                        Nota: {statement.farmer_name}
                      </h3>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        {asOfDateLabel
                          ? `Periode s.d. ${asOfDateLabel} · harga dasar ${floorPriceLabel}`
                          : `Harga dasar ${floorPriceLabel}`}
                      </p>
                    </div>

                    {/* Tabel ringkas 3 kolom: Batch, Kg terjual, Subtotal */}
                    <div className="overflow-hidden rounded-xl border border-[var(--border-default)]">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-[var(--bg-subtle)] border-b border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)]">
                            <th className="px-3.5 py-2.5">Batch</th>
                            <th className="px-3.5 py-2.5">Kg terjual</th>
                            <th className="px-3.5 py-2.5">Subtotal</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-default)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)]">
                          {lines.length === 0 ? (
                            <tr>
                              <td
                                colSpan={3}
                                className="px-3.5 py-3.5 text-xs text-[var(--text-secondary)]"
                              >
                                Belum ada penjualan selesai.
                              </td>
                            </tr>
                          ) : (
                            lines.map((line) => (
                              <tr key={`tablet-line-${line.batch_id}`}>
                                <td className="px-3.5 py-2.5 font-medium whitespace-nowrap">
                                  {formatShortBatchId(line.batch_id)}
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap">
                                  {formatWeight(line.sold_kg)}
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap">
                                  {formatRupiah(line.amount)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Baris highlight subtle Total hak petani */}
                    <div className="rounded-xl bg-[var(--bg-subtle)] px-4 py-3 flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--text-primary)]">
                        Total hak petani
                      </span>
                      <span className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                        {formatRupiah(statement.farmer_payable_amount ?? 0)}
                      </span>
                    </div>

                    {/* Catatan kaki muted */}
                    <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      Pencatatan hak petani berdasarkan harga dasar. Pembagian
                      kas ditentukan kelompok tani.
                    </p>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* Tampilan Desktop (>= lg) — identik tanpa perubahan */}
      <div className="hidden lg:block space-y-7">
      {/* Header Halaman */}
      <header className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Pengelola Hub
            </p>
            <h1 className="mt-0.5 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
              Kas Kelompok &amp; Dampak
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:pb-1">
            <Badge uppercase>HANYA BACA</Badge>
            <Badge uppercase>ESTIMASI BERDASARKAN DATA SIMULASI</Badge>
          </div>
        </div>

        <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
          Hub dikelola kelompok tani. Halaman ini hanya mencatat hak tiap petani
          dan dampak dari pesanan yang sudah Terselesaikan; bukan fitur
          pembayaran atau pembagian kas.
        </p>
      </header>

      {/* 4 KPI StatCard Sejajar */}
      <section
        aria-label="Ringkasan Kas Kelompok dan Dampak"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <StatCard
          label="Kas kelompok tani"
          value={kasNetValue}
          subtext={kasSubtext}
        />
        <StatCard
          label="Susut pangan terhindar"
          value={foodLossAvoidedValue}
          subtext={foodLossSubtext}
        />
        <StatCard
          label="Harga petani vs baseline"
          value={farmerPriceUpliftValue}
          subtext={farmerPriceSubtext}
        />
        <StatCard
          label="Biaya logistik per kg"
          value={logisticsCostValue}
          subtext={logisticsSubtext}
        />
      </section>

      {/* Bagian Nota per Petani */}
      <section aria-label="Nota per petani" className="space-y-4">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">
          Nota per petani
        </h2>

        {pageLoading ? (
          <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
            Memuat daftar nota per petani...
          </div>
        ) : statements.length === 0 ? (
          <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 space-y-1.5">
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              Belum ada nota petani tercatat
            </h3>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Nota petani akan muncul secara otomatis setelah terdapat setoran
              batch dan penjualan online pada pesanan berstatus Terselesaikan.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {statements.map((statement) => {
              const lines = Array.isArray(statement.lines)
                ? statement.lines
                : []

              return (
                <article
                  key={statement.farmer_name}
                  className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4"
                >
                  <div>
                    <h3 className="text-base font-bold text-[var(--text-primary)]">
                      Nota: {statement.farmer_name}
                    </h3>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      {asOfDateLabel
                        ? `Periode s.d. ${asOfDateLabel} · dari pesanan Terselesaikan`
                        : 'Dari pesanan Terselesaikan'}
                    </p>
                  </div>

                  {/* Tabel rincian batch */}
                  <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-default)]">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[var(--bg-subtle)] border-b border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)]">
                          <th className="px-4 py-2.5">Batch</th>
                          <th className="px-4 py-2.5">Kg terjual</th>
                          <th className="px-4 py-2.5">Harga dasar</th>
                          <th className="px-4 py-2.5">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)]">
                        {lines.length === 0 ? (
                          <tr>
                            <td
                              colSpan={4}
                              className="px-4 py-4 text-xs text-[var(--text-secondary)]"
                            >
                              Belum ada penjualan selesai.
                            </td>
                          </tr>
                        ) : (
                          lines.map((line) => (
                            <tr key={line.batch_id}>
                              <td className="px-4 py-3 font-medium whitespace-nowrap">
                                {line.batch_id}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                {formatWeight(line.sold_kg)}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                {formatRupiah(line.floor_price_per_kg)}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                {formatRupiah(line.amount)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Kotak sorotan Total hak petani */}
                  <div className="rounded-lg bg-[var(--bg-subtle)] px-4 py-3 flex items-center justify-between gap-3">
                    <span className="text-sm font-bold text-[var(--text-primary)]">
                      Total hak petani
                    </span>
                    <span className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                      {formatRupiah(statement.farmer_payable_amount ?? 0)}
                    </span>
                  </div>

                  {/* Catatan kaki */}
                  <p className="text-xs text-[var(--text-secondary)]">
                    Pencatatan hak petani berdasarkan harga dasar. Pembagian kas
                    ditentukan kelompok tani.
                  </p>
                </article>
              )
            })}
          </div>
        )}
      </section>
      </div>
    </div>
  )
}
