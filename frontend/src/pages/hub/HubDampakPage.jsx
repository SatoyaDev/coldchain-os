import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { getFarmerStatements, getImpactSummary } from '../../services/api'
import { formatRupiah, formatWeight } from '../../utils/formatters'
import FadeUp from '../../components/ui/FadeUp'
import InfoTooltip from '../../components/ui/InfoTooltip'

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

function getFiniteNumberOrNull(value) {
  if (value === null || value === undefined) {
    return null
  }
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

/**
 * Halaman Pengelola Hub – Kas Kelompok & Dampak (`/hub/dampak`, Berry Slate).
 * 100% hanya-baca (BR-27): mencatat hak petani dari seluruh setoran (harga dasar penuh),
 * rincian kas kelompok secara konservatif (termasuk `farmer_payable_unsold` &
 * `revenue_unrecorded_kg`), dampak susut pangan, perbandingan harga petani, dan biaya logistik.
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
  const kasNetNum = getFiniteNumberOrNull(summary?.kas_kelompok_tani?.net)
  const isKasNegative = kasNetNum !== null && kasNetNum < 0
  const kasNetValue = pageLoading
    ? '...'
    : formatRupiah(kasNetNum !== null ? kasNetNum : 0)
  const kasSubtext = pageLoading
    ? 'Memuat kas kelompok...'
    : 'Setelah hak petani terpakai & logistik'

  // KPI 2: Susut pangan terhindar
  const foodLossAvoidedNum = getFiniteNumberOrNull(
    summary?.food_loss_avoided_kg
  )
  const foodLossAvoidedValue = pageLoading
    ? '...'
    : formatWeight(foodLossAvoidedNum !== null ? foodLossAvoidedNum : 0)
  const foodLossSubtext = pageLoading
    ? 'Memuat data susut pangan...'
    : `Dibanding baseline susut ${formatPercentNumber(summary?.baseline_food_loss_rate_percent ?? 0)}%`

  // KPI 3: Harga petani vs baseline (nullable saat intake_kg = 0)
  const upliftNumber = getFiniteNumberOrNull(
    summary?.farmer_price_uplift_percent
  )
  const farmerPriceUpliftValue = pageLoading
    ? '...'
    : upliftNumber === null
      ? '—'
      : `${upliftNumber > 0 ? '+' : ''}${formatPercentNumber(upliftNumber)}%`

  const avgFarmerPriceNum = getFiniteNumberOrNull(
    summary?.avg_farmer_price_per_kg
  )
  const farmerPriceSubtext = pageLoading
    ? 'Memuat harga petani...'
    : avgFarmerPriceNum === null
      ? 'Belum ada setoran batch'
      : `${formatRupiah(avgFarmerPriceNum)} vs ${formatRupiah(summary?.baseline_farmer_price_per_kg ?? 0)} / kg`

  // KPI 4: Biaya logistik per kg (nullable saat belum ada trip SELESAI)
  const logisticsCostPerKgNum = getFiniteNumberOrNull(
    summary?.logistics_cost_per_kg
  )
  const logisticsCostValue = pageLoading
    ? '...'
    : logisticsCostPerKgNum === null
      ? 'Belum ada trip selesai'
      : formatRupiah(logisticsCostPerKgNum)

  const logisticsSubtext = pageLoading
    ? 'Memuat biaya logistik...'
    : 'Total biaya rencana selesai per kg yang diangkut.'

  // Rincian Kas Kelompok & Hak Petani (BR-27 konservatif)
  const intakeKg = getFiniteNumberOrNull(summary?.intake_kg) ?? 0
  const soldKg = getFiniteNumberOrNull(summary?.sold_kg) ?? 0
  const grossRevenue = getFiniteNumberOrNull(summary?.gross_revenue) ?? 0
  const farmerPayableTotal =
    getFiniteNumberOrNull(summary?.farmer_payable_total) ?? 0
  const farmerPayableUnsold =
    getFiniteNumberOrNull(summary?.farmer_payable_unsold) ?? 0
  const usedFarmerPayable = Math.max(
    0,
    farmerPayableTotal - farmerPayableUnsold
  )
  const grossSurplus =
    getFiniteNumberOrNull(summary?.kas_kelompok_tani?.gross_surplus) ?? 0
  const logisticsCostTotal =
    getFiniteNumberOrNull(summary?.kas_kelompok_tani?.logistics_cost_total) ?? 0
  const kasPerKgPotential = getFiniteNumberOrNull(
    summary?.kas_per_kg_potential
  )
  const revenueUnrecordedKg =
    getFiniteNumberOrNull(summary?.revenue_unrecorded_kg) ?? 0

  return (
    <div className="space-y-5 md:space-y-7">
      {/* Header & Badge Info */}
      <FadeUp>
      <header className="space-y-2 md:space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 md:gap-3">
          <h1 className="font-display font-bold text-[26px] md:text-[30px] lg:text-[34px] leading-[1.15] md:leading-[1.1] tracking-[-0.01em] text-[#141A21]">
            Kas Kelompok &amp; Dampak
          </h1>

          <div className="flex flex-wrap items-center gap-1.5 md:gap-2 shrink-0">
            <span className="inline-flex items-center rounded-lg border border-[#E2E8F0] bg-white px-2.5 md:px-3 py-1 md:py-1.5 text-[11px] md:text-xs font-medium text-[#44474B]">
              Hanya baca
            </span>
            <span className="inline-flex items-center rounded-lg border border-[#E2E8F0] bg-white px-2.5 md:px-3 py-1 md:py-1.5 text-[11px] md:text-xs font-medium text-[#44474B]">
              Estimasi berdasarkan data simulasi
            </span>
          </div>
        </div>

        <p className="text-[13px] md:text-sm leading-relaxed text-[#44474B]">
          Hub dikelola kelompok tani. Halaman ini mencatat hak petani dari
          seluruh setoran panen serta kas kelompok secara konservatif dari
          pesanan yang sudah Terselesaikan; bukan fitur pembayaran atau
          pembagian kas.
        </p>
      </header>
      </FadeUp>

      {/* 4 Kartu KPI: 2x2 di Mobile (< md) & Tablet (md:), 4 kolom di Desktop (>= lg) */}
      <FadeUp delay={50}>
      <section
        aria-label="Ringkasan Kas Kelompok dan Dampak"
        className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4"
      >
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-1.5">
            <p className="text-[11.5px] md:text-xs font-medium text-[#44474B]">
              Kas kelompok tani
            </p>
            <InfoTooltip
              title="Kas Kelompok Tani"
              content="Estimasi saldo kas bersih dari pesanan online selesai dikurangi beban hak petani terpakai dan biaya logistik. Halaman ini hanya pencatatan, bukan pembagian kas."
              iconClassName="w-[14px] h-[14px]"
            />
          </div>
          <p
            className={[
              'mt-1.5 md:mt-2 font-display font-bold text-[22px] sm:text-[26px] md:text-[32px] leading-tight tracking-[-0.01em] tabular-nums break-words',
              !pageLoading && isKasNegative
                ? 'text-[#AE2D3F]'
                : 'text-[#0F172A]',
            ].join(' ')}
          >
            {kasNetValue}
          </p>
          <p className="mt-1.5 text-[11.5px] md:text-xs text-[#44474B] leading-snug">
            {kasSubtext}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-1.5">
            <p className="text-[11.5px] md:text-xs font-medium text-[#44474B]">
              Susut pangan terhindar
            </p>
            <InfoTooltip
              title="Susut Pangan Terhindar"
              content="Estimasi volume stroberi yang terselamatkan dari kerusakan dibanding baseline susut pangan tanpa rantai dingin dan prioritas FEFO."
              iconClassName="w-[14px] h-[14px]"
            />
          </div>
          <p className="mt-1.5 md:mt-2 font-display font-bold text-[22px] sm:text-[26px] md:text-[32px] leading-tight tracking-[-0.01em] text-[#004E5E] tabular-nums break-words">
            {foodLossAvoidedValue}
          </p>
          <p className="mt-1.5 text-[11.5px] md:text-xs text-[#44474B] leading-snug">
            {foodLossSubtext}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-5 flex flex-col justify-between">
          <p className="text-[11.5px] md:text-xs font-medium text-[#44474B]">
            Harga petani vs baseline
          </p>
          <p className="mt-1.5 md:mt-2 font-display font-bold text-[22px] sm:text-[26px] md:text-[32px] leading-tight tracking-[-0.01em] text-[#AE2D3F] tabular-nums break-words">
            {farmerPriceUpliftValue}
          </p>
          <p className="mt-1.5 text-[11.5px] md:text-xs text-[#44474B] leading-snug">
            {farmerPriceSubtext}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-5 flex flex-col justify-between">
          <p className="text-[11.5px] md:text-xs font-medium text-[#44474B]">
            Biaya logistik per kg
          </p>
          <p
            className={
              !pageLoading && logisticsCostPerKgNum === null
                ? 'mt-1.5 md:mt-2 font-display font-semibold text-[15px] sm:text-[17px] md:text-[20px] leading-snug text-[#44474B] break-words'
                : 'mt-1.5 md:mt-2 font-display font-bold text-[22px] sm:text-[26px] md:text-[32px] leading-tight tracking-[-0.01em] text-[#0F172A] tabular-nums break-words'
            }
          >
            {logisticsCostValue}
          </p>
          <p className="mt-1.5 text-[11.5px] md:text-xs text-[#44474B] leading-snug">
            {logisticsSubtext}
          </p>
        </div>
      </section>
      </FadeUp>

      {/* Kartu Rincian Kas Kelompok & Hak Petani (BR-27 konservatif) */}
      <FadeUp delay={90}>
      <section
        aria-label="Rincian Kas Kelompok dan Hak Petani"
        className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-6 space-y-4"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <h2 className="font-display font-bold text-[18px] md:text-[20px] leading-snug text-[#141A21]">
              Rincian Kas Kelompok &amp; Hak Petani
            </h2>
            <InfoTooltip
              title="Arus Kas & Hak Petani"
              content="Petani menerima hak harga dasar penuh untuk seluruh kg yang disetor. Porsi stok yang belum terjual dipisahkan agar kas kelompok mencerminkan saldo bersih secara konservatif."
            />
          </div>
          <p className="text-xs md:text-[13px] leading-relaxed text-[#44474B]">
            Hak petani dihitung dari seluruh setoran. Porsi yang masih berupa
            stok aktif dipisahkan agar kas kelompok mencerminkan posisi bersih
            dari stok yang sudah keluar atau terjual.
          </p>
        </div>

        {/* 4 Pos Utama: 1 kolom (< sm), 2 kolom (sm/md), 4 kolom (>= lg) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 md:p-4 space-y-1">
            <p className="text-[11.5px] font-medium text-[#44474B]">
              Pendapatan bruto
            </p>
            <p className="font-mono font-bold text-[17px] md:text-[18px] text-[#141A21] tabular-nums break-words">
              {pageLoading ? '...' : formatRupiah(grossRevenue)}
            </p>
            <p className="text-[11px] text-[#44474B] leading-snug">
              Pesanan online selesai ({formatWeight(soldKg)})
            </p>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 md:p-4 space-y-1">
            <p className="text-[11.5px] font-medium text-[#44474B]">
              Total hak petani
            </p>
            <p className="font-mono font-bold text-[17px] md:text-[18px] text-[#141A21] tabular-nums break-words">
              {pageLoading ? '...' : formatRupiah(farmerPayableTotal)}
            </p>
            <p className="text-[11px] text-[#44474B] leading-snug">
              Seluruh setoran ({formatWeight(intakeKg)})
            </p>
          </div>

          <div className="rounded-xl border border-[#B7DDE6] bg-[#F2FAFC] p-3.5 md:p-4 space-y-1">
            <p className="text-[11.5px] font-medium text-[#004E5E]">
              Hak petani (masih berupa stok)
            </p>
            <p className="font-mono font-bold text-[17px] md:text-[18px] text-[#004E5E] tabular-nums break-words">
              {pageLoading ? '...' : formatRupiah(farmerPayableUnsold)}
            </p>
            <p className="text-[11px] text-[#44474B] leading-snug">
              Belum jadi beban kas karena stok masih aktif
            </p>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 md:p-4 space-y-1">
            <p className="text-[11.5px] font-medium text-[#44474B]">
              Beban hak petani terpakai
            </p>
            <p className="font-mono font-bold text-[17px] md:text-[18px] text-[#141A21] tabular-nums break-words">
              {pageLoading ? '...' : formatRupiah(usedFarmerPayable)}
            </p>
            <p className="text-[11px] text-[#44474B] leading-snug">
              Terjual online, susut, offline/ekspor, &amp; kedaluwarsa
            </p>
          </div>
        </div>

        {/* Strip Surplus Bruto, Biaya Logistik, dan Kas Bersih */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-3 md:px-4 md:py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0]">
          <div className="pt-0 sm:pr-3">
            <p className="text-[11.5px] text-[#44474B]">Surplus bruto</p>
            <p
              className={[
                'mt-0.5 font-mono font-semibold text-[15px] md:text-[16px] tabular-nums',
                !pageLoading && grossSurplus < 0
                  ? 'text-[#AE2D3F]'
                  : 'text-[#141A21]',
              ].join(' ')}
            >
              {pageLoading ? '...' : formatRupiah(grossSurplus)}
            </p>
            <p className="text-[11px] text-[#44474B]">
              Pendapatan bruto − hak petani terpakai
            </p>
          </div>

          <div className="pt-3 sm:pt-0 sm:px-3">
            <p className="text-[11.5px] text-[#44474B]">
              Biaya logistik trip selesai
            </p>
            <p className="mt-0.5 font-mono font-semibold text-[15px] md:text-[16px] text-[#141A21] tabular-nums">
              {pageLoading ? '...' : formatRupiah(logisticsCostTotal)}
            </p>
            <p className="text-[11px] text-[#44474B]">
              Ditanggung kas kelompok tani
            </p>
          </div>

          <div className="pt-3 sm:pt-0 sm:pl-3">
            <p className="text-[11.5px] text-[#44474B]">Kas kelompok bersih</p>
            <p
              className={[
                'mt-0.5 font-mono font-bold text-[15px] md:text-[16px] tabular-nums',
                !pageLoading && isKasNegative
                  ? 'text-[#AE2D3F]'
                  : 'text-[#141A21]',
              ].join(' ')}
            >
              {kasNetValue}
            </p>
            <p className="text-[11px] text-[#44474B]">
              {!pageLoading && kasPerKgPotential !== null
                ? `Potensi ${formatRupiah(kasPerKgPotential)} / kg terjual`
                : 'Surplus bruto − biaya logistik'}
            </p>
          </div>
        </div>

        {/* Banner Kas Konservatif bila ada volume offline / ekspor belum tercatat pendapatannya */}
        {!pageLoading && revenueUnrecordedKg > 0 ? (
          <div
            role="note"
            className="rounded-xl border border-[#E0C68C] bg-[#FEF3C7] px-3.5 py-3 flex items-start gap-2.5 text-[12px] md:text-[12.5px] text-[#78350F] leading-relaxed"
          >
            <AlertTriangle
              aria-hidden="true"
              className="w-4 h-4 shrink-0 text-[#B45309] mt-0.5"
            />
            <span>
              Perhitungan kas bersifat konservatif: terdapat{' '}
              <strong className="font-semibold">
                {formatWeight(revenueUnrecordedKg)}
              </strong>{' '}
              penjualan offline dan/atau serah ekspor yang nilai pendapatannya
              belum dicatat di sistem, sedangkan hak petaninya sudah masuk beban
              terpakai.
            </span>
          </div>
        ) : null}
      </section>
      </FadeUp>

      {/* Bagian Nota per petani */}
      <FadeUp delay={120}>
      <section aria-label="Nota per petani" className="space-y-3.5 md:space-y-4">
        <h2 className="font-display font-bold text-[20px] md:text-[22px] leading-snug text-[#141A21]">
          Nota per petani
        </h2>

        {pageLoading ? (
          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 md:p-6 text-sm text-[#44474B]">
            Memuat daftar nota per petani...
          </div>
        ) : statements.length === 0 ? (
          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 md:p-6 space-y-1.5">
            <h3 className="font-display font-semibold text-lg text-[#141A21]">
              Belum ada nota petani tercatat
            </h3>
            <p className="text-sm text-[#44474B] leading-relaxed">
              Nota petani akan muncul secara otomatis setelah terdapat setoran
              batch panen yang tercatat di hub.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-5 items-start">
            {statements.map((statement) => {
              const lines = Array.isArray(statement.lines)
                ? statement.lines
                : []
              const stmtIntakeKg =
                getFiniteNumberOrNull(statement.intake_kg) ?? 0
              const stmtSoldKg = getFiniteNumberOrNull(statement.sold_kg) ?? 0
              const stmtShrinkKg =
                getFiniteNumberOrNull(statement.total_shrinkage_kg) ?? 0

              return (
                <article
                  key={statement.farmer_name}
                  className="bg-white border border-[#E2E8F0] rounded-2xl p-3.5 sm:p-4 md:p-6 space-y-3.5 md:space-y-4"
                >
                  <div>
                    <h3 className="font-display font-semibold text-[18px] md:text-[20px] leading-snug text-[#141A21]">
                      Nota: {statement.farmer_name}
                    </h3>
                    <p className="mt-0.5 text-xs text-[#44474B]">
                      Seluruh setoran ({formatWeight(stmtIntakeKg)}) · Terjual
                      online {formatWeight(stmtSoldKg)}
                      {stmtShrinkKg > 0
                        ? ` · Susut ${formatWeight(stmtShrinkKg)}`
                        : ''}
                    </p>
                  </div>

                  {/* Tabel rincian batch: 4 kolom muat utuh di Mobile 393px tanpa horizontal scroll */}
                  <div className="rounded-xl border border-[#E2E8F0] overflow-x-auto no-scrollbar">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[#F1F5F9] border-b border-[#E2E8F0] text-[10.5px] sm:text-[11px] md:text-xs font-medium text-[#44474B]">
                          <th className="pl-2.5 pr-1.5 py-2 md:px-4 md:py-2.5 whitespace-nowrap">
                            Batch
                          </th>
                          <th className="px-1.5 py-2 md:px-4 md:py-2.5 whitespace-nowrap">
                            Kg setor
                          </th>
                          <th className="px-1.5 py-2 md:px-4 md:py-2.5 whitespace-nowrap">
                            Harga dasar
                          </th>
                          <th className="pl-1.5 pr-2.5 py-2 md:px-4 md:py-2.5 whitespace-nowrap text-right">
                            Subtotal
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0] bg-white font-mono text-[10.5px] sm:text-[11px] md:text-[13px] tracking-[-0.02em] md:tracking-normal text-[#141A21] tabular-nums">
                        {lines.length === 0 ? (
                          <tr>
                            <td
                              colSpan={4}
                              className="px-3 py-4 md:px-4 font-sans text-xs tracking-normal text-[#44474B]"
                            >
                              Belum ada setoran batch tercatat.
                            </td>
                          </tr>
                        ) : (
                          lines.map((line) => {
                            const lineIntakeKg =
                              getFiniteNumberOrNull(line.intake_kg) ??
                              getFiniteNumberOrNull(line.sold_kg) ??
                              0
                            const lineSoldKg =
                              getFiniteNumberOrNull(line.sold_kg) ?? 0
                            const isUnsold = lineSoldKg <= 0
                            const isFullySold =
                              lineIntakeKg > 0 && lineSoldKg >= lineIntakeKg

                            return (
                              <tr key={line.batch_id}>
                                <td className="pl-2.5 pr-1.5 py-2.5 md:px-4 md:py-3 align-top">
                                  <div className="font-semibold whitespace-nowrap">
                                    {line.batch_id}
                                  </div>
                                  <div className="mt-0.5 font-sans text-[10px] md:text-[11px] tracking-normal flex flex-col items-start gap-0.5 md:flex-row md:flex-wrap md:items-center md:gap-1.5 text-[#44474B]">
                                    {line.grade ? (
                                      <span>Grade {line.grade}</span>
                                    ) : null}
                                    {isUnsold ? (
                                      <span className="inline-flex items-center rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-medium text-[#78350F] whitespace-nowrap">
                                        Belum terjual
                                      </span>
                                    ) : isFullySold ? (
                                      <span className="text-[#1E7E34] font-medium whitespace-nowrap">
                                        Terjual penuh
                                      </span>
                                    ) : (
                                      <span className="text-[#004E5E] font-medium whitespace-nowrap">
                                        Terjual {formatWeight(lineSoldKg)}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-1.5 py-2.5 md:px-4 md:py-3 whitespace-nowrap align-top">
                                  {formatWeight(lineIntakeKg)}
                                </td>
                                <td className="px-1.5 py-2.5 md:px-4 md:py-3 whitespace-nowrap align-top">
                                  {formatRupiah(line.floor_price_per_kg)}
                                </td>
                                <td className="pl-1.5 pr-2.5 py-2.5 md:px-4 md:py-3 whitespace-nowrap text-right font-semibold align-top">
                                  {formatRupiah(line.amount)}
                                </td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Kotak Total hak petani */}
                  <div className="bg-slate-100 border border-slate-200 rounded-xl px-3.5 py-3 md:px-4 md:py-3.5 flex justify-between items-center gap-3">
                    <span className="text-xs md:text-sm font-semibold text-[#141A21]">
                      Total hak petani
                    </span>
                    <span className="font-display font-bold text-[18px] md:text-[22px] leading-tight tracking-tight text-[#141A21] tabular-nums">
                      {formatRupiah(statement.farmer_payable_amount ?? 0)}
                    </span>
                  </div>

                  {/* Catatan kaki */}
                  <p className="text-xs leading-relaxed text-[#44474B]">
                    {statement.note ||
                      'Estimasi berdasarkan data simulasi. Harga dasar dibayar untuk seluruh setoran.'}{' '}
                    Pembagian kas ditentukan kelompok tani.
                  </p>
                </article>
              )
            })}
          </div>
        )}
      </section>
      </FadeUp>
    </div>
  )
}
