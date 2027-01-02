import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check } from 'lucide-react'
import { previewBatchPrice } from '../../../services/api'
import {
  MATURITY_LABELS,
  formatRupiah,
  formatWeight,
  roundHalfUp,
  roundWeight,
} from '../../../utils/formatters'
import Button from '../../ui/Button'
import InfoTooltip from '../../ui/InfoTooltip'

function parseRupiahDigits(rawValue) {
  const digits = String(rawValue ?? '').replace(/\D/g, '')
  if (!digits) {
    return null
  }
  const num = Number(digits)
  return Number.isSafeInteger(num) ? num : null
}

function formatInputNumber(rawValue) {
  const num = parseRupiahDigits(rawValue)
  if (num === null) {
    return ''
  }
  return num.toLocaleString('id-ID')
}

function formatPlainRupiahNumber(amount) {
  const num = Number(amount)
  if (!Number.isFinite(num)) {
    return '0'
  }
  return roundHalfUp(num).toLocaleString('id-ID')
}

function formatPercentId(percentValue) {
  const num = Number(percentValue)
  if (!Number.isFinite(num)) {
    return '0%'
  }
  const rounded = Math.round((num + Number.EPSILON) * 10) / 10
  return `${rounded.toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  })}%`
}

function formatDaysId(days) {
  const num = Number(days)
  if (!Number.isFinite(num)) {
    return '0'
  }
  return num.toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  })
}

function formatDecimal3Id(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) {
    return '0,000'
  }
  return num.toLocaleString('id-ID', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  })
}

function formatSignedRupiah(amount) {
  if (amount === null || amount === undefined) {
    return '—'
  }
  const numeric = Number(amount)
  if (!Number.isFinite(numeric)) {
    return '—'
  }
  const rounded = roundHalfUp(numeric)
  if (rounded > 0) {
    return `+${formatRupiah(rounded)}`
  }
  if (rounded < 0) {
    return formatRupiah(rounded)
  }
  return 'Rp0'
}

function getMarginColorClass(amount) {
  const rounded = roundHalfUp(amount)
  if (rounded > 0) {
    return 'text-[#1E7E34]'
  }
  if (rounded < 0) {
    return 'text-[#AE2D3F]'
  }
  return 'text-[#141A21]'
}

function getShortMaturityLabel(maturityLevel) {
  if (maturityLevel === 'SIAP_EKSPOR') {
    return 'Cukup Matang'
  }
  return MATURITY_LABELS[maturityLevel] || maturityLevel || '-'
}

/**
 * Input angka rupiah dengan prefix "Rp" dan tipografi Chivo Mono.
 */
function RupiahInput({
  id,
  value,
  onChange,
  onBlur,
  placeholder = '0',
  hasError = false,
  highlightTeal = false,
  disabled = false,
}) {
  return (
    <div
      className={[
        'flex items-center h-[42px] rounded-lg border bg-white px-3.5 focus-within:border-[#004E5E] transition-colors',
        hasError
          ? 'border-[#AE2D3F]'
          : highlightTeal
            ? 'border-[#004E5E]'
            : 'border-[#D8DCE2]',
        disabled ? 'opacity-60 bg-[#EFF1F4]/60' : '',
      ].join(' ')}
    >
      <span className="font-mono text-[13.5px] font-medium text-[#141A21] select-none">
        Rp
      </span>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        value={formatInputNumber(value)}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, '')
          onChange(digits)
        }}
        onBlur={onBlur}
        className="w-full bg-transparent font-mono text-[13.5px] font-medium text-[#141A21] placeholder:text-[#44474B]/50 focus:outline-none"
      />
    </div>
  )
}

/**
 * Langkah 2 Input Setoran: Penentuan Harga per Grade (Berry Slate).
 * 5 Kartu: (1) Harga dasar petani (hard floor), (2) Harga aman minimum,
 * (3) Harga pasar Grade [A/B], (4) Harga final, (5) Hak petani.
 */
