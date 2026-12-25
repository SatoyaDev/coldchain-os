import { Suspense, lazy, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { createBatch } from '../../services/api'
import { addDaysWita, roundWeight } from '../../utils/formatters'

const Step1SetoranForm = lazy(
  () => import('../../components/hub/setoran/Step1SetoranForm')
)
const Step2HargaGrade = lazy(
  () => import('../../components/hub/setoran/Step2HargaGrade')
)
const Step3AlokasiBatch = lazy(
  () => import('../../components/hub/setoran/Step3AlokasiBatch')
)

const KNOWN_FARMER_PHONES = {
  'i wayan sudarma': '081200000101',
  'ni made sariati': '081200000102',
  'i ketut budiarta': '081200000103',
  'ni luh putu lestari': '081200000104',
  'i nyoman darmawan': '081200000105',
  'i gede pratama': '081200000106',
  'ibu siti': '081200000107',
  'wayan gede putra': '081200000108',
}

const DEFAULT_GRADE_PRICING = {
  A: {
    production_cost_per_kg: '28000',
    farmer_margin_per_kg: '7000',
    final_price_per_kg: '',
    preview: null,
    previewFloorKey: null,
    farmerPreviews: [],
    confirmed: false,
    confirmation_notes: '',
  },
  B: {
    production_cost_per_kg: '22000',
    farmer_margin_per_kg: '5500',
    final_price_per_kg: '',
    preview: null,
    previewFloorKey: null,
    farmerPreviews: [],
    confirmed: false,
    confirmation_notes: '',
  },
}

const STEP_META = [
  {
    number: 1,
    label: 'Setoran',
    title: 'Langkah 1: Daftar Setoran',
    tabletTitle: 'Langkah 1: Daftar Setoran',
  },
  {
    number: 2,
    label: 'Harga',
    title: 'Langkah 2: Penentuan Harga per Grade',
    tabletTitle: 'Langkah 2: Penentuan Harga',
  },
  {
    number: 3,
    label: 'Alokasi',
    title: 'Langkah 3: Rekomendasi Alokasi per Batch',
    tabletTitle: 'Langkah 3: Rekomendasi Alokasi',
  },
]

function buildDefaultDummyPhone(seqNumber) {
  const suffix = String(100 + ((Number(seqNumber) || 1) % 90)).slice(-3)
  return `081200000${suffix}`
}

function createDraftRow(id, overrides = {}) {
  return {
    id,
    farmer_name: '',
    farmer_phone: buildDefaultDummyPhone(id),
    grade: 'A',
    maturity_level: 'CUKUP_MATANG',
    weight_kg: '',
    export_handover_date: '',
    ...overrides,
  }
}

function createInitialPricingState() {
  return {
    A: { ...DEFAULT_GRADE_PRICING.A },
    B: { ...DEFAULT_GRADE_PRICING.B },
  }
}

function parseIntegerDigits(value) {
  const digits = String(value ?? '').replace(/\D/g, '')
  if (!digits) {
    return null
  }
  const num = Number(digits)
  return Number.isSafeInteger(num) ? num : null
}

/**
 * Halaman Pengelola Hub – Input Setoran 3 Langkah (`/hub/input-setoran` & `/hub/setoran`).
 * Mendukung query `?step=3` agar tombol "Tinjau Alokasi" langsung membuka Langkah 3.
 */
export default function HubSetoranPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const {
    environment,
    batches,
    loading,
    triggerRefresh,
    showToast,
    handleApiError,
  } = useAppData()

  const [draftStep, setDraftStep] = useState(1)
  const step = searchParams.get('step') === '3' ? 3 : draftStep

  const nextRowIdRef = useRef(3)
  const [draftRows, setDraftRows] = useState(() => [
    createDraftRow(1, {
      farmer_name: 'I Wayan Sudarma',
      farmer_phone: '081200000101',
      grade: 'A',
      maturity_level: 'CUKUP_MATANG',
      weight_kg: '40',
    }),
    createDraftRow(2, {
      farmer_name: 'Ibu Siti',
      farmer_phone: '081200000107',
      grade: 'B',
      maturity_level: 'SANGAT_MATANG',
      weight_kg: '18',
    }),
  ])
  const [rowErrors, setRowErrors] = useState({})
  const [pricingByGrade, setPricingByGrade] = useState(
    createInitialPricingState
  )
  const [activeGrade, setActiveGrade] = useState('A')
  const [mobileStep2Sub, setMobileStep2Sub] = useState(1)
  const [mobileActiveBatchIndex, setMobileActiveBatchIndex] = useState(0)
  const [submittingBatches, setSubmittingBatches] = useState(false)
  const [hasSubmittedDraft, setHasSubmittedDraft] = useState(false)

  const pendingAllocationBatches = useMemo(
    () =>
      (batches || []).filter(
        (batch) => batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI'
      ),
    [batches]
  )

  const hasAnalyzingAllocationBatch = useMemo(
    () =>
      pendingAllocationBatches.some(
        (batch) => batch.routing_recommendation?.analysis_status === 'MENUNGGU'
      ),
    [pendingAllocationBatches]
  )

  const safeMobileBatchIndex = Math.min(
    mobileActiveBatchIndex,
    Math.max(0, pendingAllocationBatches.length - 1)
  )

  // Gabungkan daftar nomor telepon petani dari data seed + daftar tetap
  const farmerPhoneLookup = useMemo(() => {
    const map = { ...KNOWN_FARMER_PHONES }
    ;(batches || []).forEach((batch) => {
      const normalizedName = String(batch.farmer_name || '').trim().toLowerCase()
      const phone = String(batch.farmer_phone || '').trim()
      if (normalizedName && phone) {
        map[normalizedName] = phone
      }
    })
    return map
  }, [batches])

  const resolveFarmerPhone = (farmerName, rowId) => {
    const normalized = String(farmerName || '').trim().toLowerCase()
    if (normalized && farmerPhoneLookup[normalized]) {
      return farmerPhoneLookup[normalized]
    }
    return buildDefaultDummyPhone(rowId)
  }

  const todayWita = environment?.simulated_now
    ? addDaysWita(environment.simulated_now, 0)
    : ''

  const uniqueGrades = useMemo(() => {
    const present = new Set(draftRows.map((row) => row.grade))
    return ['A', 'B'].filter((g) => present.has(g))
  }, [draftRows])

  const effectiveActiveGrade = uniqueGrades.includes(activeGrade)
    ? activeGrade
    : uniqueGrades[0] || 'A'

  const handleUpdateRow = (rowId, field, value) => {
    setDraftRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) {
          return row
        }
        if (field === 'farmer_name') {
          return {
            ...row,
            farmer_name: value,
            farmer_phone: resolveFarmerPhone(value, row.id),
          }
        }
        return {
          ...row,
          [field]: value,
        }
      })
    )

    setRowErrors((prev) => {
      if (!prev[rowId]) {
        return prev
      }
      const next = { ...prev }
      const updatedErr = { ...next[rowId] }
      delete updatedErr[field]
      if (Object.keys(updatedErr).length === 0) {
        delete next[rowId]
      } else {
        next[rowId] = updatedErr
      }
      return next
    })
  }

  const handleAddRow = () => {
    const nextId = nextRowIdRef.current++
    setDraftRows((prev) => [...prev, createDraftRow(nextId)])
    return nextId
  }

  const handleRemoveRow = (rowId) => {
    setDraftRows((prev) => {
      if (prev.length <= 1) {
        return prev
      }
      return prev.filter((row) => row.id !== rowId)
    })
    setRowErrors((prev) => {
      const next = { ...prev }
      delete next[rowId]
      return next
    })
  }

  const handleStep1Next = () => {
    const errors = {}
    let firstMessage = null

    draftRows.forEach((row, index) => {
      const err = {}
      const rowNum = index + 1
      if (!String(row.farmer_name || '').trim()) {
        err.farmer_name = 'Nama petani wajib diisi.'
        firstMessage = firstMessage || `Baris ${rowNum}: nama petani wajib diisi.`
      }
      const resolvedPhone = resolveFarmerPhone(row.farmer_name, row.id)
      if (!/\d/.test(resolvedPhone)) {
        err.farmer_phone = 'Nomor telepon petani wajib mengandung minimal 1 digit angka.'
        firstMessage =
          firstMessage ||
          `Baris ${rowNum}: nomor telepon petani wajib mengandung minimal 1 digit angka.`
      }
      const weight = roundWeight(row.weight_kg)
      if (!Number.isFinite(Number(row.weight_kg)) || weight <= 0) {
        err.weight_kg = 'Jumlah harus > 0 kg.'
        firstMessage =
          firstMessage || `Baris ${rowNum}: jumlah (kg) harus lebih dari 0.`
      }
      if (
        row.export_handover_date &&
        todayWita &&
        row.export_handover_date < todayWita
      ) {
        err.export_handover_date = 'Tanggal tidak boleh lebih awal dari hari ini.'
        firstMessage =
          firstMessage ||
          `Baris ${rowNum}: tanggal serah ekspor harus >= tanggal simulasi (${todayWita}).`
      }
      if (
        row.maturity_percent_assumption !== undefined &&
        row.maturity_percent_assumption !== null &&
        row.maturity_percent_assumption !== ''
      ) {
        const maturityPct = Number(row.maturity_percent_assumption)
        if (!Number.isFinite(maturityPct) || maturityPct < 0 || maturityPct > 100) {
          err.maturity_percent_assumption =
            'Asumsi kematangan harus di antara 0 sampai 100.'
          firstMessage =
            firstMessage ||
            `Baris ${rowNum}: asumsi persentase kematangan harus berada di rentang 0–100.`
        }
      }

      if (Object.keys(err).length > 0) {
        errors[row.id] = err
      }
    })

    if (Object.keys(errors).length > 0) {
      setRowErrors(errors)
      showToast(firstMessage || 'Periksa kembali data setoran Anda.', 'error')
      return
    }

    // Pastikan setiap baris memiliki nomor WA dummy valid sebelum masuk Langkah 2
    setDraftRows((prev) =>
      prev.map((row) => ({
        ...row,
        farmer_phone: resolveFarmerPhone(row.farmer_name, row.id),
      }))
    )

    setRowErrors({})
    const gradesPresent = ['A', 'B'].filter((g) =>
      draftRows.some((row) => row.grade === g)
    )
    if (gradesPresent.length > 0 && !gradesPresent.includes(activeGrade)) {
      setActiveGrade(gradesPresent[0])
    }
    setHasSubmittedDraft(false)
    setMobileStep2Sub(1)
    setDraftStep(2)
    if (searchParams.get('step')) {
      setSearchParams({}, { replace: true })
    }
  }

  const handleUpdateGradePricing = (grade, updater) => {
    setPricingByGrade((prev) => ({
      ...prev,
      [grade]:
        typeof updater === 'function'
          ? updater(prev[grade])
          : { ...prev[grade], ...updater },
    }))
  }

  const handleStep2Continue = async () => {
    setSubmittingBatches(true)
    try {
      let createdCount = 0
      for (const row of draftRows) {
        const gradeConfig = pricingByGrade[row.grade]
        const prodCost = parseIntegerDigits(gradeConfig?.production_cost_per_kg)
        const farmerMargin = parseIntegerDigits(
          gradeConfig?.farmer_margin_per_kg
        )
        const normalPrice = parseIntegerDigits(gradeConfig?.final_price_per_kg)
        const notes = String(gradeConfig?.confirmation_notes || '').trim()
        const resolvedPhone = resolveFarmerPhone(row.farmer_name, row.id)
        const roundedWeight = roundWeight(row.weight_kg)

        if (!/\d/.test(resolvedPhone)) {
          showToast(
            `Nomor telepon petani (${row.farmer_name}) wajib mengandung minimal 1 digit angka.`,
            'error'
          )
          return
        }
        if (roundedWeight <= 0) {
          showToast(
            `Jumlah berat untuk ${row.farmer_name} harus lebih dari 0 kg.`,
            'error'
          )
          return
        }
        if (
          row.export_handover_date &&
          todayWita &&
          row.export_handover_date < todayWita
        ) {
          showToast(
            `Tanggal serah ekspor untuk ${row.farmer_name} harus >= ${todayWita}.`,
            'error'
          )
          return
        }

        const batchPayload = {
          farmer_name: String(row.farmer_name).trim(),
          farmer_phone: resolvedPhone,
          weight_kg: roundedWeight,
          grade: row.grade,
          maturity_level: row.maturity_level,
          production_cost_per_kg: prodCost,
          farmer_margin_per_kg: farmerMargin,
          normal_price_per_kg: normalPrice,
          farmer_price_confirmed: true,
          farmer_price_confirmation_notes: notes || null,
          export_handover_date: row.export_handover_date || null,
        }

        if (
          row.maturity_percent_assumption !== undefined &&
          row.maturity_percent_assumption !== null &&
          row.maturity_percent_assumption !== ''
        ) {
          const maturityPct = Number(row.maturity_percent_assumption)
          if (!Number.isFinite(maturityPct) || maturityPct < 0 || maturityPct > 100) {
            showToast(
              `Asumsi persentase kematangan untuk ${row.farmer_name} harus antara 0 sampai 100.`,
              'error'
            )
            return
          }
          batchPayload.maturity_percent_assumption = maturityPct
        }

        await createBatch(batchPayload)
        createdCount += 1
      }

      await triggerRefresh()
      setHasSubmittedDraft(true)
      showToast(
        `${createdCount} setoran berhasil disimpan. AI menyiapkan rekomendasi alokasi per batch.`,
        'success'
      )
      setDraftStep(1)
      setMobileStep2Sub(1)
      setMobileActiveBatchIndex(0)
      setSearchParams({ step: '3' }, { replace: true })
    } catch (error) {
      handleApiError(error)
    } finally {
      setSubmittingBatches(false)
    }
  }

  const handleGoToStep1Fresh = () => {
    nextRowIdRef.current = 2
    setDraftRows([createDraftRow(1)])
    setRowErrors({})
    setPricingByGrade(createInitialPricingState())
    setActiveGrade('A')
    setHasSubmittedDraft(false)
    setMobileStep2Sub(1)
    setMobileActiveBatchIndex(0)
    setDraftStep(1)
    setSearchParams({}, { replace: true })
  }

  const handleStep3Back = () => {
    if (searchParams.get('step') === '3' && !hasSubmittedDraft) {
      navigate('/hub')
      return
    }
    handleGoToStep1Fresh()
  }

  const currentStepMeta =
    STEP_META.find((item) => item.number === step) || STEP_META[0]

  const mobileStepSubtitle =
    step === 1
      ? 'Langkah 1 dari 3 · Setoran'
      : step === 2
        ? `Langkah 2 dari 3 · Harga (${mobileStep2Sub}/3)`
        : 'Langkah 3 dari 3 · Alokasi'

  const handleMobileBack = () => {
    if (step === 1) {
      navigate('/hub')
      return
    }
    if (step === 2) {
      if (mobileStep2Sub > 1) {
        setMobileStep2Sub((prev) => prev - 1)
      } else {
        setDraftStep(1)
      }
      return
    }
    handleStep3Back()
  }

  return (
    <div className="md:space-y-6">
      {/* Header Fokus Mobile (< md) */}
      <div className="md:hidden sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="flex h-16 items-center justify-between gap-2 px-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleMobileBack}
              aria-label="Kembali"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0 leading-tight">
              <h1 className="text-base font-bold tracking-tight text-[var(--text-primary)] truncate">
                Input Setoran
              </h1>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)] truncate">
                {mobileStepSubtitle}
              </p>
            </div>
          </div>

          {step === 3 &&
          pendingAllocationBatches.length > 0 &&
          !hasAnalyzingAllocationBatch ? (
            <div
              role="tablist"
              aria-label="Pilih batch alokasi"
              className="flex items-center gap-1.5 shrink-0"
            >
              {pendingAllocationBatches.map((batch, idx) => {
                const isActive = idx === safeMobileBatchIndex
                return (
                  <button
                    key={batch.batch_id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setMobileActiveBatchIndex(idx)}
                    className={[
                      'w-9 h-9 rounded-lg text-sm font-bold inline-flex items-center justify-center transition-colors',
                      isActive
                        ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border border-[var(--btn-primary-bg)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-default)]',
                    ].join(' ')}
                  >
                    {idx + 1}
                  </button>
                )
              })}
            </div>
          ) : null}
        </div>
      </div>

      {/* Garis Progres 3 Segmen Mobile (< md) */}
      <div className="md:hidden px-4 pt-3" aria-hidden="true">
        <div className="grid grid-cols-3 gap-2">
          {[1, 2, 3].map((seg) => (
            <div
              key={seg}
              className={[
                'h-1 rounded-[var(--radius-pill)] transition-colors',
                seg <= step
                  ? 'bg-[var(--progress-fill)]'
                  : 'bg-[var(--progress-track)]',
              ].join(' ')}
            />
          ))}
        </div>
      </div>

      {/* Header Halaman + Stepper 3 Langkah Tablet (md..<lg) & Desktop (>=lg) */}
      <header className="hidden md:flex items-center lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            Input Setoran
          </p>
          <h1 className="mt-0.5 text-2xl lg:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            <span className="lg:hidden">{currentStepMeta.tabletTitle}</span>
            <span className="hidden lg:inline">{currentStepMeta.title}</span>
          </h1>
        </div>

        {/* Stepper (1) Setoran — (2) Harga — (3) Alokasi */}
        <nav
          aria-label="Langkah input setoran"
          className="flex items-center shrink-0"
        >
          <ol className="flex items-center gap-2.5 lg:gap-3">
            {STEP_META.map((item, idx) => {
              const isActive = item.number === step
              const isPast = item.number < step
              return (
                <li
                  key={item.number}
                  className="flex items-center gap-2.5 lg:gap-3"
                >
                  <div className="flex items-center gap-1.5 lg:gap-2">
                    <span
                      className={[
                        'inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold transition-colors',
                        isActive
                          ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                          : isPast
                            ? 'border border-[var(--text-primary)] text-[var(--text-primary)] bg-[var(--bg-surface)]'
                            : 'border border-[var(--border-default)] text-[var(--text-secondary)] bg-[var(--bg-surface)]',
                      ].join(' ')}
                    >
                      {item.number}
                    </span>
                    <span
                      className={[
                        'text-xs lg:text-sm whitespace-nowrap',
                        isActive
                          ? 'font-bold text-[var(--text-primary)]'
                          : 'font-medium text-[var(--text-secondary)]',
                      ].join(' ')}
                    >
                      {item.label}
                    </span>
                  </div>

                  {idx < STEP_META.length - 1 ? (
                    <span
                      aria-hidden="true"
                      className="h-px w-6 lg:w-10 bg-[var(--border-default)]"
                    />
                  ) : null}
                </li>
              )
            })}
          </ol>
        </nav>
      </header>

      {/* Konten Langkah Aktif */}
      <div className="px-4 pt-2.5 md:px-0 md:pt-0">
        <Suspense
          fallback={
            <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
              Memuat langkah input setoran...
            </div>
          }
        >
          {step === 1 ? (
            <Step1SetoranForm
              rows={draftRows}
              rowErrors={rowErrors}
              todayWita={todayWita}
              onUpdateRow={handleUpdateRow}
              onAddRow={handleAddRow}
              onRemoveRow={handleRemoveRow}
              onCancel={() => navigate('/hub')}
              onNext={handleStep1Next}
            />
          ) : null}

          {step === 2 ? (
            <Step2HargaGrade
              grades={uniqueGrades}
              activeGrade={effectiveActiveGrade}
              onSelectGrade={setActiveGrade}
              draftRows={draftRows}
              pricingByGrade={pricingByGrade}
              onUpdateGradePricing={handleUpdateGradePricing}
              submitting={submittingBatches}
              onBack={() => setDraftStep(1)}
              onContinue={handleStep2Continue}
              showToast={showToast}
              handleApiError={handleApiError}
              mobileSubStep={mobileStep2Sub}
              onChangeMobileSubStep={setMobileStep2Sub}
            />
          ) : null}

          {step === 3 ? (
            <Step3AlokasiBatch
              batches={batches}
              loading={loading}
              triggerRefresh={triggerRefresh}
              showToast={showToast}
              handleApiError={handleApiError}
              onBack={handleStep3Back}
              onGoToStep1={handleGoToStep1Fresh}
              activeBatchIndex={safeMobileBatchIndex}
              onSelectBatchIndex={setMobileActiveBatchIndex}
            />
          ) : null}
        </Suspense>
      </div>
    </div>
  )
}
