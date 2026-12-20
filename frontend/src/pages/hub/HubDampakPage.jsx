import { useEffect, useState } from 'react'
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
  const kasNetValue = pageLoading
    ? '...'
    : formatRupiah(summary?.kas_kelompok_tani?.net ?? 0)
  const kasSubtext = pageLoading
    ? 'Memuat kas kelompok...'
    : 'Margin hub dari pesanan selesai'
  const kasPotentialAlert =
    !pageLoading &&
    summary?.kas_per_kg_potential !== null &&
    summary?.kas_per_kg_potential !== undefined
      ? `potensi ${formatRupiah(summary.kas_per_kg_potential)}/kg`
      : null

  // KPI 2: Susut pangan terhindar
  const foodLossAvoidedValue = pageLoading
    ? '...'
    : formatWeight(summary?.food_loss_avoided_kg ?? 0)
  const foodLossSubtext = pageLoading
    ? 'Memuat data susut pangan...'
    : `Dibanding baseline susut ${formatPercentNumber(summary?.baseline_food_loss_rate_percent ?? 0)}% · aktual ${formatPercentNumber(summary?.food_loss_rate_percent ?? 0)}%`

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
    summary?.avg_farmer_price_per_kg !== undefined
  const farmerPriceSubtext = pageLoading
    ? 'Memuat harga petani...'
    : !hasAvgFarmerPrice
      ? 'Belum ada pesanan selesai'
      : `${formatRupiah(summary.avg_farmer_price_per_kg)} vs ${formatRupiah(summary.baseline_farmer_price_per_kg ?? 0)} / kg`

  // KPI 4: Biaya logistik per kg (nullable saat sold_kg = 0)
  const hasLogisticsCostPerKg =
    summary?.logistics_cost_per_kg !== null &&
    summary?.logistics_cost_per_kg !== undefined
  const logisticsCostValue = pageLoading
    ? '...'
    : !hasLogisticsCostPerKg
      ? '—'
      : formatRupiah(summary.logistics_cost_per_kg)

  const hasSavingsPercent =
    summary?.savings_vs_separate_trips_percent !== null &&
    summary?.savings_vs_separate_trips_percent !== undefined
  const logisticsSubtext = pageLoading
    ? 'Memuat biaya logistik...'
    : hasSavingsPercent
      ? `Rata-rata rencana selesai · hemat ${formatPercentNumber(summary.savings_vs_separate_trips_percent)}%`
      : 'Rata-rata rencana selesai'

  const asOfDateLabel = summary?.as_of ? formatWitaDate(summary.as_of) : null

  return (
    <div className="space-y-7">
      {/* Header Halaman */}
      <header className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Pengelola Hub
            </p>
            <h1 className="mt-0.5 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
              Kas Kelompok &amp; Dampak
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:pt-1">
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
          alertText={kasPotentialAlert}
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
                        ? `Per ${asOfDateLabel} · dari pesanan Terselesaikan`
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
                              Belum ada penjualan online pada pesanan
                              Terselesaikan.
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
                  <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-4 py-3.5 flex items-center justify-between gap-3">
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
  )
}