export default function Step2HargaGrade({
  grades,
  activeGrade,
  onSelectGrade,
  draftRows,
  pricingByGrade,
  onUpdateGradePricing,
  submitting,
  onBack,
  onContinue,
  showToast,
  handleApiError,
}) {
  const [loadingPreviewGrade, setLoadingPreviewGrade] = useState(null)
  const finalPriceDebounceRef = useRef(null)
  const requestSeqRef = useRef(0)

  const currentPricing = pricingByGrade[activeGrade]
  const prodCost = parseRupiahDigits(currentPricing?.production_cost_per_kg)
  const farmerMargin = parseRupiahDigits(currentPricing?.farmer_margin_per_kg)
  const floorPrice =
    prodCost !== null && farmerMargin !== null ? prodCost + farmerMargin : null
  const finalPrice = parseRupiahDigits(currentPricing?.final_price_per_kg)

  // Daftar baris setoran untuk grade aktif (per baris setoran untuk Kartu 5)
  const rowsForActiveGrade = useMemo(
    () => draftRows.filter((row) => row.grade === activeGrade),
    [draftRows, activeGrade]
  )

  const totalGradeKg = useMemo(
    () =>
      roundWeight(
        rowsForActiveGrade.reduce(
          (sum, row) => sum + roundWeight(row.weight_kg || 0),
          0
        )
      ),
    [rowsForActiveGrade]
  )

  const totalFarmerPayable = useMemo(() => {
    if (floorPrice === null) {
      return null
    }
    return rowsForActiveGrade.reduce(
      (sum, row) => sum + roundHalfUp(roundWeight(row.weight_kg || 0) * floorPrice),
      0
    )
  }, [rowsForActiveGrade, floorPrice])

  // Kematangan per grade ikut dihitung: sangat matang langsung masuk flash sale
  const getMaturityLevelsForGrade = (grade) =>
    Array.from(
      new Set(
        draftRows
          .filter((row) => row.grade === grade)
          .map((row) => row.maturity_level)
          .filter(Boolean)
      )
    ).sort()

  const getPreviewKey = (grade, productionCost, margin) =>
    `${productionCost}|${margin}|${getMaturityLevelsForGrade(grade).join(',')}`

  const getUniqueFarmersForGrade = (grade) => {
    const seen = new Map()
    draftRows
      .filter((row) => row.grade === grade)
      .forEach((row) => {
        const name = String(row.farmer_name || '').trim()
        const phone = String(row.farmer_phone || '').trim()
        const key = `${name.toLowerCase()}__${phone}`
        if (!seen.has(key)) {
          seen.set(key, { key, farmer_name: name, farmer_phone: phone })
        }
      })
    return Array.from(seen.values())
  }

  useEffect(() => {
    return () => {
      if (finalPriceDebounceRef.current) {
        window.clearTimeout(finalPriceDebounceRef.current)
      }
    }
  }, [])

  // Memanggil price-preview tanpa farmer_* (harga aman, margin, jadwal) lalu per petani unik untuk tautan WA (§6.2)
  const runPricePreview = async (
    grade,
    {
      productionCost,
      margin,
      finalPriceOverride = null,
      resetFinalToDefault = false,
    }
  ) => {
    const seq = ++requestSeqRef.current
    setLoadingPreviewGrade(grade)

    try {
      const basePayload = {
        grade,
        production_cost_per_kg: productionCost,
        farmer_margin_per_kg: margin,
        maturity_levels: getMaturityLevelsForGrade(grade),
      }
      if (finalPriceOverride !== null && finalPriceOverride !== undefined) {
        basePayload.final_price_per_kg = finalPriceOverride
      }

      const basePreview = await previewBatchPrice(basePayload)
      if (seq !== requestSeqRef.current) {
        return
      }

      const effectiveFinal = resetFinalToDefault
        ? (basePreview.final_price_per_kg ??
            basePreview.minimum_safe_price_per_kg ??
            basePreview.recommended_price_per_kg)
        : (finalPriceOverride ??
            basePreview.final_price_per_kg ??
            basePreview.minimum_safe_price_per_kg ??
            basePreview.recommended_price_per_kg)

      // Panggil per petani unik di grade terkait agar tautan WA selaras dengan harga terakhir
      const farmers = getUniqueFarmersForGrade(grade)
      const farmerResults = await Promise.all(
        farmers.map(async (farmer) => {
          const res = await previewBatchPrice({
            grade,
            production_cost_per_kg: productionCost,
            farmer_margin_per_kg: margin,
            final_price_per_kg: effectiveFinal,
            maturity_levels: getMaturityLevelsForGrade(grade),
            farmer_name: farmer.farmer_name,
            farmer_phone: farmer.farmer_phone,
          })
          return {
            key: farmer.key,
            farmer_name: farmer.farmer_name,
            farmer_phone: farmer.farmer_phone,
            draft_message: res.farmer_whatsapp_draft_message,
            whatsapp_url: res.farmer_whatsapp_url,
          }
        })
      )

      if (seq !== requestSeqRef.current) {
        return
      }

      onUpdateGradePricing(grade, (prev) => ({
        ...prev,
        preview: basePreview,
        previewFloorKey: getPreviewKey(grade, productionCost, margin),
        final_price_per_kg: String(effectiveFinal),
        farmerPreviews: farmerResults,
      }))
    } catch (error) {
      handleApiError(error)
    } finally {
      if (seq === requestSeqRef.current) {
        setLoadingPreviewGrade(null)
      }
    }
  }

  const handleCalculatePreview = () => {
    if (!prodCost || prodCost <= 0 || !farmerMargin || farmerMargin <= 0) {
      showToast(
        'Biaya produksi dan margin petani per kg harus berupa angka bulat lebih dari 0.',
        'error'
      )
      return
    }
    runPricePreview(activeGrade, {
      productionCost: prodCost,
      margin: farmerMargin,
      resetFinalToDefault: true,
    })
  }

  const handleFloorFieldChange = (field, rawDigits) => {
    if (finalPriceDebounceRef.current) {
      window.clearTimeout(finalPriceDebounceRef.current)
    }
    onUpdateGradePricing(activeGrade, (prev) => ({
      ...prev,
      [field]: rawDigits,
    }))
  }

  const handleFinalPriceChange = (rawDigits) => {
    if (finalPriceDebounceRef.current) {
      window.clearTimeout(finalPriceDebounceRef.current)
    }

    onUpdateGradePricing(activeGrade, (prev) => ({
      ...prev,
      final_price_per_kg: rawDigits,
    }))

    const nextFinal = parseRupiahDigits(rawDigits)
    const isFloorSynced =
      currentPricing?.preview &&
      currentPricing?.previewFloorKey ===
        getPreviewKey(activeGrade, prodCost, farmerMargin)

    if (
      isFloorSynced &&
      floorPrice !== null &&
      nextFinal !== null &&
      nextFinal >= floorPrice
    ) {
      const targetGrade = activeGrade
      const targetProd = prodCost
      const targetMargin = farmerMargin
      finalPriceDebounceRef.current = window.setTimeout(() => {
        runPricePreview(targetGrade, {
          productionCost: targetProd,
          margin: targetMargin,
          finalPriceOverride: nextFinal,
          resetFinalToDefault: false,
        })
      }, 300)
    }
  }

  const handleFinalPriceBlur = () => {
    if (
      floorPrice !== null &&
      finalPrice !== null &&
      finalPrice < floorPrice
    ) {
      showToast(
        `Harga jual tidak boleh di bawah harga dasar petani (${formatRupiah(floorPrice)}).`,
        'error'
      )
    }
  }

  const getGradeValidationIssue = (grade) => {
    const g = pricingByGrade[grade]
    if (!g) {
      return `Lengkapi data harga untuk Grade ${grade}.`
    }
    const pCost = parseRupiahDigits(g.production_cost_per_kg)
    const fMargin = parseRupiahDigits(g.farmer_margin_per_kg)
    const fPrice = parseRupiahDigits(g.final_price_per_kg)
    if (!pCost || pCost <= 0 || !fMargin || fMargin <= 0) {
      return `Lengkapi biaya produksi dan margin petani untuk Grade ${grade}.`
    }
    if (!g.preview) {
      return `Hitung harga aman terlebih dahulu untuk Grade ${grade}.`
    }
    if (g.previewFloorKey !== getPreviewKey(grade, pCost, fMargin)) {
      return `Biaya, margin, atau kematangan Grade ${grade} berubah — hitung ulang harga aman terlebih dahulu.`
    }
    if (!fPrice || fPrice <= 0) {
      return `Masukkan harga jual per kg yang valid untuk Grade ${grade}.`
    }
    const gFloor = pCost + fMargin
    if (fPrice < gFloor) {
      return `Harga final Grade ${grade} tidak boleh di bawah harga dasar petani (${formatRupiah(gFloor)}).`
    }
    return null
  }

  const isGradeReady = (grade) => getGradeValidationIssue(grade) === null
  const allGradesReady = grades.length > 0 && grades.every(isGradeReady)

  const isActivePreviewStale =
    Boolean(currentPricing?.preview) &&
    currentPricing?.previewFloorKey !==
      getPreviewKey(activeGrade, prodCost, farmerMargin)

  const isFinalBelowFloor =
    floorPrice !== null && finalPrice !== null && finalPrice < floorPrice

  const activePreview = currentPricing?.preview || null
  const activeFarmerPreviews = useMemo(
    () => (Array.isArray(currentPricing?.farmerPreviews) ? currentPricing.farmerPreviews : []),
    [currentPricing]
  )

  const farmerPreviewByKey = useMemo(() => {
    const map = new Map()
    activeFarmerPreviews.forEach((fp) => {
      map.set(fp.key, fp)
    })
    return map
  }, [activeFarmerPreviews])

  // Turunan data Kartu 2, 3, dan 4 dari respons price-preview terbaru
  const minimumSafePrice = activePreview
    ? (activePreview.minimum_safe_price_per_kg ??
        activePreview.recommended_price_per_kg)
    : null
  const marketRefPrice = activePreview?.market_reference_price_per_kg ?? null
  const marketDiff =
    marketRefPrice !== null && minimumSafePrice !== null
      ? marketRefPrice - minimumSafePrice
      : null

  const breakdown = activePreview?.breakdown || null
  const pPremium = Number(breakdown?.p_premium ?? 0)
  const pSusut = Number(breakdown?.p_susut ?? 0)
  const pFlash =
    breakdown?.p_flash !== undefined && breakdown?.p_flash !== null
      ? Number(breakdown.p_flash)
      : Math.max(0, 1 - pPremium - pSusut)
  const soldShare = Math.max(0, pPremium + pFlash)
  const hasSusutHistory =
    Array.isArray(breakdown?.susut_share_history) &&
    breakdown.susut_share_history.length > 0

  const cLogistik = Number(breakdown?.c_logistik_per_kg ?? 0)
  const cOperasional = Number(breakdown?.c_operasional_per_kg ?? 0)
  const cColdStorage = Number(breakdown?.c_cold_storage_per_kg ?? 0)
  const avgStorageDays = Number(breakdown?.average_storage_days ?? 1)
  const overheadPerKg = cLogistik + cOperasional + cColdStorage
  const effectiveOverheadPerKg = roundHalfUp(overheadPerKg * soldShare)
  const previewFloorPrice = activePreview?.floor_price_per_kg ?? floorPrice ?? 0
  const requiredReturnPerKg = previewFloorPrice + effectiveOverheadPerKg

  const flashSaleScheduleRaw = useMemo(
    () =>
      Array.isArray(activePreview?.flash_sale_schedule)
        ? activePreview.flash_sale_schedule
        : [],
    [activePreview]
  )
  // Tampilan tabel 2 tier urut turun: ≤ 96 jam (20%) lalu ≤ 48 jam (30%)
  const flashSaleScheduleDesc = useMemo(
    () =>
      [...flashSaleScheduleRaw].sort(
        (a, b) => Number(b.max_hours) - Number(a.max_hours)
      ),
    [flashSaleScheduleRaw]
  )

  const deepestDiscount = useMemo(() => {
    if (flashSaleScheduleRaw.length === 0) {
      return 30
    }
    return Math.max(
      ...flashSaleScheduleRaw.map((tier) => Number(tier.discount_percent || 0))
    )
  }, [flashSaleScheduleRaw])

  const revenueFactor = pPremium + (1 - deepestDiscount / 100) * pFlash
  const breakEvenPrice =
    breakdown?.break_even_price_per_kg ?? minimumSafePrice ?? 0
  const discountSafePrice =
    breakdown?.discount_safe_price_per_kg ??
    roundHalfUp(previewFloorPrice / (1 - deepestDiscount / 100))

  const expectedMarginPerKg = activePreview?.expected_margin_per_kg ?? null
  const worstMarginPerKg = activePreview?.worst_margin_per_kg ?? null
  const totalExpectedMargin =
    expectedMarginPerKg !== null
      ? roundHalfUp(totalGradeKg * expectedMarginPerKg)
      : null
  const totalWorstMargin =
    worstMarginPerKg !== null
      ? roundHalfUp(totalGradeKg * worstMarginPerKg)
      : null

  const isFinalBelowSafe =
    Boolean(activePreview) &&
    !isFinalBelowFloor &&
    finalPrice !== null &&
    minimumSafePrice !== null &&
    finalPrice < minimumSafePrice

  const isFinalAtOrAboveSafe =
    Boolean(activePreview) &&
    !isFinalBelowFloor &&
    finalPrice !== null &&
    minimumSafePrice !== null &&
    finalPrice >= minimumSafePrice

  const backendWarnings = useMemo(() => {
    if (!activePreview || isFinalBelowFloor) {
      return []
    }
    return Array.isArray(activePreview.warnings) ? activePreview.warnings : []
  }, [activePreview, isFinalBelowFloor])

  // Bila harga final baru saja diturunkan di bawah harga aman (sebelum debounce selesai),
  // pastikan peringatan langsung tampil tanpa jeda
  const displayedWarnings = useMemo(() => {
    if (!activePreview || isFinalBelowFloor) {
      return []
    }
    if (isFinalBelowSafe) {
      const hasBelowSafeMsg = backendWarnings.some((msg) =>
        msg.toLowerCase().includes('harga final')
      )
      if (!hasBelowSafeMsg && finalPrice !== null && minimumSafePrice !== null) {
        return [
          ...backendWarnings,
          `Harga final ${formatRupiah(
            finalPrice
          )} di bawah harga aman minimum ${formatRupiah(
            minimumSafePrice
          )}; hub berpotensi rugi.`,
        ]
      }
      return backendWarnings
    }
    // Ketika final >= minimumSafePrice, saring pesan lama "harga final" bila debounce belum selesai,
    // tetapi tetap pertahankan peringatan pasar (is_feasible: false)
    return backendWarnings.filter(
      (msg) => !msg.toLowerCase().includes('harga final')
    )
  }, [
    activePreview,
    isFinalBelowFloor,
    isFinalBelowSafe,
    backendWarnings,
    finalPrice,
    minimumSafePrice,
  ])

  const isActiveGradeReady = isGradeReady(activeGrade)
  const activeGradeIssue = getGradeValidationIssue(activeGrade)
  const otherUnreadyGrades = grades.filter(
    (grade) => grade !== activeGrade && !isGradeReady(grade)
  )
  const nextUnreadyGrade = otherUnreadyGrades[0] || null

  const continueHelperMessage = (() => {
    if (allGradesReady) {
      return 'Saat "Lanjutkan" ditekan, setoran tersimpan dan sistem mulai menganalisis alokasi.'
    }
    if (activeGradeIssue && otherUnreadyGrades.length > 0) {
      const othersLabel = otherUnreadyGrades
        .map((g) => `Grade ${g}`)
        .join(', ')
      return `${activeGradeIssue} (${othersLabel} juga belum selesai.)`
    }
    if (activeGradeIssue) {
      return activeGradeIssue
    }
    if (nextUnreadyGrade) {
      return getGradeValidationIssue(nextUnreadyGrade)
    }
    return 'Saat "Lanjutkan" ditekan, setoran tersimpan dan sistem mulai menganalisis alokasi.'
  })()

  return (
    <div className="space-y-4 md:space-y-5">
      {/* Tab Grade kiri atas: aktif solid Teal #004E5E, tidak aktif putih border #D8DCE2 */}
      <div className="flex flex-wrap items-center gap-2.5">
        {['A', 'B'].map((grade) => {
          const countForGrade = draftRows.filter(
            (row) => row.grade === grade
          ).length
          const isEmptyGrade = countForGrade === 0
          const isActive = !isEmptyGrade && grade === activeGrade
          const isReady = !isEmptyGrade && isGradeReady(grade)
          return (
            <button
              key={grade}
              type="button"
              disabled={isEmptyGrade}
              onClick={() => {
                if (!isEmptyGrade) {
                  onSelectGrade(grade)
                }
              }}
              className={[
                'min-w-[96px] px-4 md:px-5 py-2 rounded-lg text-[13px] inline-flex items-center justify-center gap-1.5 border transition-colors',
                isActive
                  ? 'bg-[#004E5E] text-white border-[#004E5E] font-semibold'
                  : isEmptyGrade
                    ? 'bg-white text-[#44474B]/75 border-[#D8DCE2] font-medium cursor-not-allowed'
                    : 'bg-white text-[#44474B] border-[#D8DCE2] hover:bg-[#EFF1F4] font-medium',
              ].join(' ')}
            >
              <span className="md:hidden">
                {isEmptyGrade ? `Grade ${grade} (0)` : `Grade ${grade}`}
              </span>
              <span className="hidden md:inline">
                {isEmptyGrade
                  ? `Grade ${grade} (0 setoran)`
                  : `Grade ${grade}`}
              </span>
              {isReady ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : null}
            </button>
          )
        })}
      </div>

      {/* Grid 2 Kolom Asimetris di Desktop (>= lg), 5 Kartu Bertumpuk Vertikal di Mobile/Tablet */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-5 items-start">
        {/* KOLOM KIRI (5 kolom): Kartu 1, Kartu 2, & Kartu 3 */}
        <div className="lg:col-span-5 space-y-4 md:space-y-5">
          {/* Kartu 1: 1. Harga dasar petani (hard floor) */}
          <section className="rounded-xl border border-[#D8DCE2] bg-white p-4 md:p-6 space-y-4">
            <div className="flex items-center gap-1.5">
              <h2 className="text-[16px] font-semibold text-[#141A21]">
                1. Harga dasar petani (hard floor)
              </h2>
              <InfoTooltip
                title="Harga Dasar Petani (Hard Floor)"
                content="Batas bawah mutlak pembayaran ke petani (biaya produksi + margin petani). Harga jual dan diskon flash sale tidak pernah boleh turun di bawah batas ini."
              />
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor={`prod-cost-${activeGrade}`}
                  className="block text-[12px] font-medium text-[#44474B]"
                >
                  Biaya produksi / kg
                </label>
                <RupiahInput
                  id={`prod-cost-${activeGrade}`}
                  value={currentPricing?.production_cost_per_kg ?? ''}
                  onChange={(val) =>
                    handleFloorFieldChange('production_cost_per_kg', val)
                  }
                  placeholder="28.000"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={`farmer-margin-${activeGrade}`}
                  className="block text-[12px] font-medium text-[#44474B]"
                >
                  Margin petani / kg
                </label>
                <RupiahInput
                  id={`farmer-margin-${activeGrade}`}
                  value={currentPricing?.farmer_margin_per_kg ?? ''}
                  onChange={(val) =>
                    handleFloorFieldChange('farmer_margin_per_kg', val)
                  }
                  placeholder="7.000"
                />
              </div>
            </div>

            {/* Kotak ringkasan harga dasar (tanpa badge lama) */}
            <div className="rounded-lg border border-[#D8DCE2]/80 bg-[#EFF1F4] p-4 transition-colors duration-300">
              <p className="text-[12px] text-[#44474B]">
                Harga dasar = biaya + margin
              </p>
              <p className="mt-1 text-[22px] md:text-[24px] font-bold text-[#141A21] tracking-tight leading-tight tabular-nums">
                {floorPrice !== null ? (
                  <span
                    key={`floor-${activeGrade}-${floorPrice}`}
                    className="tb-price-value-pulse"
                  >
                    {formatRupiah(floorPrice)} / kg
                  </span>
                ) : (
                  '—'
                )}
              </p>
            </div>

            <Button
              variant="primary"
              fullWidth
              loading={loadingPreviewGrade === activeGrade}
              loadingText="Menghitung..."
              disabled={submitting}
              onClick={handleCalculatePreview}
              className="rounded-lg py-2.5 text-[13.5px] font-medium"
            >
              Hitung Harga Aman
            </Button>

            {isActivePreviewStale ? (
              <p className="tb-price-reveal text-[12px] text-[#78350F] bg-[#FEF3C7] border border-[#E0C68C] rounded-lg px-3 py-2">
                Biaya produksi atau margin berubah. Klik &ldquo;Hitung Harga
                Aman&rdquo; untuk memperbarui harga aman minimum, jadwal flash
                sale, dan margin.
              </p>
            ) : null}
          </section>

          {/* Kartu 2: 2. Harga aman minimum */}
          <section className="rounded-xl border border-[#D8DCE2] bg-white p-4 md:p-6 space-y-4">
            <div className="flex items-center gap-1.5">
              <h2 className="text-[16px] font-semibold text-[#141A21]">
                2. Harga aman minimum
              </h2>
              <InfoTooltip
                title="Harga Aman Minimum"
                content="Titik impas (break-even) agar kas hub tidak rugi setelah memperhitungkan biaya operasional, logistik, porsi diskon flash sale, dan perkiraan susut."
              />
            </div>

            {!activePreview ? (
              <div className="rounded-lg border border-[#D8DCE2]/80 bg-[#EFF1F4] p-4 space-y-1.5">
                <p className="text-[12px] text-[#44474B]">
                  Di bawah harga ini, hub berpotensi rugi
                </p>
                <p className="text-[22px] md:text-[24px] font-bold text-[#141A21] tracking-tight leading-tight">
                  —
                </p>
                <p className="pt-1 text-[12px] leading-relaxed text-[#44474B]">
                  Tekan &ldquo;Hitung Harga Aman&rdquo; untuk menghitung harga
                  aman minimum, perkiraan porsi penjualan, dan rincian biayanya.
                </p>
              </div>
            ) : (
              <div
                key={`safe-card-reveal-${activeGrade}`}
                className="tb-price-reveal space-y-4"
              >
                {/* Banner Teal Harga Aman Minimum */}
                <div className="rounded-lg border border-[#B7DDE6] bg-[#E3F3F7] p-4 transition-colors duration-300">
                  <p className="text-[12px] font-medium text-[#004E5E]">
                    Di bawah harga ini, hub berpotensi rugi
                  </p>
                  <p className="mt-1 text-[22px] md:text-[24px] font-bold text-[#004E5E] tracking-tight leading-tight tabular-nums">
                    <span
                      key={`safe-price-${activeGrade}-${minimumSafePrice}-${currentPricing?.previewFloorKey || ''}`}
                      className="tb-price-value-pulse"
                    >
                      {formatRupiah(minimumSafePrice)} / kg
                    </span>
                  </p>
                </div>

                {/* Blok Perkiraan nasib tiap 1 kg setoran */}
                <div className="space-y-2.5">
                  <p className="text-[12.5px] font-semibold text-[#141A21]">
                    Perkiraan nasib tiap 1 kg setoran
                  </p>

                  {/* Stacked Horizontal Bar 3 Warna */}
                  <div
                    className="h-2.5 w-full rounded-full overflow-hidden flex bg-[#E6E9EE]"
                    role="img"
                    aria-label={`Perkiraan nasib 1 kg setoran: Premium ${formatPercentId(
                      pPremium * 100
                    )}, Flash sale ${formatPercentId(
                      pFlash * 100
                    )}, Susut ${formatPercentId(pSusut * 100)}`}
                  >
                    <div
                      className="h-full bg-[#004E5E] transition-[width] duration-500 ease-out"
                      style={{ width: `${Math.max(0, pPremium * 100)}%` }}
                    />
                    <div
                      className="h-full bg-[#D9A043] transition-[width] duration-500 ease-out"
                      style={{ width: `${Math.max(0, pFlash * 100)}%` }}
                    />
                    <div
                      className="h-full bg-[#BFC5CE] transition-[width] duration-500 ease-out"
                      style={{ width: `${Math.max(0, pSusut * 100)}%` }}
                    />
                  </div>

                  {/* Legend 3 Warna */}
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px] text-[#44474B]">
                    <span>
                      Premium{' '}
                      <strong
                        key={`pct-prem-${activeGrade}-${pPremium}`}
                        className="tb-price-value-pulse font-semibold text-[#141A21]"
                      >
                        {formatPercentId(pPremium * 100)}
                      </strong>
                    </span>
                    <span>
                      Flash sale{' '}
                      <strong
                        key={`pct-flash-${activeGrade}-${pFlash}`}
                        className="tb-price-value-pulse font-semibold text-[#141A21]"
                      >
                        {formatPercentId(pFlash * 100)}
                      </strong>
                    </span>
                    <span>
                      Susut{' '}
                      <strong
                        key={`pct-susut-${activeGrade}-${pSusut}`}
                        className="tb-price-value-pulse font-semibold text-[#141A21]"
                      >
                        {formatPercentId(pSusut * 100)}
                      </strong>
                    </span>
                  </div>

                  <p className="text-[12px] leading-relaxed text-[#44474B]">
                    {hasSusutHistory
                      ? 'Prakiraan dari riwayat penjualan mingguan (saat ini data contoh).'
                      : 'Prakiraan dari riwayat penjualan mingguan dengan porsi susut acuan default (saat ini data contoh).'}
                  </p>
                </div>

                {/* Kotak Rincian Biaya */}
                <div className="border-t border-[#EFF1F4] pt-4 space-y-3">
                  <div className="space-y-2 text-[12.5px]">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[#44474B]">
                        Bayar petani (seluruh setoran)
                      </span>
                      <span
                        key={`pay-farmer-${activeGrade}-${previewFloorPrice}`}
                        className="tb-price-value-pulse font-mono font-medium text-[#141A21] shrink-0"
                      >
                        {formatRupiah(previewFloorPrice)}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[#44474B]">
                        Biaya {formatRupiah(overheadPerKg)} ×{' '}
                        {formatPercentId(soldShare * 100)} yang laku
                      </span>
                      <span
                        key={`overhead-${activeGrade}-${effectiveOverheadPerKg}`}
                        className="tb-price-value-pulse font-mono font-medium text-[#141A21] shrink-0"
                      >
                        {formatRupiah(effectiveOverheadPerKg)}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between gap-3 pt-0.5">
                      <span className="font-semibold text-[#141A21]">
                        Harus kembali per kg setoran
                      </span>
                      <span
                        key={`req-return-${activeGrade}-${requiredReturnPerKg}`}
                        className="tb-price-value-pulse font-mono font-semibold text-[#141A21] shrink-0"
                      >
                        {formatRupiah(requiredReturnPerKg)}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-[12px] leading-relaxed text-[#44474B]">
                    <p>
                      Biaya {formatRupiah(overheadPerKg)} = logistik{' '}
                      {formatPlainRupiahNumber(cLogistik)} + operasional{' '}
                      {formatPlainRupiahNumber(cOperasional)} + cold storage{' '}
                      {formatPlainRupiahNumber(cColdStorage)} (
                      {formatDaysId(avgStorageDays)} hari).
                    </p>
                    <p>
                      Dibagi porsi uang masuk {formatDecimal3Id(revenueFactor)}{' '}
                      (
                      {pPremium > 0 ? 'premium penuh + ' : ''}flash sale diskon{' '}
                      {deepestDiscount}%) ={' '}
                      <strong className="font-semibold text-[#141A21]">
                        {formatRupiah(breakEvenPrice)}
                      </strong>
                      .{' '}
                      {discountSafePrice > breakEvenPrice ? (
                        <>
                          Dinaikkan ke{' '}
                          <strong className="font-semibold text-[#141A21]">
                            {formatRupiah(discountSafePrice)}
                          </strong>{' '}
                          agar diskon {deepestDiscount}% tidak di bawah harga
                          dasar.
                        </>
                      ) : (
                        <>
                          Diskon {deepestDiscount}% dari harga ini tetap di atas
                          harga dasar.
                        </>
                      )}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Kartu 3: 3. Harga pasar Grade [A/B] */}
          <section className="rounded-xl border border-[#D8DCE2] bg-white p-4 md:p-6 space-y-3.5">
            <h2 className="text-[16px] font-semibold text-[#141A21]">
              3. Harga pasar Grade {activeGrade}
            </h2>

            <div className="rounded-lg border border-[#D8DCE2]/80 bg-[#EFF1F4] p-4 space-y-1">
              <p className="text-[22px] md:text-[24px] font-bold text-[#141A21] tracking-tight leading-tight tabular-nums">
                {marketRefPrice !== null ? (
                  <span
                    key={`market-ref-${activeGrade}-${marketRefPrice}`}
                    className="tb-price-value-pulse"
                  >
                    {formatRupiah(marketRefPrice)} / kg
                  </span>
                ) : (
                  '—'
                )}
              </p>

              {marketDiff !== null ? (
                <p
                  key={`market-diff-${activeGrade}-${marketDiff}`}
                  className={[
                    'tb-price-reveal text-[12.5px]',
                    marketDiff < 0
                      ? 'font-medium text-[#AE2D3F]'
                      : 'text-[#44474B]',
                  ].join(' ')}
                >
                  {marketDiff > 0
                    ? `${formatRupiah(marketDiff)} di atas harga aman minimum`
                    : marketDiff < 0
                      ? `${formatRupiah(Math.abs(marketDiff))} di bawah harga aman minimum`
                      : 'Sama dengan harga aman minimum'}
                </p>
              ) : (
                <p className="text-[12px] text-[#44474B]">
                  Hitung harga aman untuk melihat pembanding harga pasar.
                </p>
              )}
            </div>

            <p className="text-[12px] leading-relaxed text-[#44474B]">
              Acuan periode penjualan sebelumnya (data contoh). Pembanding saja,
              bukan batas.
            </p>
          </section>
        </div>

        {/* KOLOM KANAN (7 kolom): Kartu 4 & Kartu 5 */}
        <div className="lg:col-span-7 space-y-4 md:space-y-5">
          {/* Kartu 4: 4. Harga final */}
          <section className="rounded-xl border border-[#D8DCE2] bg-white p-4 md:p-6 space-y-4">
            <div className="flex items-center gap-1.5">
              <h2 className="text-[16px] font-semibold text-[#141A21]">
                4. Harga final
              </h2>
              <InfoTooltip
                title="Harga Final"
                content="Harga jual katalog per kg yang Anda tetapkan (wajib minimal sebesar harga dasar). Perubahan harga ini langsung menghitung ulang jadwal flash sale otomatis dan proyeksi margin kas."
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={`final-price-${activeGrade}`}
                className="block text-[12px] text-[#44474B]"
              >
                Harga jual / kg (tidak boleh di bawah harga dasar{' '}
                {floorPrice !== null ? formatRupiah(floorPrice) : 'Rp0'})
              </label>
              <RupiahInput
                id={`final-price-${activeGrade}`}
                value={currentPricing?.final_price_per_kg ?? ''}
                onChange={handleFinalPriceChange}
                onBlur={handleFinalPriceBlur}
                placeholder="55.000"
                hasError={isFinalBelowFloor}
                highlightTeal={Boolean(activePreview) && !isFinalBelowFloor}
                disabled={!activePreview}
              />
            </div>

            {/* Banner status harga final & peringatan pasar */}
            {isFinalBelowFloor ? (
              <div className="tb-price-reveal rounded-lg border border-[#AE2D3F]/40 bg-[#FDEAE9] px-3.5 py-2.5 flex items-start md:items-center gap-2 text-[12.5px] text-[#AE2D3F]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 md:mt-0" />
                <span>
                  Harga jual tidak boleh di bawah harga dasar petani (
                  {formatRupiah(floorPrice)}).
                </span>
              </div>
            ) : (
              <>
                {isFinalAtOrAboveSafe ? (
                  <div className="tb-price-reveal rounded-lg border border-[#B7DFBE] bg-[#EAF6EC] px-3.5 py-2.5 text-[12.5px] font-medium text-[#1E6B29]">
                    {finalPrice > minimumSafePrice
                      ? 'Aman: di atas harga aman minimum.'
                      : 'Aman: sama dengan harga aman minimum.'}
                  </div>
                ) : null}

                {displayedWarnings.length > 0 ? (
                  <div className="tb-price-reveal rounded-lg border border-[#E0C68C] bg-[#FEF3C7] px-3.5 py-2.5 space-y-1 text-[12.5px] text-[#78350F]">
                    {displayedWarnings.map((warningText, idx) => (
                      <div
                        key={idx}
                        className="flex items-start md:items-center gap-2"
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 md:mt-0 text-[#B45309]" />
                        <span>{warningText}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </>
            )}

            {/* Sub-kolom 2 kolom: Harga flash sale otomatis (kiri) & Margin kas per kg setoran (kanan) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start pt-0.5">
              {/* Sub-kolom Kiri: Harga flash sale otomatis (2 tier) */}
              <div className="space-y-2">
                <p className="text-[12.5px] font-semibold text-[#141A21]">
                  Harga flash sale otomatis
                </p>

                <div className="rounded-lg border border-[#D8DCE2] overflow-hidden">
                  <table className="w-full text-left border-collapse text-[12px] md:text-[12.5px]">
                    <thead>
                      <tr className="bg-[#EFF1F4] text-[#44474B] border-b border-[#D8DCE2]">
                        <th className="px-3 py-2 font-medium whitespace-nowrap">
                          Sisa umur
                        </th>
                        <th className="px-2.5 py-2 font-medium whitespace-nowrap">
                          Diskon
                        </th>
                        <th className="px-3 py-2 font-medium whitespace-nowrap text-right">
                          Harga / kg
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFF1F4]">
                      {flashSaleScheduleDesc.length === 0 ? (
                        <tr>
                          <td
                            colSpan={3}
                            className="px-3 py-5 text-center text-[#44474B]"
                          >
                            Hitung harga aman terlebih dahulu untuk melihat
                            harga flash sale otomatis.
                          </td>
                        </tr>
                      ) : (
                        flashSaleScheduleDesc.map((tier) => (
                          <tr
                            key={tier.max_hours}
                            className="tb-price-reveal bg-white"
                          >
                            <td className="px-3 py-2.5 text-[#141A21] whitespace-nowrap">
                              ≤ {tier.max_hours} jam
                            </td>
                            <td className="px-2.5 py-2.5 font-mono text-[#44474B] whitespace-nowrap">
                              {tier.discount_percent}%
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              <span
                                key={`tier-${tier.max_hours}-${tier.price_per_kg}`}
                                className="tb-price-value-pulse font-mono font-semibold text-[#141A21]"
                              >
                                {formatRupiah(tier.price_per_kg)}
                              </span>
                              {tier.is_at_floor_price ? (
                                <span className="block text-[10.5px] font-normal text-[#44474B]">
                                  (harga dasar)
                                </span>
                              ) : null}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <p className="text-[12px] text-[#44474B]">
                  Tidak pernah di bawah harga dasar.
                </p>
              </div>

              {/* Sub-kolom Kanan: Margin kas per kg setoran */}
              <div className="rounded-lg border border-[#D8DCE2]/80 bg-[#EFF1F4] p-4 space-y-3.5">
                <div className="flex items-center gap-1.5">
                  <p className="text-[12.5px] font-semibold text-[#141A21]">
                    Margin kas per kg setoran
                  </p>
                  <InfoTooltip
                    title="Margin Kas per kg Setoran"
                    content="Proyeksi selisih bersih untuk kas kelompok tani per kg setoran pada kondisi perkiraan maupun skenario terburuk jika seluruh stok laku kena diskon terdalam."
                    iconClassName="w-[14px] h-[14px]"
                  />
                </div>

                {!activePreview || isFinalBelowFloor ? (
                  <div className="space-y-2 text-[12px] text-[#44474B]">
                    <div>
                      <p>Perkiraan</p>
                      <p className="mt-0.5 text-[20px] font-bold text-[#141A21]">
                        —
                      </p>
                    </div>
                    <div>
                      <p>
                        Terburuk: semua yang laku kena diskon {deepestDiscount}%
                      </p>
                      <p className="mt-0.5 text-[20px] font-bold text-[#141A21]">
                        —
                      </p>
                    </div>
                  </div>
                ) : (
                  <div
                    key={`margin-reveal-${activeGrade}`}
                    className="tb-price-reveal space-y-3.5"
                  >
                    <div>
                      <p className="text-[12px] text-[#44474B]">Perkiraan</p>
                      <p
                        className={[
                          'mt-0.5 text-[20px] md:text-[22px] font-bold tracking-tight leading-tight tabular-nums',
                          getMarginColorClass(expectedMarginPerKg),
                        ].join(' ')}
                      >
                        <span
                          key={`exp-margin-${activeGrade}-${expectedMarginPerKg}`}
                          className="tb-price-value-pulse"
                        >
                          {formatSignedRupiah(expectedMarginPerKg)}
                        </span>
                      </p>
                      <p className="mt-0.5 text-[12px] text-[#44474B]">
                        {formatWeight(totalGradeKg)}:{' '}
                        <span
                          key={`exp-total-${activeGrade}-${totalExpectedMargin}`}
                          className="tb-price-value-pulse font-mono"
                        >
                          {formatSignedRupiah(totalExpectedMargin)}
                        </span>
                      </p>
                    </div>

                    <div>
                      <p className="text-[12px] text-[#44474B]">
                        Terburuk: semua yang laku kena diskon {deepestDiscount}%
                      </p>
                      <p
                        className={[
                          'mt-0.5 text-[20px] md:text-[22px] font-bold tracking-tight leading-tight tabular-nums',
                          getMarginColorClass(worstMarginPerKg),
                        ].join(' ')}
                      >
                        <span
                          key={`worst-margin-${activeGrade}-${worstMarginPerKg}`}
                          className="tb-price-value-pulse"
                        >
                          {formatSignedRupiah(worstMarginPerKg)}
                        </span>
                      </p>
                      <p className="mt-0.5 text-[12px] text-[#44474B]">
                        {formatWeight(totalGradeKg)}:{' '}
                        <span
                          key={`worst-total-${activeGrade}-${totalWorstMargin}`}
                          className="tb-price-value-pulse font-mono"
                        >
                          {formatSignedRupiah(totalWorstMargin)}
                        </span>
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Kartu 5: 5. Hak petani */}
          <section className="rounded-xl border border-[#D8DCE2] bg-white p-4 md:p-6 space-y-4">
            <div>
              <h2 className="text-[16px] font-semibold text-[#141A21]">
                5. Hak petani
              </h2>
              <p className="mt-1 text-[12.5px] text-[#44474B]">
                Dibayar harga dasar untuk seluruh kg yang disetor. Susut
                ditanggung kas kelompok.
              </p>
            </div>

            {/* Daftar tiap setoran petani pada Grade aktif */}
            <div className="space-y-2.5">
              {rowsForActiveGrade.map((row) => {
                const farmerName = String(row.farmer_name || '').trim()
                const farmerPhone = String(row.farmer_phone || '').trim()
                const farmerKey = `${farmerName.toLowerCase()}__${farmerPhone}`
                const farmerPreview = farmerPreviewByKey.get(farmerKey)
                const rowKg = roundWeight(row.weight_kg || 0)
                const rowPayable =
                  floorPrice !== null ? roundHalfUp(rowKg * floorPrice) : null
                const waDisabled =
                  isFinalBelowFloor ||
                  isActivePreviewStale ||
                  loadingPreviewGrade === activeGrade ||
                  !farmerPreview?.whatsapp_url

                return (
                  <div
                    key={row.id}
                    className="rounded-xl border border-[#D8DCE2] bg-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-[#141A21] leading-snug truncate">
                        {farmerName}
                      </p>
                      <p className="mt-0.5 text-[12.5px] text-[#44474B]">
                        <span>{formatWeight(rowKg)}</span> ·{' '}
                        <span>{getShortMaturityLabel(row.maturity_level)}</span>{' '}
                        ·{' '}
                        <span>
                          hak{' '}
                          {rowPayable !== null ? (
                            <span
                              key={`row-pay-${row.id}-${rowPayable}`}
                              className="tb-price-value-pulse"
                            >
                              {formatRupiah(rowPayable)}
                            </span>
                          ) : (
                            '—'
                          )}
                        </span>
                      </p>
                    </div>

                    <div className="shrink-0">
                      {waDisabled ? (
                        <button
                          type="button"
                          disabled
                          className="w-full sm:w-auto rounded-lg border border-[#D8DCE2] bg-white px-3.5 py-2 text-[12.5px] font-medium text-[#2E7D32] opacity-50 cursor-not-allowed whitespace-nowrap"
                        >
                          Kirim info via WA
                        </button>
                      ) : (
                        <a
                          href={farmerPreview.whatsapp_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex w-full sm:w-auto items-center justify-center rounded-lg border border-[#D8DCE2] bg-white px-3.5 py-2 text-[12.5px] font-medium text-[#2E7D32] hover:bg-[#F3F8F4] hover:border-[#B7DFBE] transition-colors whitespace-nowrap"
                        >
                          Kirim info via WA
                        </a>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Total hak petani per Grade */}
            <div className="pt-1 flex items-baseline justify-between gap-3 text-[13.5px]">
              <span className="font-semibold text-[#141A21]">
                Total hak petani Grade {activeGrade} (
                {formatWeight(totalGradeKg)})
              </span>
              <span className="font-mono font-bold text-[#141A21] shrink-0 tabular-nums">
                {totalFarmerPayable !== null ? (
                  <span
                    key={`total-pay-${activeGrade}-${totalFarmerPayable}`}
                    className="tb-price-value-pulse"
                  >
                    {formatRupiah(totalFarmerPayable)}
                  </span>
                ) : (
                  '—'
                )}
              </span>
            </div>
          </section>
        </div>
      </div>

      {/* Footer Navigasi Langkah 2 (Inline di Mobile, Tablet & Desktop) */}
      <div className="flex flex-col md:flex-row md:flex-wrap md:items-center justify-between gap-3.5 md:gap-4 pt-1 border-t border-[#D8DCE2]/70 md:pt-4">
        <p className="text-[12.5px] text-[#44474B] leading-relaxed">
          {continueHelperMessage}
          {isActiveGradeReady && nextUnreadyGrade ? (
            <button
              type="button"
              onClick={() => onSelectGrade(nextUnreadyGrade)}
              className="ml-1.5 underline font-semibold text-[#004E5E]"
            >
              Buka tab Grade {nextUnreadyGrade}
            </button>
          ) : null}
        </p>

        <div className="grid grid-cols-2 gap-3 w-full md:w-auto md:flex md:items-center md:ml-auto shrink-0">
          <Button
            variant="secondary"
            disabled={submitting}
            onClick={onBack}
            className="w-full md:w-auto rounded-lg px-5 py-2.5 text-[13.5px] font-medium"
          >
            Kembali
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            loadingText="Menyimpan setoran..."
            disabled={!allGradesReady || submitting}
            onClick={onContinue}
            className="w-full md:w-auto rounded-lg px-6 py-2.5 text-[13.5px] font-medium"
          >
            Lanjutkan
          </Button>
        </div>
      </div>
    </div>
  )
}
