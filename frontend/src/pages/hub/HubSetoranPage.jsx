import { Suspense, lazy, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAppData } from '../../context/AppDataContext'
import { useInbox } from '../../context/InboxContext'
import { useSuccessToast } from '../../context/SuccessToastContext'
import { createBatch } from '../../services/api'
import { addDaysWita, roundWeight } from '../../utils/formatters'
import AiBadge from '../../components/ui/AiBadge'
import FadeUp from '../../components/ui/FadeUp'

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
  },
  B: {
    production_cost_per_kg: '22000',
    farmer_margin_per_kg: '5500',
    final_price_per_kg: '',
    preview: null,
    previewFloorKey: null,
    farmerPreviews: [],
  },
}

const STEP_META = [
  {
    number: 1,
    label: 'Setoran',
    title: '1. Daftar Setoran',
  },
  {
    number: 2,
    label: 'Harga',
    title: '2. Penentuan Harga per Grade',
  },
  {
    number: 3,
    label: 'Alokasi',
    title: '3. Rekomendasi Alokasi per Batch',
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
    _phoneEdited: false,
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
  const { showSuccessToast } = useSuccessToast()
  const { pushActivity } = useInbox()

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
  const [submittingBatches, setSubmittingBatches] = useState(false)
  const [hasSubmittedDraft, setHasSubmittedDraft] = useState(false)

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
        if (field === 'farmer_phone') {
          return {
            ...row,
            farmer_phone: value,
            _phoneEdited: true,
          }
        }
        if (field === 'farmer_name') {
          return {
            ...row,
            farmer_name: value,
            farmer_phone: row._phoneEdited
              ? row.farmer_phone
              : resolveFarmerPhone(value, row.id),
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
      const rawPhone = String(row.farmer_phone ?? '').trim()
      const resolvedPhone = row._phoneEdited
        ? rawPhone
        : rawPhone || resolveFarmerPhone(row.farmer_name, row.id)
      if (!/\d/.test(resolvedPhone)) {
        err.farmer_phone =
          'Nomor telepon petani wajib mengandung minimal 1 digit angka.'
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
        err.export_handover_date =
          'Tanggal tidak boleh lebih awal dari hari ini.'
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
        if (
          !Number.isFinite(maturityPct) ||
          maturityPct < 0 ||
          maturityPct > 100
        ) {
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

    // Pastikan setiap baris memiliki nomor WA valid sebelum masuk Langkah 2
    setDraftRows((prev) =>
      prev.map((row) => ({
        ...row,
        farmer_phone:
          String(row.farmer_phone || '').trim() ||
          resolveFarmerPhone(row.farmer_name, row.id),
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
        const resolvedPhone =
          String(row.farmer_phone || '').trim() ||
          resolveFarmerPhone(row.farmer_name, row.id)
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
          export_handover_date: row.export_handover_date || null,
        }

        if (
          row.maturity_percent_assumption !== undefined &&
          row.maturity_percent_assumption !== null &&
          row.maturity_percent_assumption !== ''
        ) {
          const maturityPct = Number(row.maturity_percent_assumption)
          if (
            !Number.isFinite(maturityPct) ||
            maturityPct < 0 ||
            maturityPct > 100
          ) {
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
      setDraftStep(1)
      setSearchParams({ step: '3' }, { replace: true })
      showSuccessToast({
        title: 'Setoran Berhasil Disimpan',
        description:
          'Data setoran panen telah tercatat dan AI sedang menyiapkan rekomendasi alokasi untuk setiap batch.',
        details: [
          {
            label: 'Jumlah setoran',
            value: `${createdCount} batch baru`,
            mono: true,
          },
          {
            label: 'Langkah berikutnya',
            value: 'Tinjau & putuskan alokasi',
            accent: true,
            divider: true,
          },
        ],
      })
      pushActivity({
        role: 'hub',
        type: 'success',
        categoryLabel: 'Setoran Baru',
        title: `${createdCount} setoran panen baru dicatat`,
        message:
          'Batch tersimpan dan menunggu keputusan alokasi rute di Langkah 3.',
        route: '/hub/input-setoran?step=3',
      })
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

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Header Halaman + Stepper 3 Langkah seragam Mobile, Tablet & Desktop (Figma 2187:314, 2187:502, 2187:724) */}
      <FadeUp>
      <header className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 lg:gap-4">
          <h1 className="font-display font-semibold text-[26px] md:text-[30px] lg:text-[34px] leading-[1.15] md:leading-[1.1] tracking-[-0.01em] text-[#141A21]">
            {currentStepMeta.title}
          </h1>

          {/* Stepper Horizontal: 1 Setoran — 2 Harga — 3 Alokasi */}
          <nav
            aria-label="Langkah input setoran"
            className="flex items-center justify-center md:justify-start lg:justify-end shrink-0"
          >
            <ol className="flex items-center gap-2 sm:gap-2.5 lg:gap-3">
              {STEP_META.map((item, idx) => {
                const isActive = item.number === step
                const isPast = item.number < step
                return (
                  <li
                    key={item.number}
                    className="flex items-center gap-2 sm:gap-2.5 lg:gap-3"
                  >
                    <div className="flex items-center gap-1.5 sm:gap-2">
                      <span
                        className={[
                          'inline-flex items-center justify-center w-6 h-6 rounded-full font-mono text-[12px] font-semibold transition-colors',
                          isActive
                            ? 'bg-[#AE2D3F] text-white'
                            : isPast
                              ? 'bg-[#DBF5FF] text-[#004E5E]'
                              : 'bg-white border border-[#D8DCE2] text-[#44474B]',
                        ].join(' ')}
                      >
                        {item.number}
                      </span>
                      <span
                        className={[
                          'text-[12.5px] sm:text-[13px] whitespace-nowrap',
                          isActive
                            ? 'font-semibold text-[#141A21]'
                            : 'font-normal text-[#44474B]',
                        ].join(' ')}
                      >
                        {item.label}
                      </span>
                    </div>

                    {idx < STEP_META.length - 1 ? (
                      <span
                        aria-hidden="true"
                        className="h-px w-6 sm:w-7 lg:w-10 bg-[#D8DCE2]"
                      />
                    ) : null}
                  </li>
                )
              })}
            </ol>
          </nav>
        </div>

        {step === 3 ? (
          <div>
            <AiBadge className="w-full justify-center md:w-auto" />
          </div>
        ) : null}
      </header>
      </FadeUp>

      {/* Konten Langkah Aktif */}
      <FadeUp delay={60}>
      <div>
        <Suspense
          fallback={
            <div className="rounded-xl border border-[#D8DCE2] bg-white p-6 text-sm text-[#44474B]">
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
            />
          ) : null}
        </Suspense>
      </div>
      </FadeUp>
    </div>
  )
}
