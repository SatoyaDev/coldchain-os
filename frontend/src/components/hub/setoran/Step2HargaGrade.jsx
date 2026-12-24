import { useEffect, useMemo, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { previewBatchPrice } from '../../../services/api'
import { formatRupiah } from '../../../utils/formatters'
import AiBadge from '../../ui/AiBadge'
import Badge from '../../ui/Badge'
import Button from '../../ui/Button'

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

function buildBreakdownSummary(preview) {
  if (!preview?.breakdown) {
    return 'Tekan "Hitung Rekomendasi (price-preview)" untuk menghitung rekomendasi harga dari harga pasar acuan dan prakiraan penjualan.'
  }
  const b = preview.breakdown
  const marketRef = formatRupiah(preview.market_reference_price_per_kg)
  const pPremPct = Math.round(Number(b.p_premium || 0) * 100)
  const pFlashPct = Math.round(Number(b.p_flash || 0) * 100)
  const pSusutPct = Math.round(Number(b.p_susut || 0) * 100)
  const cLog = formatRupiah(b.c_logistik_per_kg)
  const cOps = formatRupiah(b.c_operasional_per_kg)
  const escSteps = Number(b.escalation_steps || 0)
  const escSuffix =
    escSteps > 0 && b.adjusted_market_price_per_kg
      ? ` (harga pasar disesuaikan menjadi ${formatRupiah(b.adjusted_market_price_per_kg)})`
      : ''

  return `Dihitung dari harga pasar acuan ${marketRef}, prakiraan penjualan premium ${pPremPct}% (exponential smoothing), flash sale ${pFlashPct}%, susut ${pSusutPct}%, dikurangi biaya logistik ${cLog} dan operasional ${cOps}. Kenaikan bertahap: ${escSteps} langkah${escSuffix}.`
}

function buildMobileBreakdownSummary(preview) {
  if (!preview?.breakdown) {
    return 'Alasan AI: menghitung rekomendasi harga dari harga pasar acuan...'
  }
  const b = preview.breakdown
  const marketRef = formatRupiah(preview.market_reference_price_per_kg)
  const pPremPct = Math.round(Number(b.p_premium || 0) * 100)
  const pFlashPct = Math.round(Number(b.p_flash || 0) * 100)
  const pSusutPct = Math.round(Number(b.p_susut || 0) * 100)

  return `Alasan AI: dari harga acuan ${marketRef}, prakiraan premium ${pPremPct}%, flash sale ${pFlashPct}%, susut ${pSusutPct}%, dikurangi logistik dan operasional.`
}

/**
 * Input angka rupiah monokrom dengan prefix "Rp" menyatu di dalam kotak input.
 */
function RupiahInput({
  id,
  value,
  onChange,
  onBlur,
  placeholder = '0',
  hasError = false,
  disabled = false,
}) {
  return (
    <div
      className={[
        'flex items-center h-[42px] rounded-[var(--radius-md)] border bg-[var(--bg-surface)] px-3 focus-within:border-[var(--text-primary)]',
        hasError
          ? 'border-[var(--border-warning)]'
          : 'border-[var(--border-default)]',
        disabled ? 'opacity-60' : '',
      ].join(' ')}
    >
      <span className="text-sm font-medium text-[var(--text-secondary)] mr-1 select-none">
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
        className="w-full bg-transparent text-sm text-[var(--text-primary)] focus:outline-none"
      />
    </div>
  )
}

/**
 * Langkah 2 Input Setoran: Penentuan Harga per Grade.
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
  mobileSubStep = 1,
  onChangeMobileSubStep,
}) {
  const [loadingPreviewGrade, setLoadingPreviewGrade] = useState(null)
  const [selectedFarmerKeyByGrade, setSelectedFarmerKeyByGrade] = useState({})
  const [isMobileViewport, setIsMobileViewport] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 767px)').matches
  )
  const finalPriceDebounceRef = useRef(null)
  const mobileAutoPreviewTimerRef = useRef(null)
  const runPricePreviewRef = useRef(null)
  const requestSeqRef = useRef(0)

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return undefined
    }
    const mq = window.matchMedia('(max-width: 767px)')
    const onChange = (event) => setIsMobileViewport(event.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const currentPricing = pricingByGrade[activeGrade]
  const prodCost = parseRupiahDigits(currentPricing?.production_cost_per_kg)
  const farmerMargin = parseRupiahDigits(currentPricing?.farmer_margin_per_kg)
  const floorPrice =
    prodCost !== null && farmerMargin !== null ? prodCost + farmerMargin : null
  const finalPrice = parseRupiahDigits(currentPricing?.final_price_per_kg)

  // Daftar petani unik pada grade aktif (untuk panggilan price-preview per petani, §6.2)
  const uniqueFarmersForActiveGrade = useMemo(() => {
    const seen = new Map()
    draftRows
      .filter((row) => row.grade === activeGrade)
      .forEach((row) => {
        const name = String(row.farmer_name || '').trim()
        const phone = String(row.farmer_phone || '').trim()
        const key = `${name.toLowerCase()}__${phone}`
        if (!seen.has(key)) {
          seen.set(key, { key, farmer_name: name, farmer_phone: phone })
        }
      })
    return Array.from(seen.values())
  }, [draftRows, activeGrade])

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
      if (mobileAutoPreviewTimerRef.current) {
        window.clearTimeout(mobileAutoPreviewTimerRef.current)
      }
    }
  }, [])

  // Memanggil price-preview tanpa farmer_* (rekomendasi + jadwal) lalu per petani untuk WA (§6.2)
  const runPricePreview = async (
    grade,
    {
      productionCost,
      margin,
      finalPriceOverride = null,
      resetFinalToRecommended = false,
    }
  ) => {
    const seq = ++requestSeqRef.current
    setLoadingPreviewGrade(grade)

    try {
      const basePayload = {
        grade,
        production_cost_per_kg: productionCost,
        farmer_margin_per_kg: margin,
      }
      if (finalPriceOverride !== null && finalPriceOverride !== undefined) {
        basePayload.final_price_per_kg = finalPriceOverride
      }

      const basePreview = await previewBatchPrice(basePayload)
      if (seq !== requestSeqRef.current) {
        return
      }

      const effectiveFinal = resetFinalToRecommended
        ? basePreview.recommended_price_per_kg
        : (finalPriceOverride ?? basePreview.final_price_per_kg)

      // Panggil per petani unik di grade terkait agar masing-masing punya tautan wa.me sendiri
      const farmers = getUniqueFarmersForGrade(grade)
      const farmerResults = await Promise.all(
        farmers.map(async (farmer) => {
          const res = await previewBatchPrice({
            grade,
            production_cost_per_kg: productionCost,
            farmer_margin_per_kg: margin,
            final_price_per_kg: effectiveFinal,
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
        previewFloorKey: `${productionCost}|${margin}`,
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

  useEffect(() => {
    runPricePreviewRef.current = runPricePreview
  })

  // Auto price-preview khusus mobile saat masuk Langkah 2 / ganti grade / ubah biaya & margin
  useEffect(() => {
    if (!isMobileViewport) {
      return undefined
    }
    if (!prodCost || prodCost <= 0 || !farmerMargin || farmerMargin <= 0) {
      return undefined
    }
    const expectedFloorKey = `${prodCost}|${farmerMargin}`
    if (
      currentPricing?.preview &&
      currentPricing?.previewFloorKey === expectedFloorKey
    ) {
      return undefined
    }

    const delayMs = currentPricing?.preview ? 350 : 50
    mobileAutoPreviewTimerRef.current = window.setTimeout(() => {
      if (runPricePreviewRef.current) {
        runPricePreviewRef.current(activeGrade, {
          productionCost: prodCost,
          margin: farmerMargin,
          resetFinalToRecommended: true,
        })
      }
    }, delayMs)

    return () => {
      if (mobileAutoPreviewTimerRef.current) {
        window.clearTimeout(mobileAutoPreviewTimerRef.current)
      }
    }
  }, [
    isMobileViewport,
    activeGrade,
    prodCost,
    farmerMargin,
    currentPricing?.preview,
    currentPricing?.previewFloorKey,
  ])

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
      resetFinalToRecommended: true,
    })
  }

  const handleFloorFieldChange = (field, rawDigits) => {
    if (finalPriceDebounceRef.current) {
      window.clearTimeout(finalPriceDebounceRef.current)
    }
    onUpdateGradePricing(activeGrade, (prev) => ({
      ...prev,
      [field]: rawDigits,
      // Reset konfirmasi petani jika komponen harga dasar berubah
      confirmed: false,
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
      currentPricing?.previewFloorKey === `${prodCost}|${farmerMargin}`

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
          resetFinalToRecommended: false,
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
      return `Hitung rekomendasi harga terlebih dahulu untuk Grade ${grade}.`
    }
    if (g.previewFloorKey !== `${pCost}|${fMargin}`) {
      return `Biaya produksi atau margin Grade ${grade} berubah — hitung ulang rekomendasi harga terlebih dahulu.`
    }
    if (!fPrice || fPrice <= 0) {
      return `Masukkan harga final per kg yang valid untuk Grade ${grade}.`
    }
    const gFloor = pCost + fMargin
    if (fPrice < gFloor) {
      return `Harga final Grade ${grade} tidak boleh di bawah harga dasar petani (${formatRupiah(gFloor)}).`
    }
    if (g.confirmed !== true) {
      return `Menunggu persetujuan petani untuk Grade ${grade}.`
    }
    return null
  }

  const isGradeReady = (grade) => getGradeValidationIssue(grade) === null

  const allGradesReady = grades.length > 0 && grades.every(isGradeReady)

  const isActivePreviewStale =
    Boolean(currentPricing?.preview) &&
    currentPricing?.previewFloorKey !== `${prodCost}|${farmerMargin}`

  const isFinalBelowFloor =
    floorPrice !== null && finalPrice !== null && finalPrice < floorPrice

  const canConfirmActiveGrade =
    Boolean(currentPricing?.preview) &&
    !isActivePreviewStale &&
    !isFinalBelowFloor &&
    finalPrice !== null &&
    finalPrice > 0

  const activePreview = currentPricing?.preview
  const activeFarmerPreviews = currentPricing?.farmerPreviews || []
  const selectedFarmerKey =
    selectedFarmerKeyByGrade[activeGrade] ||
    activeFarmerPreviews[0]?.key ||
    uniqueFarmersForActiveGrade[0]?.key ||
    ''
  const activeFarmerPreview =
    activeFarmerPreviews.find((f) => f.key === selectedFarmerKey) ||
    activeFarmerPreviews[0] ||
    null

  const warningsList =
    !isFinalBelowFloor && Array.isArray(activePreview?.warnings)
      ? activePreview.warnings
      : []

  const flashSaleSchedule = Array.isArray(activePreview?.flash_sale_schedule)
    ? activePreview.flash_sale_schedule
    : []

  const floorClampedTiers = flashSaleSchedule.filter(
    (tier) => tier.is_at_floor_price
  )
  const isActiveGradeReady = isGradeReady(activeGrade)
  const activeGradeIssue = getGradeValidationIssue(activeGrade)
  const otherUnreadyGrades = grades.filter(
    (grade) => grade !== activeGrade && !isGradeReady(grade)
  )
  const nextUnreadyGrade = otherUnreadyGrades[0] || null

  const continueHelperMessage = (() => {
    if (allGradesReady) {
      const gradeSummary = grades.map((g) => `Grade ${g}`).join(' & ')
      return `Semua harga (${gradeSummary}) sudah disetujui petani. Saat ditekan, setoran tersimpan dan AI mulai menganalisis alokasi.`
    }
    if (activeGradeIssue) {
      if (otherUnreadyGrades.length > 0) {
        const othersLabel = otherUnreadyGrades
          .map((g) => `Grade ${g}`)
          .join(', ')
        return `${activeGradeIssue} (${othersLabel} juga belum selesai.)`
      }
      return activeGradeIssue
    }
    if (nextUnreadyGrade) {
      return getGradeValidationIssue(nextUnreadyGrade)
    }
    return 'Lengkapi data harga dan centang persetujuan petani untuk melanjutkan.'
  })()

  const handleMobileGoTo2b = () => {
    if (!prodCost || prodCost <= 0 || !farmerMargin || farmerMargin <= 0) {
      showToast(
        'Biaya produksi dan margin petani per kg harus berupa angka bulat lebih dari 0.',
        'error'
      )
      return
    }
    if (!activePreview || isActivePreviewStale) {
      runPricePreview(activeGrade, {
        productionCost: prodCost,
        margin: farmerMargin,
        resetFinalToRecommended: true,
      })
      return
    }
    if (onChangeMobileSubStep) {
      onChangeMobileSubStep(2)
    }
  }

  const handleMobileGoTo2c = () => {
    if (isFinalBelowFloor && floorPrice !== null) {
      showToast(
        `Harga jual tidak boleh di bawah harga dasar petani (${formatRupiah(floorPrice)}).`,
        'error'
      )
      return
    }
    if (!finalPrice || finalPrice <= 0) {
      showToast('Masukkan harga final per kg terlebih dahulu.', 'error')
      return
    }
    if (onChangeMobileSubStep) {
      onChangeMobileSubStep(3)
    }
  }

  return (
    <>
      {/* Tampilan Mobile (< md) — 3 Sub-Langkah (2a, 2b, 2c) */}
      <div className="md:hidden space-y-3.5 pb-28">
        {/* Sub-langkah 2a: Harga Dasar & Rekomendasi */}
        {mobileSubStep === 1 ? (
          <>
            <p className="text-xs text-[var(--text-secondary)]">
              Tentukan harga dasar, lihat rekomendasi AI.
            </p>

            {/* Tab Switcher Grade A | Grade B */}
            <div
              className={[
                'grid border border-[var(--border-default)] bg-[var(--bg-surface)]',
                grades.length > 1 ? 'grid-cols-2' : 'grid-cols-1',
              ].join(' ')}
            >
              {grades.map((grade) => {
                const isActive = grade === activeGrade
                const isConfirmed = isGradeReady(grade)
                return (
                  <button
                    key={grade}
                    type="button"
                    onClick={() => onSelectGrade(grade)}
                    className={[
                      'py-2.5 px-3 text-sm inline-flex items-center justify-center gap-1.5 transition-colors',
                      isActive
                        ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-bold shadow-[inset_0_0_0_1.5px_var(--text-primary)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] font-medium',
                    ].join(' ')}
                  >
                    <span>Grade {grade}</span>
                    {isConfirmed ? (
                      <span
                        title="Sudah dikonfirmasi petani"
                        className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                      >
                        <Check className="w-2.5 h-2.5" />
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>

            {/* Kartu 1: Harga dasar petani */}
            <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Harga dasar petani
                </h2>
                <Badge uppercase variant="outline" className="bg-[var(--badge-bg)] shrink-0">
                  HARD FLOOR
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor={`mobile-prod-cost-${activeGrade}`}
                    className="block text-xs text-[var(--text-secondary)]"
                  >
                    Biaya produksi / kg
                  </label>
                  <RupiahInput
                    id={`mobile-prod-cost-${activeGrade}`}
                    value={currentPricing?.production_cost_per_kg ?? ''}
                    onChange={(val) =>
                      handleFloorFieldChange('production_cost_per_kg', val)
                    }
                    placeholder="28.000"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`mobile-farmer-margin-${activeGrade}`}
                    className="block text-xs text-[var(--text-secondary)]"
                  >
                    Margin petani / kg
                  </label>
                  <RupiahInput
                    id={`mobile-farmer-margin-${activeGrade}`}
                    value={currentPricing?.farmer_margin_per_kg ?? ''}
                    onChange={(val) =>
                      handleFloorFieldChange('farmer_margin_per_kg', val)
                    }
                    placeholder="7.000"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3">
                <p className="text-xs text-[var(--text-secondary)]">
                  Harga dasar (biaya + margin)
                </p>
                <p className="mt-0.5 text-xl font-bold tracking-tight text-[var(--text-primary)]">
                  {floorPrice !== null ? `${formatRupiah(floorPrice)} / kg` : '—'}
                </p>
              </div>

              <div>
                <Badge
                  uppercase
                  variant="outline"
                  className="bg-[var(--badge-bg)] text-[10px] tracking-wider"
                >
                  HARGA DASAR PETANI TERLINDUNGI
                </Badge>
              </div>
            </section>

            {/* Kartu 2: Rekomendasi harga (dashed AI) */}
            <section className="rounded-2xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-surface)] p-4 space-y-3.5">
              <AiBadge />

              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Rekomendasi harga
                </h2>
                <Badge uppercase variant="outline" className="bg-[var(--badge-bg)] shrink-0">
                  {loadingPreviewGrade === activeGrade
                    ? 'MENGHITUNG...'
                    : activePreview
                      ? activePreview.is_feasible
                        ? 'FEASIBLE'
                        : 'TIDAK FEASIBLE'
                      : 'BELUM DIHITUNG'}
                </Badge>
              </div>

              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-3 flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-secondary)]">
                  Harga premium
                </span>
                <span className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
                  {activePreview
                    ? `${formatRupiah(activePreview.recommended_price_per_kg)} / kg`
                    : '—'}
                </span>
              </div>

              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {buildMobileBreakdownSummary(activePreview)}
              </p>
            </section>

            {/* Sticky Bottom CTA 2a */}
            <div className="fixed bottom-0 inset-x-0 z-30 md:hidden border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3">
              <Button
                variant="primary"
                fullWidth
                loading={loadingPreviewGrade === activeGrade}
                disabled={
                  submitting ||
                  !prodCost ||
                  prodCost <= 0 ||
                  !farmerMargin ||
                  farmerMargin <= 0
                }
                onClick={handleMobileGoTo2b}
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Lanjut: Harga Final
              </Button>
            </div>
          </>
        ) : null}

        {/* Sub-langkah 2b: Harga Final & Diskon */}
        {mobileSubStep === 2 ? (
          <>
            <p className="text-xs text-[var(--text-secondary)]">
              Anda yang menetapkan harga final.
            </p>

            {/* Kartu 1: Harga final */}
            <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Harga final · Grade {activeGrade}
                </h2>
                <Badge
                  uppercase
                  variant="outline"
                  className="bg-[var(--badge-bg)] text-[10px] shrink-0"
                >
                  PENGELOLA MEMUTUSKAN
                </Badge>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor={`mobile-final-price-${activeGrade}`}
                  className="block text-xs text-[var(--text-secondary)]"
                >
                  Harga final / kg (min.{' '}
                  {floorPrice !== null ? formatRupiah(floorPrice) : 'Rp0'})
                </label>
                <RupiahInput
                  id={`mobile-final-price-${activeGrade}`}
                  value={currentPricing?.final_price_per_kg ?? ''}
                  onChange={handleFinalPriceChange}
                  onBlur={handleFinalPriceBlur}
                  placeholder="55.000"
                  hasError={isFinalBelowFloor}
                  disabled={!activePreview}
                />
              </div>

              {isFinalBelowFloor || warningsList.length > 0 ? (
                <div className="rounded-xl border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-3 py-2.5 space-y-1.5">
                  {isFinalBelowFloor ? (
                    <div className="flex items-center gap-2.5 text-xs text-[var(--text-primary)]">
                      <Badge
                        uppercase
                        variant="outline"
                        className="bg-[var(--bg-surface)] text-[10px] shrink-0"
                      >
                        PERINGATAN
                      </Badge>
                      <span className="leading-snug">
                        Harga jual tidak boleh di bawah harga dasar petani (
                        {formatRupiah(floorPrice)}).
                      </span>
                    </div>
                  ) : (
                    warningsList.map((warningText, idx) => (
                      <div
                        key={idx}
                        className="flex items-center gap-2.5 text-xs text-[var(--text-primary)]"
                      >
                        <Badge
                          uppercase
                          variant="outline"
                          className="bg-[var(--bg-surface)] text-[10px] shrink-0"
                        >
                          PERINGATAN
                        </Badge>
                        <span className="leading-snug">{warningText}</span>
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </section>

            {/* Kartu 2: Jadwal diskon flash sale */}
            <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3">
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Jadwal diskon flash sale
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Disetujui petani di muka; tidak pernah di bawah harga dasar.
                </p>
              </div>

              <div className="overflow-hidden rounded-xl border border-[var(--border-default)]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[var(--bg-subtle)] text-[var(--text-primary)] border-b border-[var(--border-default)]">
                      <th className="px-3 py-2.5 font-bold">Sisa umur</th>
                      <th className="px-3 py-2.5 font-bold">Diskon</th>
                      <th className="px-3 py-2.5 font-bold">Harga / kg</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {flashSaleSchedule.length === 0 ? (
                      <tr>
                        <td
                          colSpan={3}
                          className="px-3 py-4 text-center text-[var(--text-secondary)]"
                        >
                          Menyiapkan jadwal diskon flash sale...
                        </td>
                      </tr>
                    ) : (
                      flashSaleSchedule.map((tier) => (
                        <tr
                          key={tier.max_hours}
                          className="bg-[var(--bg-surface)] text-[var(--text-primary)]"
                        >
                          <td className="px-3 py-2.5">
                            ≤ {tier.max_hours} jam
                          </td>
                          <td className="px-3 py-2.5">
                            {tier.discount_percent}%
                          </td>
                          <td className="px-3 py-2.5 font-medium">
                            {formatRupiah(tier.price_per_kg)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {floorClampedTiers.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {floorClampedTiers.map((tier) => (
                    <Badge
                      key={tier.max_hours}
                      uppercase
                      variant="outline"
                      className="bg-[var(--badge-bg)] text-[10px]"
                    >
                      {`${tier.max_hours} JAM: DI HARGA DASAR`}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </section>

            {/* Sticky Bottom CTA 2b */}
            <div className="fixed bottom-0 inset-x-0 z-30 md:hidden border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3">
              <Button
                variant="primary"
                fullWidth
                disabled={
                  submitting ||
                  isFinalBelowFloor ||
                  !finalPrice ||
                  loadingPreviewGrade === activeGrade
                }
                onClick={handleMobileGoTo2c}
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Lanjut: Persetujuan Petani
              </Button>
            </div>
          </>
        ) : null}

        {/* Sub-langkah 2c: Persetujuan Petani */}
        {mobileSubStep === 3 ? (
          <>
            <p className="text-xs text-[var(--text-secondary)]">
              Harga dan diskon perlu disetujui petani.
            </p>

            <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Persetujuan petani
                </h2>
                <Badge uppercase variant="outline" className="bg-[var(--badge-bg)] shrink-0">
                  WAJIB
                </Badge>
              </div>

              {uniqueFarmersForActiveGrade.length > 1 ? (
                <div className="flex flex-wrap gap-1.5">
                  {uniqueFarmersForActiveGrade.map((farmer) => {
                    const isSelected = farmer.key === selectedFarmerKey
                    return (
                      <button
                        key={farmer.key}
                        type="button"
                        onClick={() =>
                          setSelectedFarmerKeyByGrade((prev) => ({
                            ...prev,
                            [activeGrade]: farmer.key,
                          }))
                        }
                        className={[
                          'rounded-[var(--radius-pill)] px-3 py-1 text-xs font-medium border transition-colors',
                          isSelected
                            ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border-[var(--btn-primary-bg)]'
                            : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-default)]',
                        ].join(' ')}
                      >
                        {farmer.farmer_name}
                      </button>
                    )
                  })}
                </div>
              ) : null}

              <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3 space-y-1">
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Pratinjau pesan WhatsApp
                </p>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {activeFarmerPreview?.draft_message ||
                    'Menyiapkan draf pesan WhatsApp ke petani...'}
                </p>
              </div>

              <Button
                variant="secondary"
                fullWidth
                href={
                  !isFinalBelowFloor && activeFarmerPreview?.whatsapp_url
                    ? activeFarmerPreview.whatsapp_url
                    : undefined
                }
                target="_blank"
                disabled={
                  isFinalBelowFloor || !activeFarmerPreview?.whatsapp_url
                }
                className="rounded-xl py-3 text-sm font-semibold"
              >
                {uniqueFarmersForActiveGrade.length > 1 && activeFarmerPreview
                  ? `Kirim ke ${activeFarmerPreview.farmer_name} via WhatsApp`
                  : 'Kirim ke petani via WhatsApp'}
              </Button>

              <label className="flex items-start gap-2.5 cursor-pointer select-none pt-0.5">
                <input
                  type="checkbox"
                  checked={Boolean(currentPricing?.confirmed)}
                  disabled={!canConfirmActiveGrade}
                  onChange={(event) =>
                    onUpdateGradePricing(activeGrade, (prev) => ({
                      ...prev,
                      confirmed: event.target.checked,
                    }))
                  }
                  className="mt-0.5 h-5 w-5 rounded-md border border-[var(--border-default)] accent-[var(--text-primary)] cursor-pointer disabled:opacity-50 shrink-0"
                />
                <span className="text-xs font-semibold leading-snug text-[var(--text-primary)]">
                  Petani sudah menyetujui harga dan jadwal diskon
                </span>
              </label>

              <div className="space-y-1">
                <label
                  htmlFor={`mobile-confirm-notes-${activeGrade}`}
                  className="block text-xs text-[var(--text-secondary)]"
                >
                  Catatan persetujuan (opsional)
                </label>
                <input
                  id={`mobile-confirm-notes-${activeGrade}`}
                  type="text"
                  value={currentPricing?.confirmation_notes ?? ''}
                  placeholder="Disetujui petani via WA."
                  onChange={(event) =>
                    onUpdateGradePricing(activeGrade, (prev) => ({
                      ...prev,
                      confirmation_notes: event.target.value,
                    }))
                  }
                  className="w-full h-[42px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]"
                />
              </div>
            </section>

            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {continueHelperMessage}
            </p>

            {/* Sticky Bottom CTA 2c */}
            <div className="fixed bottom-0 inset-x-0 z-30 md:hidden border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 space-y-2">
              {!allGradesReady && !(isActiveGradeReady && nextUnreadyGrade) ? (
                <p className="text-[11px] leading-snug text-[var(--text-secondary)] text-center">
                  {continueHelperMessage}
                </p>
              ) : null}
              {isActiveGradeReady && nextUnreadyGrade ? (
                <Button
                  variant="primary"
                  fullWidth
                  disabled={submitting}
                  onClick={() => {
                    onSelectGrade(nextUnreadyGrade)
                    if (onChangeMobileSubStep) {
                      onChangeMobileSubStep(1)
                    }
                  }}
                  className="rounded-xl py-3 text-sm font-semibold"
                >
                  Lanjut ke Grade {nextUnreadyGrade}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  fullWidth
                  loading={submitting}
                  disabled={!allGradesReady || submitting}
                  onClick={onContinue}
                  className="rounded-xl py-3 text-sm font-semibold"
                >
                  Lanjutkan ke Alokasi
                </Button>
              )}
            </div>
          </>
        ) : null}
      </div>

      {/* Tampilan Tablet (md sampai < lg) persis desain Input Setoran 2 tablet */}
      <div className="hidden md:block lg:hidden space-y-4">
        {/* Tab Segmented Lebar Penuh Grade A | Grade B */}
        <div
          className={[
            'grid w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden',
            grades.length > 1 ? 'grid-cols-2' : 'grid-cols-1',
          ].join(' ')}
        >
          {grades.map((grade) => {
            const isActive = grade === activeGrade
            const isConfirmed = isGradeReady(grade)
            return (
              <button
                key={grade}
                type="button"
                onClick={() => onSelectGrade(grade)}
                className={[
                  'px-4 py-2.5 text-sm inline-flex items-center justify-center gap-2 transition-colors border-r last:border-r-0 border-[var(--border-default)]',
                  isActive
                    ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold shadow-[inset_0_0_0_1px_var(--text-primary)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/50',
                ].join(' ')}
              >
                <span>Grade {grade}</span>
                {isConfirmed ? (
                  <span
                    title="Sudah dikonfirmasi petani"
                    className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                  >
                    <Check className="w-2.5 h-2.5" />
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>

        {/* Grid 2 Kolom per Grade */}
        <div className="grid grid-cols-2 gap-4 items-start">
          {/* KOLOM KIRI: Kartu 1 & Kartu 2 */}
          <div className="space-y-4">
            {/* Kartu 1: Harga dasar petani (hard floor) */}
            <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--text-primary)] leading-snug">
                  1. Harga dasar petani (hard floor)
                </h2>
                <Badge uppercase className="shrink-0 text-[10px]">
                  HARGA DASAR
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor={`tablet-prod-cost-${activeGrade}`}
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Biaya produksi / kg
                  </label>
                  <RupiahInput
                    id={`tablet-prod-cost-${activeGrade}`}
                    value={currentPricing?.production_cost_per_kg ?? ''}
                    onChange={(val) =>
                      handleFloorFieldChange('production_cost_per_kg', val)
                    }
                    placeholder="28.000"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`tablet-farmer-margin-${activeGrade}`}
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Margin petani / kg
                  </label>
                  <RupiahInput
                    id={`tablet-farmer-margin-${activeGrade}`}
                    value={currentPricing?.farmer_margin_per_kg ?? ''}
                    onChange={(val) =>
                      handleFloorFieldChange('farmer_margin_per_kg', val)
                    }
                    placeholder="7.000"
                  />
                </div>
              </div>

              {/* Kotak sorotan harga dasar */}
              <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3 space-y-2">
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Harga dasar = biaya + margin
                  </p>
                  <p className="mt-0.5 text-xl font-bold text-[var(--text-primary)] tracking-tight">
                    {floorPrice !== null
                      ? `${formatRupiah(floorPrice)} / kg`
                      : '—'}
                  </p>
                </div>
                <div>
                  <Badge
                    uppercase
                    variant="outline"
                    className="bg-[var(--bg-surface)] text-[10px] tracking-wider"
                  >
                    HARGA DASAR PETANI TERLINDUNGI
                  </Badge>
                </div>
              </div>

              <Button
                variant="primary"
                fullWidth
                loading={loadingPreviewGrade === activeGrade}
                disabled={submitting}
                onClick={handleCalculatePreview}
                className="rounded-xl py-2.5 text-xs font-semibold"
              >
                Hitung Rekomendasi (price-preview)
              </Button>

              {isActivePreviewStale ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  Biaya produksi atau margin berubah. Klik &ldquo;Hitung
                  Rekomendasi (price-preview)&rdquo; untuk memperbarui
                  rekomendasi dan jadwal diskon.
                </p>
              ) : null}
            </section>

            {/* Kartu 2: Rekomendasi harga (dashed + AiBadge) */}
            <section className="rounded-2xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-subtle)]/35 p-4 space-y-3.5">
              <AiBadge />

              <div className="flex items-start justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--text-primary)] leading-snug">
                  2. Rekomendasi harga
                </h2>
                <Badge uppercase className="shrink-0 text-[10px]">
                  {activePreview
                    ? activePreview.is_feasible
                      ? 'FEASIBLE'
                      : 'TIDAK FEASIBLE'
                    : 'BELUM DIHITUNG'}
                </Badge>
              </div>

              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-3">
                <p className="text-xs text-[var(--text-secondary)]">
                  Rekomendasi harga premium
                </p>
                <p className="mt-0.5 text-2xl font-bold text-[var(--text-primary)] tracking-tight">
                  {activePreview
                    ? `${formatRupiah(activePreview.recommended_price_per_kg)} / kg`
                    : '—'}
                </p>
              </div>

              <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3 space-y-1">
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Alasan AI
                </p>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {buildBreakdownSummary(activePreview)}
                </p>
              </div>
            </section>
          </div>

          {/* KOLOM KANAN: Kartu 3 & Kartu 4 */}
          <div className="space-y-4">
            {/* Kartu 3: Harga final */}
            <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--text-primary)] leading-snug">
                  3. Harga final
                </h2>
                <Badge uppercase className="shrink-0 text-[10px]">
                  PENGELOLA MEMUTUSKAN
                </Badge>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor={`tablet-final-price-${activeGrade}`}
                  className="block text-xs text-[var(--text-secondary)]"
                >
                  Harga final / kg (min. harga dasar{' '}
                  {floorPrice !== null ? formatRupiah(floorPrice) : 'Rp0'})
                </label>
                <RupiahInput
                  id={`tablet-final-price-${activeGrade}`}
                  value={currentPricing?.final_price_per_kg ?? ''}
                  onChange={handleFinalPriceChange}
                  onBlur={handleFinalPriceBlur}
                  placeholder="55.000"
                  hasError={isFinalBelowFloor}
                  disabled={!activePreview}
                />
              </div>

              {/* Kotak PERINGATAN monokrom */}
              {isFinalBelowFloor || warningsList.length > 0 ? (
                <div className="rounded-xl border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-3 py-2.5 space-y-1.5">
                  {isFinalBelowFloor ? (
                    <div className="flex items-start gap-2 text-xs text-[var(--text-primary)]">
                      <Badge
                        uppercase
                        variant="outline"
                        className="bg-[var(--bg-surface)] text-[10px] shrink-0"
                      >
                        PERINGATAN
                      </Badge>
                      <span className="leading-snug">
                        Harga jual tidak boleh di bawah harga dasar petani (
                        {formatRupiah(floorPrice)}).
                      </span>
                    </div>
                  ) : (
                    warningsList.map((warningText, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-2 text-xs text-[var(--text-primary)]"
                      >
                        <Badge
                          uppercase
                          variant="outline"
                          className="bg-[var(--bg-surface)] text-[10px] shrink-0"
                        >
                          PERINGATAN
                        </Badge>
                        <span className="leading-snug">{warningText}</span>
                      </div>
                    ))
                  )}
                </div>
              ) : null}

              {/* Tabel Jadwal Diskon Flash Sale (3 kolom ringkas untuk 834px) */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[var(--text-primary)] leading-snug">
                  Jadwal diskon flash sale (disetujui petani di muka, tidak
                  pernah di bawah harga dasar)
                </p>

                <div className="overflow-hidden rounded-xl border border-[var(--border-default)]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[var(--bg-subtle)] text-[var(--text-primary)] border-b border-[var(--border-default)]">
                        <th className="px-3 py-2 font-semibold">Sisa umur ≤</th>
                        <th className="px-3 py-2 font-semibold">Diskon</th>
                        <th className="px-3 py-2 font-semibold">Harga / kg</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)]">
                      {flashSaleSchedule.length === 0 ? (
                        <tr>
                          <td
                            colSpan={3}
                            className="px-3 py-4 text-center text-[var(--text-secondary)]"
                          >
                            Hitung rekomendasi terlebih dahulu untuk melihat
                            jadwal diskon flash sale.
                          </td>
                        </tr>
                      ) : (
                        flashSaleSchedule.map((tier) => (
                          <tr
                            key={tier.max_hours}
                            className="bg-[var(--bg-surface)] text-[var(--text-primary)]"
                          >
                            <td className="px-3 py-2">{tier.max_hours} jam</td>
                            <td className="px-3 py-2">
                              {tier.discount_percent}%
                            </td>
                            <td className="px-3 py-2 font-medium">
                              {formatRupiah(tier.price_per_kg)}
                              {tier.is_at_floor_price ? ' (dasar)' : ''}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            {/* Kartu 4: Persetujuan petani */}
            <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--text-primary)] leading-snug">
                  4. Persetujuan petani
                </h2>
                <Badge uppercase className="shrink-0 text-[10px]">
                  WAJIB
                </Badge>
              </div>

              {uniqueFarmersForActiveGrade.length > 1 ? (
                <div className="flex flex-wrap gap-1.5">
                  {uniqueFarmersForActiveGrade.map((farmer) => {
                    const isSelected = farmer.key === selectedFarmerKey
                    return (
                      <button
                        key={farmer.key}
                        type="button"
                        onClick={() =>
                          setSelectedFarmerKeyByGrade((prev) => ({
                            ...prev,
                            [activeGrade]: farmer.key,
                          }))
                        }
                        className={[
                          'rounded-[var(--radius-pill)] px-3 py-1 text-xs font-medium border transition-colors',
                          isSelected
                            ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border-[var(--btn-primary-bg)]'
                            : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-default)] hover:bg-[var(--bg-subtle)]',
                        ].join(' ')}
                      >
                        {farmer.farmer_name}
                      </button>
                    )
                  })}
                </div>
              ) : null}

              {/* Pratinjau pesan WhatsApp ke petani */}
              <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3 space-y-1">
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Pratinjau pesan WhatsApp ke petani
                  {uniqueFarmersForActiveGrade.length > 1 && activeFarmerPreview
                    ? ` (${activeFarmerPreview.farmer_name})`
                    : ''}
                </p>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {activeFarmerPreview?.draft_message ||
                    'Klik "Hitung Rekomendasi (price-preview)" untuk menyiapkan draf pesan WhatsApp ke petani.'}
                </p>
              </div>

              <Button
                variant="secondary"
                fullWidth
                href={
                  !isFinalBelowFloor && activeFarmerPreview?.whatsapp_url
                    ? activeFarmerPreview.whatsapp_url
                    : undefined
                }
                target="_blank"
                disabled={
                  isFinalBelowFloor || !activeFarmerPreview?.whatsapp_url
                }
                className="rounded-xl py-2.5 text-xs font-semibold"
              >
                {uniqueFarmersForActiveGrade.length > 1 && activeFarmerPreview
                  ? `Kirim ke ${activeFarmerPreview.farmer_name} via WhatsApp`
                  : 'Kirim ke petani via WhatsApp'}
              </Button>

              <label className="flex items-start gap-2.5 cursor-pointer select-none pt-0.5">
                <input
                  type="checkbox"
                  checked={Boolean(currentPricing?.confirmed)}
                  disabled={!canConfirmActiveGrade}
                  onChange={(event) =>
                    onUpdateGradePricing(activeGrade, (prev) => ({
                      ...prev,
                      confirmed: event.target.checked,
                    }))
                  }
                  className="mt-0.5 h-4 w-4 rounded-[var(--radius-sm)] border border-[var(--border-default)] accent-[var(--text-primary)] cursor-pointer disabled:opacity-50 shrink-0"
                />
                <span className="text-xs font-medium leading-snug text-[var(--text-primary)]">
                  Petani sudah menyetujui harga dan jadwal diskon
                </span>
              </label>
            </section>
          </div>
        </div>

        {/* Baris Aksi Bawah Tablet: Kembali kiri, Lanjutkan ke Alokasi kanan */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between gap-3">
            <Button
              variant="secondary"
              disabled={submitting}
              onClick={onBack}
              className="rounded-xl px-5"
            >
              Kembali
            </Button>
            <Button
              variant="primary"
              loading={submitting}
              disabled={!allGradesReady || submitting}
              onClick={onContinue}
              className="rounded-xl px-5"
            >
              Lanjutkan ke Alokasi
            </Button>
          </div>

          <p className="text-xs leading-relaxed text-[var(--text-secondary)] text-right">
            {continueHelperMessage}
            {isActiveGradeReady && nextUnreadyGrade ? (
              <button
                type="button"
                onClick={() => onSelectGrade(nextUnreadyGrade)}
                className="ml-1.5 underline font-semibold text-[var(--text-primary)]"
              >
                Buka tab Grade {nextUnreadyGrade}
              </button>
            ) : null}
          </p>
        </div>
      </div>

      {/* Tampilan Desktop (>= lg) — identik tanpa perubahan */}
      <div className="hidden lg:block space-y-5">
      {/* Tab Segmen per Grade */}
      <div className="inline-flex flex-wrap rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden">
        {grades.map((grade) => {
          const isActive = grade === activeGrade
          const isConfirmed = isGradeReady(grade)
          return (
            <button
              key={grade}
              type="button"
              onClick={() => onSelectGrade(grade)}
              className={[
                'min-w-[140px] px-5 py-2.5 text-sm inline-flex items-center justify-center gap-2 transition-colors border-r last:border-r-0 border-[var(--border-default)]',
                isActive
                  ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold shadow-[inset_0_0_0_1px_var(--text-primary)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/50',
              ].join(' ')}
            >
              <span>Grade {grade}</span>
              {isConfirmed ? (
                <span
                  title="Sudah dikonfirmasi petani"
                  className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                >
                  <Check className="w-2.5 h-2.5" />
                </span>
              ) : null}
            </button>
          )
        })}
      </div>

      {/* Grid 2 Kolom per Grade */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* KOLOM KIRI: Kartu 1 & Kartu 2 */}
        <div className="space-y-5">
          {/* Kartu 1: Harga dasar petani (hard floor) */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                1. Harga dasar petani (hard floor)
              </h2>
              <Badge uppercase className="shrink-0">
                HARGA DASAR
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor={`prod-cost-${activeGrade}`}
                  className="block text-xs font-medium text-[var(--text-secondary)]"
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
                  className="block text-xs font-medium text-[var(--text-secondary)]"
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

            {/* Kotak sorotan lembut harga dasar */}
            <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Harga dasar = biaya + margin
                </p>
                <p className="mt-0.5 text-xl font-bold text-[var(--text-primary)] tracking-tight">
                  {floorPrice !== null ? `${formatRupiah(floorPrice)} / kg` : '—'}
                </p>
              </div>
              <Badge
                uppercase
                variant="outline"
                className="text-[10px] tracking-wider"
              >
                HARGA DASAR PETANI TERLINDUNGI
              </Badge>
            </div>

            <Button
              variant="primary"
              fullWidth
              loading={loadingPreviewGrade === activeGrade}
              disabled={submitting}
              onClick={handleCalculatePreview}
            >
              Hitung Rekomendasi (price-preview)
            </Button>

            {isActivePreviewStale ? (
              <p className="text-xs text-[var(--text-secondary)]">
                Biaya produksi atau margin berubah. Klik &ldquo;Hitung
                Rekomendasi (price-preview)&rdquo; untuk memperbarui rekomendasi
                dan jadwal diskon.
              </p>
            ) : null}
          </section>

          {/* Kartu 2: Rekomendasi harga (dashed + AiBadge) */}
          <section className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-dashed)] bg-[var(--bg-subtle)]/35 p-5 space-y-4">
            <AiBadge />

            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                2. Rekomendasi harga
              </h2>
              <Badge uppercase className="shrink-0">
                {activePreview
                  ? activePreview.is_feasible
                    ? 'FEASIBLE'
                    : 'TIDAK FEASIBLE'
                  : 'BELUM DIHITUNG'}
              </Badge>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3.5">
              <p className="text-xs text-[var(--text-secondary)]">
                Rekomendasi harga premium
              </p>
              <p className="mt-0.5 text-2xl font-bold text-[var(--text-primary)] tracking-tight">
                {activePreview
                  ? `${formatRupiah(activePreview.recommended_price_per_kg)} / kg`
                  : '—'}
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-4 py-3.5 space-y-1.5">
              <p className="text-xs font-bold text-[var(--text-primary)]">
                Alasan AI
              </p>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {buildBreakdownSummary(activePreview)}
              </p>
            </div>
          </section>
        </div>

        {/* KOLOM KANAN: Kartu 3 & Kartu 4 */}
        <div className="space-y-5">
          {/* Kartu 3: Harga final */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                3. Harga final
              </h2>
              <Badge uppercase className="shrink-0">
                PENGELOLA MEMUTUSKAN
              </Badge>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={`final-price-${activeGrade}`}
                className="block text-xs text-[var(--text-secondary)]"
              >
                Harga final / kg (bebas, tidak boleh di bawah harga dasar{' '}
                {floorPrice !== null ? formatRupiah(floorPrice) : 'Rp0'})
              </label>
              <RupiahInput
                id={`final-price-${activeGrade}`}
                value={currentPricing?.final_price_per_kg ?? ''}
                onChange={handleFinalPriceChange}
                onBlur={handleFinalPriceBlur}
                placeholder="55.000"
                hasError={isFinalBelowFloor}
                disabled={!activePreview}
              />
            </div>

            {/* Banner peringatan monokrom bila di bawah floor atau ada warnings */}
            {isFinalBelowFloor || warningsList.length > 0 ? (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-3.5 py-2.5 space-y-1.5">
                {isFinalBelowFloor ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-primary)]">
                    <Badge uppercase variant="outline" className="text-[10px]">
                      PERINGATAN
                    </Badge>
                    <span>
                      Harga jual tidak boleh di bawah harga dasar petani (
                      {formatRupiah(floorPrice)}).
                    </span>
                  </div>
                ) : (
                  warningsList.map((warningText, idx) => (
                    <div
                      key={idx}
                      className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-primary)]"
                    >
                      <Badge uppercase variant="outline" className="text-[10px]">
                        PERINGATAN
                      </Badge>
                      <span>{warningText}</span>
                    </div>
                  ))
                )}
              </div>
            ) : null}

            {/* Tabel Jadwal Diskon Flash Sale */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Jadwal diskon flash sale (disetujui petani sekali di muka, tidak
                pernah di bawah harga dasar)
              </p>

              <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-default)]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[var(--bg-subtle)] text-[var(--text-primary)] border-b border-[var(--border-default)]">
                      <th className="px-3 py-2 font-semibold">Sisa umur ≤</th>
                      <th className="px-3 py-2 font-semibold">Diskon</th>
                      <th className="px-3 py-2 font-semibold">Harga / kg</th>
                      <th className="px-3 py-2 font-semibold">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {flashSaleSchedule.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="px-3 py-4 text-center text-[var(--text-secondary)]"
                        >
                          Hitung rekomendasi terlebih dahulu untuk melihat
                          jadwal diskon flash sale.
                        </td>
                      </tr>
                    ) : (
                      flashSaleSchedule.map((tier) => (
                        <tr
                          key={tier.max_hours}
                          className="bg-[var(--bg-surface)] text-[var(--text-primary)]"
                        >
                          <td className="px-3 py-2.5">{tier.max_hours} jam</td>
                          <td className="px-3 py-2.5">
                            {tier.discount_percent}%
                          </td>
                          <td className="px-3 py-2.5 font-medium">
                            {formatRupiah(tier.price_per_kg)}
                          </td>
                          <td className="px-3 py-2.5 text-[var(--text-secondary)]">
                            {tier.is_at_floor_price ? 'Di harga dasar' : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Kartu 4: Persetujuan petani */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                4. Persetujuan petani
              </h2>
              <Badge uppercase className="shrink-0">
                WAJIB
              </Badge>
            </div>

            {/* Pemilih petani bila > 1 petani unik pada grade yang sama (§6.2) */}
            {uniqueFarmersForActiveGrade.length > 1 ? (
              <div className="space-y-1.5">
                <p className="text-xs text-[var(--text-secondary)]">
                  Terdapat {uniqueFarmersForActiveGrade.length} petani pada
                  Grade {activeGrade}. Pilih petani untuk mengirim pesan
                  WhatsApp masing-masing:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {uniqueFarmersForActiveGrade.map((farmer) => {
                    const isSelected = farmer.key === selectedFarmerKey
                    return (
                      <button
                        key={farmer.key}
                        type="button"
                        onClick={() =>
                          setSelectedFarmerKeyByGrade((prev) => ({
                            ...prev,
                            [activeGrade]: farmer.key,
                          }))
                        }
                        className={[
                          'rounded-[var(--radius-pill)] px-3 py-1 text-xs font-medium border transition-colors',
                          isSelected
                            ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border-[var(--btn-primary-bg)]'
                            : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-default)] hover:bg-[var(--bg-subtle)]',
                        ].join(' ')}
                      >
                        {farmer.farmer_name}
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}

            {/* Kotak Pratinjau Pesan WhatsApp */}
            <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-4 py-3.5 space-y-1.5">
              <p className="text-xs font-bold text-[var(--text-primary)]">
                Pratinjau pesan WhatsApp ke petani
                {uniqueFarmersForActiveGrade.length > 1 && activeFarmerPreview
                  ? ` (${activeFarmerPreview.farmer_name})`
                  : ''}
              </p>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {activeFarmerPreview?.draft_message ||
                  'Klik "Hitung Rekomendasi (price-preview)" untuk menyiapkan draf pesan WhatsApp ke petani.'}
              </p>
            </div>

            <Button
              variant="secondary"
              fullWidth
              href={
                !isFinalBelowFloor && activeFarmerPreview?.whatsapp_url
                  ? activeFarmerPreview.whatsapp_url
                  : undefined
              }
              target="_blank"
              disabled={
                isFinalBelowFloor || !activeFarmerPreview?.whatsapp_url
              }
            >
              {uniqueFarmersForActiveGrade.length > 1 && activeFarmerPreview
                ? `Kirim ke ${activeFarmerPreview.farmer_name} via WhatsApp`
                : 'Kirim ke petani via WhatsApp'}
            </Button>

            {/* Checkbox Konfirmasi */}
            <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                checked={Boolean(currentPricing?.confirmed)}
                disabled={!canConfirmActiveGrade}
                onChange={(event) =>
                  onUpdateGradePricing(activeGrade, (prev) => ({
                    ...prev,
                    confirmed: event.target.checked,
                  }))
                }
                className="mt-0.5 h-4 w-4 rounded-[var(--radius-sm)] border border-[var(--border-default)] accent-[var(--text-primary)] cursor-pointer disabled:opacity-50"
              />
              <span className="text-sm font-medium text-[var(--text-primary)]">
                Petani sudah menyetujui harga dan jadwal diskon
              </span>
            </label>

            {/* Catatan persetujuan (opsional) */}
            <div className="space-y-1.5">
              <label
                htmlFor={`confirm-notes-${activeGrade}`}
                className="block text-xs text-[var(--text-secondary)]"
              >
                Catatan persetujuan (opsional)
              </label>
              <input
                id={`confirm-notes-${activeGrade}`}
                type="text"
                value={currentPricing?.confirmation_notes ?? ''}
                placeholder="Disetujui petani via WA."
                onChange={(event) =>
                  onUpdateGradePricing(activeGrade, (prev) => ({
                    ...prev,
                    confirmation_notes: event.target.value,
                  }))
                }
                className="w-full h-[40px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]"
              />
            </div>
          </section>
        </div>
      </div>

      {/* Footer Navigasi Langkah 2 */}
      <div className="space-y-2.5 pt-1">
        <div className="flex flex-wrap items-center justify-end gap-3">
          {!allGradesReady ? (
            <p className="text-xs text-[var(--text-secondary)] mr-auto">
              {continueHelperMessage}
              {isActiveGradeReady && nextUnreadyGrade ? (
                <button
                  type="button"
                  onClick={() => onSelectGrade(nextUnreadyGrade)}
                  className="ml-1.5 underline font-semibold text-[var(--text-primary)]"
                >
                  Buka tab Grade {nextUnreadyGrade}
                </button>
              ) : null}
            </p>
          ) : null}
          <Button variant="secondary" disabled={submitting} onClick={onBack}>
            Kembali
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            disabled={!allGradesReady || submitting}
            onClick={onContinue}
          >
            Lanjutkan
          </Button>
        </div>

        {allGradesReady ? (
          <p className="text-xs text-[var(--text-secondary)] text-right">
            {continueHelperMessage}
          </p>
        ) : null}
      </div>
      </div>
    </>
  )
}
