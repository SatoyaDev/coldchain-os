import weatherAndStorageData from '../data/weatherAndStorage.json'
import batchesData from '../data/batches.json'
import catalogProductsData from '../data/catalogProducts.json'
import aiRecommendationsData from '../data/aiRecommendations.json'
import vehiclesData from '../data/vehicles.json'
import deliveryLocationsData from '../data/deliveryLocations.json'
import ordersData from '../data/orders.json'
import weightLogsData from '../data/weightLogs.json'
import {
  addDaysWita,
  canCancelOrder,
  canRecordOfflineSale,
  formatRupiah,
  getItemAllocatedKg,
  getUpdatePriceDisabledReason,
  roundHalfUp,
  roundWeight,
  validateRecipientPhone,
} from '../utils/formatters'

export const API_BASE_URL =
  import.meta.env?.VITE_API_BASE_URL || 'http://localhost:8000'
export const USE_MOCK_API =
  String(import.meta.env?.VITE_USE_MOCK ?? 'true').toLowerCase() !== 'false'

// Parameter domain dummy sesuai API_CONTRACT.md v5.0 Final (rev. 4)
const DOMAIN_PARAMS = {
  flash_sale_threshold_hours: 96.0,
  min_lead_time_days: {
    PREMIUM: 2,
    FLASH_SALE: 0,
  },
  default_delivery_time: '10:00',
  transit_shelf_life_loss_hours: 2.0,
  min_remaining_on_arrival_hours: 12.0,
  sangat_matang_max_hours_at_hub: 4.0,
  max_hours_before_cold_storage: 6.0,
  export_default_handover_days: 1,
  export_handover_time: '10:00',
  planning_horizon_hours: 48.0,
  default_stop_dwell_minutes: 15,
  max_non_hub_stops: 6,
  q10: 2.45,
  ref_temp_c: 2.0,
  initial_shelf_life_hours: {
    SIAP_EKSPOR: 260.0,
    CUKUP_MATANG: 200.0,
    SANGAT_MATANG: 48.0,
  },
  market_reference_price_per_kg: {
    A: 55000,
    B: 42000,
  },
  export_price_per_kg: {
    A: 48000,
    B: 36000,
  },
  p_flash_reference_discount_percent: 30,
  p_premium: 0.5976,
  p_susut: 0.1,
  c_logistik_per_kg: 5000,
  c_operasional_per_kg: 1500,
  price_escalation_step_percent: 5,
  price_escalation_max_iterations: 20,
  flash_sale_tiers: [
    { max_hours: 24, discount_percent: 40 },
    { max_hours: 48, discount_percent: 30 },
    { max_hours: 96, discount_percent: 20 },
  ],
  allowed_routes: {
    CUKUP_MATANG: ['COLD_STORAGE', 'LANGSUNG_JUAL'],
    SANGAT_MATANG: ['LANGSUNG_JUAL', 'COLD_STORAGE'],
    SIAP_EKSPOR: ['EKSPOR', 'COLD_STORAGE'],
  },
  baseline_food_loss_rate_percent: 25.0,
  baseline_farmer_price_per_kg: 30000,
  cold_storage_warning_percent: 80,
}

const FORBIDDEN_CATALOG_FIELDS = [
  'floor_price_per_kg',
  'upper_bound_price_per_kg',
  'production_cost_per_kg',
  'farmer_margin_per_kg',
]

const QUICK_REJECT_REASONS = [
  'Biaya terlalu mahal',
  'Jadwal berangkat tidak cocok',
  'Urutan pemberhentian kurang sesuai',
  'Kapasitas atau jenis kendaraan kurang sesuai',
]

const CATALOG_TEMPLATES = [
  {
    product_id: 'CAT-PREM-A',
    category_code: 'PREMIUM_GRADE_A',
    title: 'Stroberi Premium — Grade A',
    tier: 'PREMIUM',
    grade: 'A',
    fallback_price: 55000,
    fallback_original_price: 55000,
    highlights: [
      'Ukuran besar dan bentuk mulus',
      'Daya simpan panjang (> 96 jam)',
    ],
  },
  {
    product_id: 'CAT-PREM-B',
    category_code: 'PREMIUM_GRADE_B',
    title: 'Stroberi Premium — Grade B',
    tier: 'PREMIUM',
    grade: 'B',
    fallback_price: 42000,
    fallback_original_price: 42000,
    highlights: [
      'Rasa manis segar dengan ukuran bervariasi',
      'Daya simpan panjang (> 96 jam)',
    ],
  },
  {
    product_id: 'CAT-FLASH-A',
    category_code: 'FLASH_SALE_GRADE_A',
    title: 'Flash Sale — Grade A',
    tier: 'FLASH_SALE',
    grade: 'A',
    fallback_price: 38500,
    fallback_original_price: 55000,
    highlights: [
      'Harga hemat dinamis FEFO (<= 96 jam)',
      'Cocok untuk olahan jus, pastry, dan dapur hari ini',
    ],
  },
  {
    product_id: 'CAT-FLASH-B',
    category_code: 'FLASH_SALE_GRADE_B',
    title: 'Flash Sale — Grade B',
    tier: 'FLASH_SALE',
    grade: 'B',
    fallback_price: 33600,
    fallback_original_price: 42000,
    highlights: [
      'Harga ekonomis untuk kebutuhan olahan selai dan minuman',
      'Dipantau otomatis dengan sistem FEFO',
    ],
  },
]

// Matriks jarak (km) dan waktu tempuh (menit) 6 lokasi seed di Bali (konsisten dengan REC-AI-101 §5.4)
const DISTANCE_KM_MATRIX = {
  'LOC-HUB-01': {
    'LOC-HUB-01': 0,
    'LOC-CS-01': 28,
    'LOC-EXP-01': 62,
    'LOC-PBL-01': 49,
    'LOC-PBL-02': 4,
    'LOC-PBL-03': 54,
  },
  'LOC-CS-01': {
    'LOC-HUB-01': 28,
    'LOC-CS-01': 0,
    'LOC-EXP-01': 26,
    'LOC-PBL-01': 26,
    'LOC-PBL-02': 44,
    'LOC-PBL-03': 24,
  },
  'LOC-EXP-01': {
    'LOC-HUB-01': 62,
    'LOC-CS-01': 26,
    'LOC-EXP-01': 0,
    'LOC-PBL-01': 14,
    'LOC-PBL-02': 58,
    'LOC-PBL-03': 12,
  },
  'LOC-PBL-01': {
    'LOC-HUB-01': 49,
    'LOC-CS-01': 26,
    'LOC-EXP-01': 14,
    'LOC-PBL-01': 0,
    'LOC-PBL-02': 45,
    'LOC-PBL-03': 11,
  },
  'LOC-PBL-02': {
    'LOC-HUB-01': 4,
    'LOC-CS-01': 44,
    'LOC-EXP-01': 58,
    'LOC-PBL-01': 45,
    'LOC-PBL-02': 0,
    'LOC-PBL-03': 50,
  },
  'LOC-PBL-03': {
    'LOC-HUB-01': 54,
    'LOC-CS-01': 24,
    'LOC-EXP-01': 12,
    'LOC-PBL-01': 11,
    'LOC-PBL-02': 50,
    'LOC-PBL-03': 0,
  },
}

const TRAVEL_MIN_MATRIX = {
  'LOC-HUB-01': {
    'LOC-HUB-01': 0,
    'LOC-CS-01': 70,
    'LOC-EXP-01': 115,
    'LOC-PBL-01': 90,
    'LOC-PBL-02': 12,
    'LOC-PBL-03': 95,
  },
  'LOC-CS-01': {
    'LOC-HUB-01': 70,
    'LOC-CS-01': 0,
    'LOC-EXP-01': 60,
    'LOC-PBL-01': 40,
    'LOC-PBL-02': 60,
    'LOC-PBL-03': 55,
  },
  'LOC-EXP-01': {
    'LOC-HUB-01': 115,
    'LOC-CS-01': 60,
    'LOC-EXP-01': 0,
    'LOC-PBL-01': 30,
    'LOC-PBL-02': 105,
    'LOC-PBL-03': 30,
  },
  'LOC-PBL-01': {
    'LOC-HUB-01': 90,
    'LOC-CS-01': 40,
    'LOC-EXP-01': 30,
    'LOC-PBL-01': 0,
    'LOC-PBL-02': 85,
    'LOC-PBL-03': 25,
  },
  'LOC-PBL-02': {
    'LOC-HUB-01': 12,
    'LOC-CS-01': 60,
    'LOC-EXP-01': 105,
    'LOC-PBL-01': 85,
    'LOC-PBL-02': 0,
    'LOC-PBL-03': 90,
  },
  'LOC-PBL-03': {
    'LOC-HUB-01': 95,
    'LOC-CS-01': 55,
    'LOC-EXP-01': 30,
    'LOC-PBL-01': 25,
    'LOC-PBL-02': 90,
    'LOC-PBL-03': 0,
  },
}

// ==================== UTILITAS DASAR ====================

function cloneData(data) {
  return JSON.parse(JSON.stringify(data))
}

function roundKg(value) {
  return roundWeight(value)
}

function round1(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) {
    return 0
  }
  return Math.round((num + Number.EPSILON) * 10) / 10
}

function createApiError(detail, status = 400) {
  const error = new Error(detail)
  error.detail = detail
  error.status = status
  return error
}

function getDistanceKm(fromId, toId) {
  return DISTANCE_KM_MATRIX[fromId]?.[toId] ?? 25
}

function getTravelMinutes(fromId, toId) {
  return TRAVEL_MIN_MATRIX[fromId]?.[toId] ?? 50
}

function formatWitaIsoFromMs(timestampMs) {
  const witaDate = new Date(timestampMs + 8 * 60 * 60 * 1000)
  const pad = (n) => String(n).padStart(2, '0')
  return `${witaDate.getUTCFullYear()}-${pad(witaDate.getUTCMonth() + 1)}-${pad(
    witaDate.getUTCDate()
  )}T${pad(witaDate.getUTCHours())}:${pad(witaDate.getUTCMinutes())}:${pad(
    witaDate.getUTCSeconds()
  )}+08:00`
}

function addMinutesWitaIso(isoString, minutesToAdd) {
  const baseMs = new Date(isoString).getTime()
  return formatWitaIsoFromMs(baseMs + minutesToAdd * 60 * 1000)
}

function addHoursWitaIso(isoString, hoursToAdd) {
  return addMinutesWitaIso(isoString, hoursToAdd * 60)
}

function getWitaDateOnly(isoString) {
  return formatWitaIsoFromMs(new Date(isoString).getTime()).slice(0, 10)
}

function getWitaClockHHMM(isoString) {
  return formatWitaIsoFromMs(new Date(isoString).getTime()).slice(11, 16)
}

function isValidDateString(str) {
  return typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str)
}

function isValidWitaIso8601(str) {
  if (typeof str !== 'string') {
    return false
  }
  const trimmed = str.trim()
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?\+08:00$/.test(trimmed)) {
    return false
  }
  return !Number.isNaN(new Date(trimmed).getTime())
}

function normalizePhoneTo62(phone) {
  const digits = String(phone || '').replace(/\D/g, '')
  if (!digits) {
    return ''
  }
  if (digits.startsWith('62')) {
    return digits
  }
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`
  }
  return `62${digits}`
}

function buildWhatsAppUrl(phone, message) {
  const normalized = normalizePhoneTo62(phone)
  if (!normalized || !message) {
    return null
  }
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`
}

function buildQueryString(params = {}) {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value))
    }
  })
  const query = search.toString()
  return query ? `?${query}` : ''
}

async function requestApi(endpoint, options = {}) {
  const { headers = {}, ...restOptions } = options
  const mergedHeaders = {
    ...(restOptions.body !== undefined
      ? { 'Content-Type': 'application/json' }
      : {}),
    ...headers,
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...restOptions,
    headers: mergedHeaders,
  })

  const payload = await response.json().catch(() => ({}))

  if (!response.ok) {
    let detail = null
    if (typeof payload?.detail === 'string' && payload.detail.trim()) {
      detail = payload.detail.trim()
    } else if (Array.isArray(payload?.detail) && payload.detail.length > 0) {
      detail = payload.detail
        .map((err) => {
          if (typeof err === 'string') {
            return err.trim()
          }
          if (typeof err?.msg === 'string') {
            const loc = Array.isArray(err.loc)
              ? err.loc.filter((part) => part !== 'body').join('.')
              : ''
            return loc ? `${loc}: ${err.msg}` : err.msg
          }
          return null
        })
        .filter(Boolean)
        .join('; ')
    } else if (typeof payload?.message === 'string' && payload.message.trim()) {
      detail = payload.message.trim()
    }

    throw createApiError(
      detail ||
        `Terjadi kesalahan saat menghubungi server ColdChain OS (HTTP ${response.status}).`,
      response.status
    )
  }

  return payload
}

// ==================== STATE MOCK ====================

function createInitialMockState() {
  const recs = cloneData(aiRecommendationsData)
  let maxStopId = 0
  let maxCargoId = 0
  recs.forEach((rec) => {
    ;(rec.stops || []).forEach((stop) => {
      if (Number(stop.stop_id) > maxStopId) {
        maxStopId = Number(stop.stop_id)
      }
      ;[...(stop.loads || []), ...(stop.unloads || [])].forEach((cargo) => {
        if (Number(cargo.cargo_id) > maxCargoId) {
          maxCargoId = Number(cargo.cargo_id)
        }
      })
    })
  })

  const logs = cloneData(weightLogsData)
  const maxLogId = logs.reduce(
    (max, log) => Math.max(max, Number(log.log_id) || 0),
    0
  )

  return {
    environment: cloneData(weatherAndStorageData),
    batches: cloneData(batchesData),
    catalogProducts: cloneData(catalogProductsData),
    aiRecommendations: recs,
    vehicles: cloneData(vehiclesData),
    deliveryLocations: cloneData(deliveryLocationsData),
    orders: cloneData(ordersData),
    weightLogs: logs,
    nextStopId: maxStopId + 1,
    nextCargoId: maxCargoId + 1,
    nextLogId: maxLogId + 1,
    nextRecSeq: 102,
    nextOrderSeq: 5,
  }
}

let mockState = createInitialMockState()

function getSimNow() {
  return mockState.environment.simulated_now
}

function getLocationById(locationId) {
  return mockState.deliveryLocations.find(
    (loc) => loc.location_id === locationId
  )
}

function getBatchById(batchId) {
  return mockState.batches.find((b) => b.batch_id === batchId)
}

function getOrderById(orderId) {
  return mockState.orders.find((o) => o.order_id === orderId)
}

// §7: stok fisik di cold storage = Σ(available_kg + alokasi pesanan yang belum SELESAI & belum diangkut keluar CS)
function isOrderCargoLoadedFromColdStorage(orderId, batchId) {
  return mockState.aiRecommendations.some((rec) => {
    if (!['BERJALAN', 'SELESAI'].includes(rec.status)) {
      return false
    }
    return (rec.stops || []).some(
      (stop) =>
        stop.stop_type === 'COLD_STORAGE' &&
        stop.status === 'SELESAI' &&
        (stop.loads || []).some(
          (cargo) =>
            cargo.cargo_type === 'DARI_COLD_STORAGE_KE_PEMBELI' &&
            cargo.order_id === orderId &&
            cargo.batch_id === batchId
        )
    )
  })
}

function computeColdStoragePhysicalUsedKg() {
  let total = 0
  mockState.batches.forEach((batch) => {
    if (batch.current_location !== 'COLD_STORAGE') {
      return
    }
    total += Number(batch.available_kg || 0)
    mockState.orders.forEach((order) => {
      if (
        order.delivery_status === 'SELESAI' ||
        order.delivery_status === 'DIBATALKAN'
      ) {
        return
      }
      ;(order.items || []).forEach((item) => {
        ;(item.allocations || []).forEach((al) => {
          if (
            al.batch_id === batch.batch_id &&
            Number(al.qty_kg || 0) > 0 &&
            !isOrderCargoLoadedFromColdStorage(order.order_id, batch.batch_id)
          ) {
            total += Number(al.qty_kg || 0)
          }
        })
      })
    })
  })
  return roundKg(total)
}

function computeColdStorageCapacityWarning() {
  const csSim = mockState.environment.cold_storage_simulator
  const capacityTotal = Number(csSim?.capacity_total_kg || 0)
  if (capacityTotal <= 0) {
    return null
  }
  const physicalUsed = computeColdStoragePhysicalUsedKg()
  const pendingInboundToCs = mockState.batches
    .filter(
      (b) =>
        b.storage_route === 'COLD_STORAGE' &&
        b.current_location !== 'COLD_STORAGE' &&
        ['MENUNGGU_LOGISTIK', 'DALAM_PENGIRIMAN_KE_COLD_STORAGE'].includes(
          b.status
        )
    )
    .reduce((sum, b) => sum + Number(b.weight_kg || 0), 0)

  const committedKg = roundKg(physicalUsed + pendingInboundToCs)
  const percent = roundHalfUp((committedKg / capacityTotal) * 100)
  const remainingKg = roundKg(Math.max(0, capacityTotal - committedKg))

  if (committedKg >= capacityTotal) {
    return `Penyimpanan cold storage penuh: ${percent}% terpakai atau sudah dipesan. Batch baru tidak akan diangkut ke cold storage.`
  }
  if (percent >= DOMAIN_PARAMS.cold_storage_warning_percent) {
    return `Penyimpanan cold storage hampir penuh: ${percent}% terpakai atau sudah dipesan (sisa ${remainingKg} kg).`
  }
  return null
}

function syncColdStorageCapacityUsed() {
  mockState.environment.cold_storage_simulator.capacity_used_kg =
    computeColdStoragePhysicalUsedKg()
  mockState.environment.capacity_warning = computeColdStorageCapacityWarning()
  return mockState.environment.cold_storage_simulator.capacity_used_kg
}

syncColdStorageCapacityUsed()

// ==================== MESIN UMUR SIMPAN, HARGA & KELAYAKAN ====================

function getShelfLifeDrainRate(tempC) {
  return Math.pow(
    DOMAIN_PARAMS.q10,
    (Number(tempC) - DOMAIN_PARAMS.ref_temp_c) / 10
  )
}

function getCategoryByShelfLife(hours) {
  if (hours === null || hours === undefined) {
    return null
  }
  return hours > DOMAIN_PARAMS.flash_sale_threshold_hours
    ? 'PREMIUM'
    : 'FLASH_SALE'
}

// BR-21: jadwal harga flash sale dihitung sekali di muka dan tidak pernah di bawah floor
function buildFlashSaleSchedule(normalPrice, floorPrice) {
  return DOMAIN_PARAMS.flash_sale_tiers.map((tier) => {
    const rawDiscounted = roundHalfUp(
      normalPrice * (1 - tier.discount_percent / 100)
    )
    const clampedPrice = Math.max(rawDiscounted, floorPrice)
    return {
      max_hours: tier.max_hours,
      discount_percent: tier.discount_percent,
      price_per_kg: clampedPrice,
      is_at_floor_price: rawDiscounted <= floorPrice,
    }
  })
}

// BR-18: rumus harga rekomendasi dengan eskalasi bertahap jika di bawah floor
function computePricePreviewInternal(payload) {
  const grade = payload?.grade
  const prodCost = Number(payload?.production_cost_per_kg)
  const farmerMargin = Number(payload?.farmer_margin_per_kg)
  const hasFinalPrice =
    payload?.final_price_per_kg !== undefined &&
    payload?.final_price_per_kg !== null &&
    payload?.final_price_per_kg !== ''
  const finalPriceInput = hasFinalPrice
    ? Number(payload.final_price_per_kg)
    : null

  if (!['A', 'B'].includes(grade)) {
    throw createApiError('Grade tidak valid (harus A atau B).', 422)
  }
  if (!Number.isInteger(prodCost) || prodCost <= 0) {
    throw createApiError(
      'Biaya produksi per kg harus berupa angka bulat lebih dari 0.',
      422
    )
  }
  if (!Number.isInteger(farmerMargin) || farmerMargin <= 0) {
    throw createApiError(
      'Margin petani per kg harus berupa angka bulat lebih dari 0.',
      422
    )
  }
  if (
    hasFinalPrice &&
    (!Number.isInteger(finalPriceInput) || finalPriceInput <= 0)
  ) {
    throw createApiError(
      'Harga jual final per kg harus berupa angka bulat lebih dari 0.',
      422
    )
  }

  const floorPrice = prodCost + farmerMargin
  const marketRef = DOMAIN_PARAMS.market_reference_price_per_kg[grade]
  const pPremium = DOMAIN_PARAMS.p_premium
  const pSusut = DOMAIN_PARAMS.p_susut
  const pFlash = Number((1 - pPremium - pSusut).toFixed(4))
  const cLog = DOMAIN_PARAMS.c_logistik_per_kg
  const cOps = DOMAIN_PARAMS.c_operasional_per_kg
  const flashDisc = DOMAIN_PARAMS.p_flash_reference_discount_percent

  let adjustedMarket = marketRef
  let escalationSteps = 0
  let pFlashPrice = roundHalfUp(adjustedMarket * (1 - flashDisc / 100))
  let upperBound = roundHalfUp(
    adjustedMarket * pPremium + pFlashPrice * pFlash - cLog - cOps
  )

  while (
    upperBound < floorPrice &&
    escalationSteps < DOMAIN_PARAMS.price_escalation_max_iterations
  ) {
    escalationSteps += 1
    adjustedMarket = roundHalfUp(
      adjustedMarket * (1 + DOMAIN_PARAMS.price_escalation_step_percent / 100)
    )
    pFlashPrice = roundHalfUp(adjustedMarket * (1 - flashDisc / 100))
    upperBound = roundHalfUp(
      adjustedMarket * pPremium + pFlashPrice * pFlash - cLog - cOps
    )
  }

  const isFeasible = upperBound >= floorPrice
  const recommendedPrice = isFeasible ? upperBound : floorPrice
  const warnings = []

  if (!isFeasible) {
    warnings.push(
      `Harga pasar acuan belum menutup harga dasar petani (${formatRupiah(
        floorPrice
      )}); rekomendasi ditahan di harga dasar.`
    )
  }

  const finalPrice = hasFinalPrice
    ? finalPriceInput
    : Math.max(recommendedPrice, floorPrice)

  if (finalPrice < floorPrice) {
    throw createApiError(
      `Harga jual tidak boleh di bawah harga dasar petani (${formatRupiah(
        floorPrice
      )}).`,
      400
    )
  }

  if (finalPrice > recommendedPrice) {
    warnings.push(
      `Harga final ${formatRupiah(
        finalPrice
      )} berada di atas rekomendasi ${formatRupiah(recommendedPrice)}.`
    )
  }

  const flashSaleSchedule = buildFlashSaleSchedule(finalPrice, floorPrice)
  const farmerName = String(payload?.farmer_name || '').trim()
  const farmerPhone = String(payload?.farmer_phone || '').trim()

  let farmerWaDraft = null
  let farmerWaUrl = null
  if (farmerPhone) {
    const greeting = farmerName ? `Halo Pak/Ibu ${farmerName}` : 'Halo Bapak/Ibu'
    farmerWaDraft = `${greeting}, untuk stroberi Grade ${grade}: harga dasar ${formatRupiah(
      floorPrice
    )}/kg, harga jual ${formatRupiah(
      finalPrice
    )}/kg, diskon flash sale bertahap menyusul sisa umur simpan (20% / 30% / 40%, tidak pernah di bawah harga dasar). Apakah Bapak/Ibu setuju?`
    farmerWaUrl = buildWhatsAppUrl(farmerPhone, farmerWaDraft)
  }

  return {
    grade,
    floor_price_per_kg: floorPrice,
    market_reference_price_per_kg: marketRef,
    recommended_price_per_kg: recommendedPrice,
    final_price_per_kg: finalPrice,
    is_feasible: isFeasible,
    breakdown: {
      forecast_method: 'SIMPLE_EXPONENTIAL_SMOOTHING',
      p_premium: pPremium,
      p_flash: pFlash,
      p_susut: pSusut,
      adjusted_market_price_per_kg: adjustedMarket,
      p_flash_price_per_kg: pFlashPrice,
      c_logistik_per_kg: cLog,
      c_operasional_per_kg: cOps,
      escalation_steps: escalationSteps,
    },
    flash_sale_schedule: flashSaleSchedule,
    warnings,
    farmer_whatsapp_draft_message: farmerWaDraft,
    farmer_whatsapp_url: farmerWaUrl,
  }
}

function getEffectiveFlashSalePrice(batch) {
  const schedule = batch.flash_sale_schedule
  if (!Array.isArray(schedule) || schedule.length === 0) {
    return null
  }
  const sorted = [...schedule].sort((a, b) => a.max_hours - b.max_hours)
  if (
    batch.remaining_shelf_life_hours === null ||
    batch.remaining_shelf_life_hours === undefined ||
    batch.category === 'PREMIUM'
  ) {
    return sorted[sorted.length - 1].price_per_kg
  }
  const matched =
    sorted.find((tier) => batch.remaining_shelf_life_hours <= tier.max_hours) ||
    sorted[sorted.length - 1]
  return Math.max(matched.price_per_kg, batch.floor_price_per_kg)
}

// BR-01, BR-02, BR-09, BR-21
function recalculateBatchFinancials(batch) {
  if (batch.storage_route === 'EKSPOR') {
    batch.category = null
    batch.remaining_shelf_life_hours = null
    batch.flash_sale_price_per_kg = null
    batch.is_at_floor_price =
      batch.recommended_price_per_kg <= batch.floor_price_per_kg
    batch.hub_net_margin_per_kg =
      batch.recommended_price_per_kg -
      batch.floor_price_per_kg -
      batch.estimated_logistics_and_storage_cost_per_kg
    return
  }

  batch.category = getCategoryByShelfLife(batch.remaining_shelf_life_hours)
  batch.flash_sale_price_per_kg = getEffectiveFlashSalePrice(batch)

  if (batch.price_source === 'AUTO') {
    if (batch.category === 'FLASH_SALE') {
      const targetPrice =
        batch.flash_sale_price_per_kg ?? batch.floor_price_per_kg
      batch.recommended_price_per_kg = Math.max(
        batch.floor_price_per_kg,
        targetPrice
      )
    } else {
      batch.recommended_price_per_kg = Math.max(
        batch.floor_price_per_kg,
        batch.normal_price_per_kg
      )
    }
  } else if (batch.recommended_price_per_kg < batch.floor_price_per_kg) {
    batch.recommended_price_per_kg = batch.floor_price_per_kg
  }

  batch.is_at_floor_price =
    batch.recommended_price_per_kg === batch.floor_price_per_kg
  batch.hub_net_margin_per_kg =
    batch.recommended_price_per_kg -
    batch.floor_price_per_kg -
    batch.estimated_logistics_and_storage_cost_per_kg
}

function projectRemainingShelfLifeAt(batch, targetIso) {
  if (
    batch.storage_route === 'EKSPOR' ||
    batch.remaining_shelf_life_hours === null ||
    batch.remaining_shelf_life_hours === undefined
  ) {
    return null
  }
  const nowMs = new Date(getSimNow()).getTime()
  const targetMs = new Date(targetIso).getTime()
  const deltaHours = Math.max(0, (targetMs - nowMs) / (60 * 60 * 1000))
  const tempC =
    batch.current_location === 'COLD_STORAGE'
      ? mockState.environment.cold_storage_simulator.current_temp_c
      : mockState.environment.weather_bmkg.temperature_c
  const drain = deltaHours * getShelfLifeDrainRate(tempC)
  return round1(batch.remaining_shelf_life_hours - drain)
}

// BR-23: sisa umur terproyeksi pada waktu antar dikurangi transit_loss >= min_remaining_on_arrival
function isBatchSellableAtDate(batch, deliveryDateStr) {
  if (
    batch.storage_route === 'EKSPOR' ||
    batch.remaining_shelf_life_hours === null ||
    batch.remaining_shelf_life_hours === undefined
  ) {
    return false
  }
  const deliveryIso = `${deliveryDateStr}T${DOMAIN_PARAMS.default_delivery_time}:00+08:00`
  const projected = projectRemainingShelfLifeAt(batch, deliveryIso)
  if (projected === null) {
    return false
  }
  return (
    projected - DOMAIN_PARAMS.transit_shelf_life_loss_hours >=
    DOMAIN_PARAMS.min_remaining_on_arrival_hours
  )
}

function computeSellableUntilIso(batch) {
  if (
    batch.storage_route === 'EKSPOR' ||
    batch.remaining_shelf_life_hours === null ||
    batch.remaining_shelf_life_hours === undefined
  ) {
    return null
  }
  const minRequired =
    DOMAIN_PARAMS.min_remaining_on_arrival_hours +
    DOMAIN_PARAMS.transit_shelf_life_loss_hours
  const usableHours = batch.remaining_shelf_life_hours - minRequired
  const tempC =
    batch.current_location === 'COLD_STORAGE'
      ? mockState.environment.cold_storage_simulator.current_temp_c
      : mockState.environment.weather_bmkg.temperature_c
  const rate = getShelfLifeDrainRate(tempC)
  const clockHoursLeft = usableHours / rate
  return addHoursWitaIso(getSimNow(), clockHoursLeft)
}

function computeBatchPickupDeadline(batch) {
  if (
    batch.status === 'MENUNGGU_LOGISTIK' &&
    batch.storage_route === 'COLD_STORAGE'
  ) {
    return addHoursWitaIso(
      batch.intake_time,
      DOMAIN_PARAMS.max_hours_before_cold_storage
    )
  }
  if (
    batch.status === 'DIALOKASIKAN_EKSPOR' &&
    batch.storage_route === 'EKSPOR'
  ) {
    const handoverDate =
      batch.export_handover_date ||
      addDaysWita(batch.intake_time, DOMAIN_PARAMS.export_default_handover_days)
    const handoverIso = `${handoverDate}T${DOMAIN_PARAMS.export_handover_time}:00+08:00`
    const travelMins = getTravelMinutes('LOC-HUB-01', 'LOC-EXP-01')
    return addMinutesWitaIso(handoverIso, -travelMins)
  }
  return null
}

// Menghitung field dinamis (BR-22, BR-23, BR-25) saat batch dibaca
function enrichDynamicBatchFields(batch) {
  recalculateBatchFinancials(batch)

  if (
    batch.storage_route === 'EKSPOR' ||
    batch.remaining_shelf_life_hours === null
  ) {
    batch.is_sellable = false
    batch.sellable_until = null
  } else {
    const minRequired =
      DOMAIN_PARAMS.min_remaining_on_arrival_hours +
      DOMAIN_PARAMS.transit_shelf_life_loss_hours
    batch.is_sellable = batch.remaining_shelf_life_hours >= minRequired
    batch.sellable_until = computeSellableUntilIso(batch)
  }

  batch.pickup_deadline = computeBatchPickupDeadline(batch)

  // BR-22: advisory batas simpan SANGAT_MATANG di hub (hanya menyarankan)
  const nowMs = new Date(getSimNow()).getTime()
  const intakeMs = new Date(batch.intake_time).getTime()
  const hoursAtHub = (nowMs - intakeMs) / (60 * 60 * 1000)

  if (
    batch.maturity_level === 'SANGAT_MATANG' &&
    batch.status === 'TERSEDIA_DI_KATALOG' &&
    batch.current_location === 'HUB' &&
    batch.available_kg > 0 &&
    hoursAtHub >= DOMAIN_PARAMS.sangat_matang_max_hours_at_hub
  ) {
    batch.hub_advisory = 'SEGERA_PINDAH_COLD_STORAGE'
    batch.hub_advisory_message = `Stok sangat matang telah berada di hub selama ${round1(
      hoursAtHub
    )} jam (melebihi batas ${
      DOMAIN_PARAMS.sangat_matang_max_hours_at_hub
    } jam). Pertimbangkan pindah ke Cold Storage, penjualan offline, atau tetap menunggu pembeli.`
  } else {
    batch.hub_advisory = null
    batch.hub_advisory_message = null
  }

  return batch
}

// BR-24 & BR-26: rekomendasi alokasi batch deterministik
function buildRoutingRecommendation(batch) {
  const allowedRoutes =
    DOMAIN_PARAMS.allowed_routes[batch.maturity_level] || ['COLD_STORAGE']
  const ambientTemp = mockState.environment.weather_bmkg.temperature_c
  const csTemp = mockState.environment.cold_storage_simulator.current_temp_c
  const csUsed = syncColdStorageCapacityUsed()
  const csFree = roundKg(
    mockState.environment.cold_storage_simulator.capacity_total_kg - csUsed
  )
  const baseHours =
    batch.remaining_shelf_life_hours ??
    DOMAIN_PARAMS.initial_shelf_life_hours[batch.maturity_level] ??
    180.0
  const initialCategory =
    batch.maturity_level === 'SANGAT_MATANG' ? 'FLASH_SALE' : 'PREMIUM'
  const leadDays = DOMAIN_PARAMS.min_lead_time_days[initialCategory]
  const minArrival = DOMAIN_PARAMS.min_remaining_on_arrival_hours
  const transitLoss = DOMAIN_PARAMS.transit_shelf_life_loss_hours

  const options = allowedRoutes.map((route) => {
    if (route === 'LANGSUNG_JUAL') {
      const horizonHours = leadDays * 24
      const projected = round1(
        baseHours -
          horizonHours * getShelfLifeDrainRate(ambientTemp) -
          transitLoss
      )
      const feasible = projected >= minArrival
      const sellPrice =
        initialCategory === 'FLASH_SALE'
          ? getEffectiveFlashSalePrice(batch) ?? batch.floor_price_per_kg
          : batch.normal_price_per_kg
      const netMargin = feasible
        ? sellPrice -
          batch.floor_price_per_kg -
          batch.estimated_logistics_and_storage_cost_per_kg
        : null
      return {
        route,
        feasible,
        projected_remaining_hours_at_sale: projected,
        estimated_net_margin_per_kg: netMargin,
        risk: !feasible ? 'TINGGI' : projected < 48 ? 'SEDANG' : 'RENDAH',
        blockers: feasible
          ? []
          : [
              `Sisa umur di suhu hub tidak memenuhi lead time ${
                initialCategory === 'PREMIUM' ? 'Premium (H+2)' : 'Flash Sale'
              }.`,
            ],
        notes: feasible
          ? [`Lead time ${initialCategory} ${leadDays} hari; layak dijual dari hub.`]
          : [],
      }
    }

    if (route === 'COLD_STORAGE') {
      const hasCapacity = csFree >= batch.weight_kg
      const transitToCsHours = 3.0
      const afterTransit =
        baseHours - transitToCsHours * getShelfLifeDrainRate(ambientTemp)
      const inCsHours = Math.max(0, leadDays * 24 - transitToCsHours)
      const projected = round1(
        afterTransit - inCsHours * getShelfLifeDrainRate(csTemp) - transitLoss
      )
      const shelfOk = projected >= minArrival
      const feasible = hasCapacity && shelfOk
      const blockers = []
      if (!hasCapacity) {
        blockers.push(
          `Kapasitas cold storage tersisa ${csFree} kg tidak mencukupi untuk ${batch.weight_kg} kg.`
        )
      }
      if (!shelfOk) {
        blockers.push(
          'Sisa umur simpan terproyeksi tidak memenuhi syarat minimum saat tiba.'
        )
      }
      const sellPrice =
        projected > DOMAIN_PARAMS.flash_sale_threshold_hours
          ? batch.normal_price_per_kg
          : getEffectiveFlashSalePrice(batch) ?? batch.floor_price_per_kg
      const extraCost = batch.maturity_level === 'SANGAT_MATANG' ? 500 : 0
      const netMargin = feasible
        ? sellPrice -
          batch.floor_price_per_kg -
          batch.estimated_logistics_and_storage_cost_per_kg -
          extraCost
        : null
      return {
        route,
        feasible,
        projected_remaining_hours_at_sale: projected,
        estimated_net_margin_per_kg: netMargin,
        risk: !feasible ? 'TINGGI' : projected < 48 ? 'SEDANG' : 'RENDAH',
        blockers,
        notes: feasible ? [`Kapasitas cold storage tersisa ${csFree} kg.`] : [],
      }
    }

    // EKSPOR
    const exportPrice =
      DOMAIN_PARAMS.export_price_per_kg[batch.grade] ??
      batch.normal_price_per_kg ??
      48000
    const netMargin =
      exportPrice -
      batch.floor_price_per_kg -
      batch.estimated_logistics_and_storage_cost_per_kg
    const handoverDate =
      batch.export_handover_date ||
      addDaysWita(batch.intake_time, DOMAIN_PARAMS.export_default_handover_days)
    return {
      route: 'EKSPOR',
      feasible: true,
      projected_remaining_hours_at_sale: round1(baseHours - 20.0),
      estimated_net_margin_per_kg: netMargin,
      risk: 'RENDAH',
      blockers: [],
      notes: [`Jadwal serah armada ekspor ${handoverDate}.`],
    }
  })

  const feasibleOptions = options.filter((opt) => opt.feasible)
  const riskWeight = { RENDAH: 1.0, SEDANG: 0.9, TINGGI: 0.7 }
  feasibleOptions.sort((a, b) => {
    const scoreA =
      (a.estimated_net_margin_per_kg ?? -999999) * (riskWeight[a.risk] ?? 1)
    const scoreB =
      (b.estimated_net_margin_per_kg ?? -999999) * (riskWeight[b.risk] ?? 1)
    return scoreB - scoreA
  })

  const recommended =
    feasibleOptions[0]?.route || options[0]?.route || 'COLD_STORAGE'

  let summary = `Disarankan ${recommended}: opsi paling aman berdasarkan proyeksi umur simpan dan margin bersih.`
  if (recommended === 'COLD_STORAGE') {
    summary =
      'Disarankan Cold Storage: menjaga umur simpan tetap panjang agar stok layak jual Premium sesuai lead time H+2.'
  } else if (recommended === 'LANGSUNG_JUAL') {
    summary =
      'Disarankan Langsung Jual: stok sangat matang dapat segera dipasarkan sebagai Flash Sale hari ini dari hub.'
  } else if (recommended === 'EKSPOR') {
    summary =
      'Disarankan Ekspor: kematangan memenuhi spesifikasi serah armada ekspor dengan margin bersih tertinggi.'
  }

  return {
    recommended_route: recommended,
    allowed_routes: [...allowedRoutes],
    options,
    summary,
    analysis_status: 'SELESAI',
    generated_at: getSimNow(),
  }
}

// ==================== SERIALISASI PESANAN & TRACKING ====================

function buildTrackingStepsForOrder(order) {
  const isPreOrder = order.order_type === 'PRE_ORDER'

  // §5.6 [UBAH batal]: pesanan DIBATALKAN hanya memiliki 2 langkah (langkah awal lalu DIBATALKAN)
  if (order.delivery_status === 'DIBATALKAN') {
    const initialStep = isPreOrder
      ? {
          step: 'MENUNGGU_NEGOSIASI',
          label: 'Menunggu Negosiasi',
          done: true,
          time: order.created_at ? getWitaClockHHMM(order.created_at) : null,
        }
      : {
          step: 'SEDANG_DISIAPKAN',
          label: 'Pesanan Sedang Disiapkan',
          done: true,
          time: order.created_at ? getWitaClockHHMM(order.created_at) : null,
        }
    return [
      initialStep,
      {
        step: 'DIBATALKAN',
        label: 'Pesanan Dibatalkan',
        done: true,
        time: order.cancelled_at ? getWitaClockHHMM(order.cancelled_at) : null,
      },
    ]
  }

  const statusFlow = isPreOrder
    ? [
        { step: 'MENUNGGU_NEGOSIASI', label: 'Menunggu Negosiasi' },
        { step: 'SEDANG_DISIAPKAN', label: 'Pesanan Sedang Disiapkan' },
        { step: 'SIAP_DIKIRIM', label: 'Pesanan Siap Dikirim' },
        { step: 'SEDANG_DIKIRIM', label: 'Pesanan dalam Proses Pengiriman' },
        { step: 'SELESAI', label: 'Pesanan Selesai' },
      ]
    : [
        { step: 'SEDANG_DISIAPKAN', label: 'Pesanan Sedang Disiapkan' },
        { step: 'SIAP_DIKIRIM', label: 'Pesanan Siap Dikirim' },
        { step: 'SEDANG_DIKIRIM', label: 'Pesanan dalam Proses Pengiriman' },
        { step: 'SELESAI', label: 'Pesanan Selesai' },
      ]

  const currentIdx = statusFlow.findIndex(
    (s) => s.step === order.delivery_status
  )
  const timeByStep = {
    MENUNGGU_NEGOSIASI: order.created_at
      ? getWitaClockHHMM(order.created_at)
      : null,
    SEDANG_DISIAPKAN: isPreOrder
      ? order.payment_status === 'LUNAS'
        ? getWitaClockHHMM(getSimNow())
        : null
      : order.created_at
      ? getWitaClockHHMM(order.created_at)
      : null,
    SIAP_DIKIRIM: order.ready_to_ship_at
      ? getWitaClockHHMM(order.ready_to_ship_at)
      : null,
    SEDANG_DIKIRIM: order.dispatched_at
      ? getWitaClockHHMM(order.dispatched_at)
      : null,
    SELESAI: order.received_at ? getWitaClockHHMM(order.received_at) : null,
  }

  const prevTimeMap = {}
  ;(order.tracking_steps || []).forEach((s) => {
    if (s.time) {
      prevTimeMap[s.step] = s.time
    }
  })

  return statusFlow.map((item, idx) => {
    const done = idx <= currentIdx
    return {
      step: item.step,
      label: item.label,
      done,
      time: done ? prevTimeMap[item.step] || timeByStep[item.step] || null : null,
    }
  })
}

function serializeOrder(order) {
  const copy = cloneData(order)
  // Hapus field lama yang dihapus di v5.0 rev. 4 (BR-27)
  delete copy.farmer_receipt_preview_optional

  copy.cancelled_at = copy.cancelled_at ?? null
  copy.cancel_reason = copy.cancel_reason ?? null

  // whatsapp_url selalu dibangun saat serialisasi dan hanya terisi saat MENUNGGU_NEGOSIASI (§5.6)
  if (copy.delivery_status === 'MENUNGGU_NEGOSIASI') {
    copy.whatsapp_url = buildWhatsAppUrl(
      copy.recipient_phone,
      copy.whatsapp_draft_message
    )
  } else {
    copy.whatsapp_draft_message = null
    copy.whatsapp_url = null
  }
  copy.tracking_steps = buildTrackingStepsForOrder(copy)
  return copy
}

function getOrderAllocatedQtyForItem(item) {
  return getItemAllocatedKg(item)
}

function isOrderFullyAllocated(order) {
  if (!Array.isArray(order.items) || order.items.length === 0) {
    return false
  }
  return order.items.every((item) => {
    const allocated = getOrderAllocatedQtyForItem(item)
    const targetKg = roundKg(
      item.actual_qty_kg !== null && item.actual_qty_kg !== undefined
        ? item.actual_qty_kg
        : item.qty_kg
    )
    return allocated > 0 && allocated + 1e-6 >= targetKg
  })
}

function recomputeOrderTotals(order) {
  let total = 0
  order.items.forEach((item) => {
    const billableKg =
      item.actual_qty_kg !== null && item.actual_qty_kg !== undefined
        ? item.actual_qty_kg
        : item.qty_kg
    item.subtotal = roundHalfUp(billableKg * item.price_per_kg)
    total += item.subtotal
  })
  order.total_amount = total
}

function getOrderPickupDeadline(order) {
  if (!order.delivery_date) {
    return null
  }
  const deliveryIso = `${order.delivery_date}T${DOMAIN_PARAMS.default_delivery_time}:00+08:00`
  const travelMins = getTravelMinutes('LOC-HUB-01', order.delivery_location_id)
  return addMinutesWitaIso(deliveryIso, -travelMins)
}

function determineOrderDeliveryLeg(order) {
  const hasColdStorageAlloc = (order.items || []).some((item) =>
    (item.allocations || []).some((al) => {
      const batch = getBatchById(al.batch_id)
      return batch && batch.current_location === 'COLD_STORAGE'
    })
  )
  return hasColdStorageAlloc ? 'RETURN' : 'OUTBOUND'
}

// ==================== KATALOG (BR-10, BR-23, BR-26) ====================

function stripForbiddenCatalogFields(products) {
  if (!Array.isArray(products)) {
    return []
  }
  return products.map((product) => {
    const clean = { ...product }
    FORBIDDEN_CATALOG_FIELDS.forEach((field) => {
      delete clean[field]
    })
    return clean
  })
}

function buildCatalogFromBatches(requestedDeliveryDate = null) {
  const todayStr = getWitaDateOnly(getSimNow())

  if (requestedDeliveryDate !== null && requestedDeliveryDate !== undefined && requestedDeliveryDate !== '') {
    if (!isValidDateString(requestedDeliveryDate)) {
      throw createApiError('Format tanggal kirim tidak valid (gunakan YYYY-MM-DD).', 422)
    }
    if (requestedDeliveryDate < todayStr) {
      throw createApiError(
        'Tanggal kirim tidak boleh sebelum hari ini.',
        400
      )
    }
  }

  mockState.batches.forEach(enrichDynamicBatchFields)

  const products = CATALOG_TEMPLATES.map((tpl) => {
    const leadDays = DOMAIN_PARAMS.min_lead_time_days[tpl.tier]
    const earliestDateForTier = addDaysWita(todayStr, leadDays)
    const evalDate = requestedDeliveryDate || earliestDateForTier
    const preorderAllowed = tpl.tier === 'PREMIUM'

    // Jika delivery_date yang diminta lebih awal dari lead time kategori, stok tidak dapat dipesan reguler pada tanggal tersebut
    const meetsLeadTime = evalDate >= earliestDateForTier

    const matched = meetsLeadTime
      ? mockState.batches.filter(
          (batch) =>
            batch.status === 'TERSEDIA_DI_KATALOG' &&
            batch.storage_route !== 'EKSPOR' &&
            batch.category === tpl.tier &&
            batch.grade === tpl.grade &&
            batch.available_kg > 0 &&
            batch.is_sellable &&
            isBatchSellableAtDate(batch, evalDate)
        )
      : []

    const totalAvailableKg = roundKg(
      matched.reduce((sum, batch) => sum + batch.available_kg, 0)
    )

    if (totalAvailableKg <= 0) {
      return {
        product_id: tpl.product_id,
        category_code: tpl.category_code,
        title: tpl.title,
        tier: tpl.tier,
        grade: tpl.grade,
        price_per_kg: tpl.fallback_price,
        original_price_per_kg: tpl.fallback_original_price,
        available_stock_kg: 0.0,
        min_remaining_shelf_life_hours: null,
        sellable_until: null,
        min_lead_time_days: leadDays,
        preorder_allowed: preorderAllowed,
        origin_tag:
          tpl.tier === 'FLASH_SALE'
            ? 'Langsung dari Hub Bedugul'
            : 'Cold Storage Terpantau',
        highlights: [...tpl.highlights],
        transparency_note: `Belum ada stok ${tpl.title} yang layak jual untuk tanggal ${evalDate}.`,
        source_batch_ids: [],
      }
    }

    const weightedPrice = roundHalfUp(
      matched.reduce(
        (sum, batch) => sum + batch.recommended_price_per_kg * batch.available_kg,
        0
      ) / totalAvailableKg
    )
    const weightedOriginalPrice = roundHalfUp(
      matched.reduce(
        (sum, batch) => sum + batch.normal_price_per_kg * batch.available_kg,
        0
      ) / totalAvailableKg
    )
    const minShelfLife = round1(
      Math.min(...matched.map((batch) => batch.remaining_shelf_life_hours))
    )
    const sellableUntils = matched
      .map((b) => b.sellable_until)
      .filter(Boolean)
      .sort()
    const earliestSellableUntil = sellableUntils[0] || null
    const allInColdStorage = matched.every(
      (batch) => batch.current_location === 'COLD_STORAGE'
    )

    return {
      product_id: tpl.product_id,
      category_code: tpl.category_code,
      title: tpl.title,
      tier: tpl.tier,
      grade: tpl.grade,
      price_per_kg: weightedPrice,
      original_price_per_kg: weightedOriginalPrice,
      available_stock_kg: totalAvailableKg,
      min_remaining_shelf_life_hours: minShelfLife,
      sellable_until: earliestSellableUntil,
      min_lead_time_days: leadDays,
      preorder_allowed: preorderAllowed,
      origin_tag: allInColdStorage
        ? 'Cold Storage Terpantau'
        : 'Langsung dari Hub Bedugul',
      highlights: [...tpl.highlights],
      transparency_note: allInColdStorage
        ? `Disimpan stabil di cold storage mitra. Prediksi sisa kesegaran: ${minShelfLife} jam.`
        : `Siap dikirim langsung dari Hub Bedugul. Prediksi sisa kesegaran: ${minShelfLife} jam.`,
      source_batch_ids: matched.map((batch) => batch.batch_id),
    }
  })

  return stripForbiddenCatalogFields(products)
}

// ==================== BACKFILL PRE-ORDER (BR-16) ====================

function allocateFefoForOrderItem(
  item,
  tier,
  grade,
  deliveryDate,
  neededKg,
  maxFloorPrice = null
) {
  let remaining = roundKg(neededKg)
  if (remaining <= 0) {
    return 0
  }

  mockState.batches.forEach(enrichDynamicBatchFields)

  const candidates = mockState.batches
    .filter(
      (b) =>
        b.status === 'TERSEDIA_DI_KATALOG' &&
        b.storage_route !== 'EKSPOR' &&
        b.category === tier &&
        b.grade === grade &&
        b.available_kg > 0 &&
        b.is_sellable &&
        isBatchSellableAtDate(b, deliveryDate) &&
        (maxFloorPrice === null || b.floor_price_per_kg <= maxFloorPrice)
    )
    .sort((a, b) => a.remaining_shelf_life_hours - b.remaining_shelf_life_hours)

  let allocatedTotal = 0
  candidates.forEach((batch) => {
    if (remaining <= 0) {
      return
    }
    const take = roundKg(Math.min(batch.available_kg, remaining))
    if (take <= 0) {
      return
    }
    batch.available_kg = roundKg(batch.available_kg - take)
    remaining = roundKg(remaining - take)
    allocatedTotal = roundKg(allocatedTotal + take)

    const existingAlloc = item.allocations.find(
      (al) => al.batch_id === batch.batch_id
    )
    if (existingAlloc) {
      existingAlloc.qty_kg = roundKg(existingAlloc.qty_kg + take)
    } else {
      item.allocations.push({ batch_id: batch.batch_id, qty_kg: take })
    }
  })

  return allocatedTotal
}

function isItemInActivePlan(type, id) {
  const activeStatuses = [
    'MENUNGGU_PERSETUJUAN',
    'DIREVISI_AI',
    'DISETUJUI',
    'BERJALAN',
  ]
  return mockState.aiRecommendations.some((rec) => {
    if (!activeStatuses.includes(rec.status)) {
      return false
    }
    return type === 'ORDER'
      ? (rec.order_ids || []).includes(id)
      : (rec.batch_ids || []).includes(id)
  })
}

function runPreOrderBackfill() {
  const todayStr = getWitaDateOnly(getSimNow())
  const candidates = mockState.orders
    .filter(
      (o) =>
        o.order_type === 'PRE_ORDER' &&
        o.delivery_status === 'SEDANG_DISIAPKAN' &&
        Boolean(o.delivery_date) &&
        o.delivery_date >= todayStr &&
        !o.trip_recommendation_id &&
        !isItemInActivePlan('ORDER', o.order_id) &&
        !isOrderFullyAllocated(o)
    )
    .sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    )

  let anyAllocated = false
  candidates.forEach((order) => {
    order.items.forEach((item) => {
      const tpl = CATALOG_TEMPLATES.find((t) => t.product_id === item.product_id)
      if (!tpl) {
        return
      }
      const alreadyAllocated = getOrderAllocatedQtyForItem(item)
      const deficit = roundKg(item.qty_kg - alreadyAllocated)
      if (deficit > 0 && order.delivery_date) {
        const added = allocateFefoForOrderItem(
          item,
          tpl.tier,
          tpl.grade,
          order.delivery_date,
          deficit,
          item.price_per_kg
        )
        if (added > 0) {
          anyAllocated = true
        }
      }
    })
  })

  return anyAllocated
}

// ==================== PERENCANA RUTE DETERMINISTIK (BR-11..BR-14, BR-25) ====================

function permute(items) {
  if (items.length <= 1) {
    return [items]
  }
  const result = []
  for (let i = 0; i < items.length; i += 1) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)]
    permute(rest).forEach((p) => {
      result.push([items[i], ...p])
    })
  }
  return result
}

function computeTripMetricsAndEtas(stops, vehicle, departureTimeIso) {
  let totalDistanceKm = 0
  let currentTimeIso = departureTimeIso
  let currentLoad = 0
  let outboundPeak = 0
  let returnPeak = 0
  let totalCargoKg = 0

  const updatedStops = stops.map((stop, index) => {
    const clonedStop = cloneData(stop)
    clonedStop.stop_no = index + 1

    if (index === 0) {
      clonedStop.eta = currentTimeIso
    } else {
      const prevStop = stops[index - 1]
      const dwell = index === 1 ? 0 : DOMAIN_PARAMS.default_stop_dwell_minutes
      const departPrevIso = addMinutesWitaIso(currentTimeIso, dwell)
      const dist = getDistanceKm(prevStop.location_id, clonedStop.location_id)
      const mins = getTravelMinutes(prevStop.location_id, clonedStop.location_id)
      totalDistanceKm += dist
      currentTimeIso = addMinutesWitaIso(departPrevIso, mins)
      clonedStop.eta = currentTimeIso
    }

    const unloadedKg = roundKg(
      (clonedStop.unloads || []).reduce(
        (sum, item) => sum + Number(item.actual_qty_kg ?? item.qty_kg),
        0
      )
    )
    const loadedKg = roundKg(
      (clonedStop.loads || []).reduce(
        (sum, item) => sum + Number(item.actual_qty_kg ?? item.qty_kg),
        0
      )
    )

    currentLoad = roundKg(Math.max(0, currentLoad - unloadedKg + loadedKg))
    totalCargoKg = roundKg(totalCargoKg + loadedKg)

    if (clonedStop.leg === 'OUTBOUND') {
      outboundPeak = Math.max(outboundPeak, currentLoad)
    } else {
      returnPeak = Math.max(returnPeak, currentLoad)
    }

    return clonedStop
  })

  const peakLoadKg = roundKg(Math.max(outboundPeak, returnPeak))
  const totalCost = roundHalfUp(
    vehicle.base_fee + vehicle.per_km_fee * totalDistanceKm
  )
  const costPerKg =
    totalCargoKg > 0 ? roundHalfUp(totalCost / totalCargoKg) : totalCost
  const outboundUtil = roundHalfUp((outboundPeak / vehicle.capacity_kg) * 100)
  const returnUtil = roundHalfUp((returnPeak / vehicle.capacity_kg) * 100)

  const nonHubStops = updatedStops.filter((s) => s.stop_type !== 'HUB')
  let separateDistance = 0
  nonHubStops.forEach((s) => {
    separateDistance += getDistanceKm('LOC-HUB-01', s.location_id) * 2
  })
  const separateCost =
    nonHubStops.length * vehicle.base_fee +
    separateDistance * vehicle.per_km_fee
  const savingsPercent =
    nonHubStops.length >= 2 && separateCost > 0
      ? Math.max(0, roundHalfUp(((separateCost - totalCost) / separateCost) * 100))
      : null

  return {
    stops: updatedStops,
    estimated_return_time:
      updatedStops[updatedStops.length - 1]?.eta || departureTimeIso,
    metrics: {
      total_distance_km: totalDistanceKm,
      total_cost: totalCost,
      cost_per_kg: costPerKg,
      outbound_load_utilization_percent: outboundUtil,
      return_load_utilization_percent: returnUtil,
      peak_load_kg: peakLoadKg,
      savings_vs_separate_trips_percent: savingsPercent,
    },
  }
}

// BR-14: pembagian biaya proporsional berat dengan pembulatan ROUND_HALF_UP dan selisih ke baris terakhir
function allocateTripCostProportionally(totalCost, weightItems) {
  const totalWeight = roundKg(
    weightItems.reduce((sum, it) => sum + Number(it.qty_kg || 0), 0)
  )
  if (totalWeight <= 0 || weightItems.length === 0) {
    return []
  }
  let assigned = 0
  return weightItems.map((item, idx) => {
    if (idx === weightItems.length - 1) {
      return { ...item, allocated_cost: totalCost - assigned }
    }
    const share = roundHalfUp((totalCost * item.qty_kg) / totalWeight)
    assigned += share
    return { ...item, allocated_cost: share }
  })
}

function buildDeterministicTripPlan({
  tripDate,
  candidateBatches,
  candidateOrders,
  preferredVehicleId = null,
  departureTimeOverride = null,
  rankOffset = 0,
  instruction = null,
  createdBy = 'PENGELOLA',
  trigger = 'MANUAL',
}) {
  const hubLoc = getLocationById('LOC-HUB-01')
  const csLoc = getLocationById('LOC-CS-01')
  const expLoc = getLocationById('LOC-EXP-01')

  const warnings = []
  const unassignedItems = []
  const includedBatchIds = new Set()
  const includedOrderIds = new Set()

  const hubLoads = []
  const outboundUnloadByLoc = new Map()
  const returnCsLoads = []
  const returnBuyerUnloads = []

  const addOutboundUnload = (locId, stopType, locName, cargo) => {
    const key = `${stopType}:${locId}`
    if (!outboundUnloadByLoc.has(key)) {
      outboundUnloadByLoc.set(key, {
        leg: 'OUTBOUND',
        stop_type: stopType,
        location_id: locId,
        location_name: locName,
        loads: [],
        unloads: [],
      })
    }
    outboundUnloadByLoc.get(key).unloads.push(cargo)
  }

  // 1. Batch menuju COLD_STORAGE atau ARMADA_EKSPOR
  candidateBatches.forEach((batch) => {
    if (batch.status === 'MENUNGGU_LOGISTIK' && batch.storage_route === 'COLD_STORAGE') {
      const qty = roundKg(batch.weight_kg)
      includedBatchIds.add(batch.batch_id)
      hubLoads.push({
        cargo_type: 'KE_COLD_STORAGE',
        batch_id: batch.batch_id,
        order_id: null,
        qty_kg: qty,
        actual_qty_kg: null,
      })
      addOutboundUnload(csLoc.location_id, 'COLD_STORAGE', csLoc.name, {
        cargo_type: 'KE_COLD_STORAGE',
        batch_id: batch.batch_id,
        order_id: null,
        qty_kg: qty,
        actual_qty_kg: null,
      })
    } else if (
      batch.status === 'DIALOKASIKAN_EKSPOR' &&
      batch.storage_route === 'EKSPOR'
    ) {
      const qty = roundKg(batch.weight_kg)
      includedBatchIds.add(batch.batch_id)
      hubLoads.push({
        cargo_type: 'KE_ARMADA_EKSPOR',
        batch_id: batch.batch_id,
        order_id: null,
        qty_kg: qty,
        actual_qty_kg: null,
      })
      addOutboundUnload(expLoc.location_id, 'ARMADA_EKSPOR', expLoc.name, {
        cargo_type: 'KE_ARMADA_EKSPOR',
        batch_id: batch.batch_id,
        order_id: null,
        qty_kg: qty,
        actual_qty_kg: null,
      })
    }
  })

  // 2. Pesanan (BR-11, BR-13, BR-20)
  const todayStrForPlan = getWitaDateOnly(getSimNow())
  candidateOrders.forEach((order) => {
    if (
      order.delivery_status === 'MENUNGGU_NEGOSIASI' ||
      order.delivery_status === 'DIBATALKAN'
    ) {
      return
    }
    if (!isOrderFullyAllocated(order)) {
      const isOverdue =
        Boolean(order.delivery_date) && order.delivery_date < todayStrForPlan
      unassignedItems.push({
        type: 'ORDER',
        id: order.order_id,
        reason: isOverdue
          ? 'Tanggal kirim sudah lewat; hubungi pembeli. Alokasi stok belum penuh.'
          : 'Alokasi stok belum penuh (menunggu backfill stok).',
      })
      return
    }

    const buyerLoc = getLocationById(order.delivery_location_id)
    if (!buyerLoc) {
      unassignedItems.push({
        type: 'ORDER',
        id: order.order_id,
        reason: 'Lokasi pembeli tidak ditemukan.',
      })
      return
    }

    const hubAllocs = []
    const csAllocs = []
    let invalidCs = false

    order.items.forEach((item) => {
      ;(item.allocations || []).forEach((al) => {
        const b = getBatchById(al.batch_id)
        if (!b) {
          return
        }
        if (b.current_location === 'COLD_STORAGE') {
          csAllocs.push({ batch: b, qty_kg: roundKg(al.qty_kg) })
        } else if (b.current_location === 'HUB') {
          hubAllocs.push({ batch: b, qty_kg: roundKg(al.qty_kg) })
        } else {
          invalidCs = true
        }
      })
    })

    if (invalidCs) {
      unassignedItems.push({
        type: 'ORDER',
        id: order.order_id,
        reason: 'Batch alokasi belum berada di hub atau cold storage (BR-13).',
      })
      return
    }

    includedOrderIds.add(order.order_id)
    const isMixed = hubAllocs.length > 0 && csAllocs.length > 0
    const isReturn = csAllocs.length > 0

    // Muat stok hub di stop 1 HUB
    hubAllocs.forEach(({ batch, qty_kg }) => {
      includedBatchIds.add(batch.batch_id)
      hubLoads.push({
        cargo_type: 'KE_PEMBELI',
        batch_id: batch.batch_id,
        order_id: order.order_id,
        qty_kg,
        actual_qty_kg: null,
      })
    })

    if (!isReturn) {
      // Murni OUTBOUND dari hub
      hubAllocs.forEach(({ batch, qty_kg }) => {
        addOutboundUnload(buyerLoc.location_id, 'PEMBELI', buyerLoc.name, {
          cargo_type: 'KE_PEMBELI',
          batch_id: batch.batch_id,
          order_id: order.order_id,
          qty_kg,
          actual_qty_kg: null,
        })
      })
    } else {
      // RETURN (murni CS atau campuran hub + CS — BR-11: satu stop di RETURN)
      const unloadsForOrder = []
      hubAllocs.forEach(({ batch, qty_kg }) => {
        unloadsForOrder.push({
          cargo_type: 'KE_PEMBELI',
          batch_id: batch.batch_id,
          order_id: order.order_id,
          qty_kg,
          actual_qty_kg: null,
        })
      })
      csAllocs.forEach(({ batch, qty_kg }) => {
        includedBatchIds.add(batch.batch_id)
        returnCsLoads.push({
          cargo_type: 'DARI_COLD_STORAGE_KE_PEMBELI',
          batch_id: batch.batch_id,
          order_id: order.order_id,
          qty_kg,
          actual_qty_kg: null,
        })
        unloadsForOrder.push({
          cargo_type: 'DARI_COLD_STORAGE_KE_PEMBELI',
          batch_id: batch.batch_id,
          order_id: order.order_id,
          qty_kg,
          actual_qty_kg: null,
        })
      })

      if (isMixed) {
        warnings.push(
          `Pesanan campuran ${order.order_id} dikirim di leg RETURN; stok hub ikut sepanjang perjalanan (BR-11).`
        )
      }

      returnBuyerUnloads.push({
        leg: 'RETURN',
        stop_type: 'PEMBELI',
        location_id: buyerLoc.location_id,
        location_name: buyerLoc.name,
        loads: [],
        unloads: unloadsForOrder,
      })
    }
  })

  if (hubLoads.length === 0 && returnCsLoads.length === 0) {
    return null
  }

  const outboundStopsRaw = Array.from(outboundUnloadByLoc.values())
  const returnStopsRaw = []
  if (returnCsLoads.length > 0) {
    returnStopsRaw.push({
      leg: 'RETURN',
      stop_type: 'COLD_STORAGE',
      location_id: csLoc.location_id,
      location_name: csLoc.name,
      loads: returnCsLoads,
      unloads: [],
    })
  }

  // Batas maksimum 6 stop non-hub
  const maxNonHub = DOMAIN_PARAMS.max_non_hub_stops
  const totalNonHub =
    outboundStopsRaw.length + returnStopsRaw.length + returnBuyerUnloads.length
  if (totalNonHub > maxNonHub) {
    warnings.push(
      `Jumlah stop melebihi batas ${maxNonHub} titik; sebagian tujuan dipangkas ke rencana berikutnya.`
    )
  }

  // Pilih kendaraan (BR-12: peak load <= capacity_kg)
  const outboundLoadTotal = roundKg(
    hubLoads.reduce((sum, c) => sum + c.qty_kg, 0)
  )
  const returnLoadTotal = roundKg(
    returnCsLoads.reduce((sum, c) => sum + c.qty_kg, 0) +
      hubLoads
        .filter((c) =>
          returnBuyerUnloads.some((s) =>
            s.unloads.some((u) => u.order_id && u.order_id === c.order_id)
          )
        )
        .reduce((sum, c) => sum + c.qty_kg, 0)
  )
  const peakNeeded = Math.max(outboundLoadTotal, returnLoadTotal)

  let chosenVehicle = null
  if (preferredVehicleId) {
    chosenVehicle = mockState.vehicles.find(
      (v) => v.vehicle_id === preferredVehicleId
    )
    if (!chosenVehicle) {
      throw createApiError(`Armada ${preferredVehicleId} tidak ditemukan.`, 404)
    }
    if (chosenVehicle.capacity_kg < peakNeeded) {
      throw createApiError(
        `Kapasitas armada ${chosenVehicle.vehicle_id} (${chosenVehicle.capacity_kg} kg) tidak cukup untuk muatan puncak ${peakNeeded} kg.`,
        400
      )
    }
  } else {
    const eligibleVehicles = mockState.vehicles
      .filter((v) => v.is_available && v.capacity_kg >= peakNeeded)
      .sort(
        (a, b) =>
          a.base_fee + a.per_km_fee * 100 - (b.base_fee + b.per_km_fee * 100)
      )
    chosenVehicle =
      eligibleVehicles[0] ||
      mockState.vehicles
        .filter((v) => v.capacity_kg >= peakNeeded)
        .sort((a, b) => a.base_fee - b.base_fee)[0]
  }

  if (!chosenVehicle) {
    throw createApiError(
      `Tidak ada armada dengan kapasitas mencukupi untuk muatan puncak ${peakNeeded} kg.`,
      400
    )
  }

  // Permutasi urutan stop deterministik pada outbound & return buyers
  const outboundPerms =
    outboundStopsRaw.length <= 5
      ? permute(outboundStopsRaw)
      : [outboundStopsRaw]
  const returnBuyerPerms =
    returnBuyerUnloads.length <= 4
      ? permute(returnBuyerUnloads)
      : [returnBuyerUnloads]

  const departureTime =
    departureTimeOverride ||
    (tripDate === getWitaDateOnly(getSimNow())
      ? addHoursWitaIso(getSimNow(), 1)
      : `${tripDate}T07:00:00+08:00`)

  const candidates = []
  outboundPerms.forEach((outSeq) => {
    returnBuyerPerms.forEach((retSeq) => {
      const fullSeq = [
        {
          leg: 'OUTBOUND',
          stop_type: 'HUB',
          location_id: hubLoc.location_id,
          location_name: hubLoc.name,
          status: 'MENUNGGU',
          loads: cloneData(hubLoads),
          unloads: [],
        },
        ...outSeq.map((s) => ({ ...cloneData(s), status: 'MENUNGGU' })),
        ...returnStopsRaw.map((s) => ({ ...cloneData(s), status: 'MENUNGGU' })),
        ...retSeq.map((s) => ({ ...cloneData(s), status: 'MENUNGGU' })),
        {
          leg: 'RETURN',
          stop_type: 'HUB',
          location_id: hubLoc.location_id,
          location_name: hubLoc.name,
          status: 'MENUNGGU',
          loads: [],
          unloads: [],
        },
      ]
      const evaluated = computeTripMetricsAndEtas(
        fullSeq,
        chosenVehicle,
        departureTime
      )
      candidates.push(evaluated)
    })
  })

  candidates.sort(
    (a, b) =>
      a.metrics.total_distance_km - b.metrics.total_distance_km ||
      a.metrics.total_cost - b.metrics.total_cost
  )

  const selected =
    candidates[Math.min(rankOffset, candidates.length - 1)] || candidates[0]

  // Assign stop_id & cargo_id unik
  const stopsWithIds = selected.stops.map((stop) => {
    const stopId = mockState.nextStopId
    mockState.nextStopId += 1
    const loads = (stop.loads || []).map((cargo) => {
      const cargoId = mockState.nextCargoId
      mockState.nextCargoId += 1
      return { cargo_id: cargoId, ...cargo }
    })
    const unloads = (stop.unloads || []).map((cargo) => {
      const cargoId = mockState.nextCargoId
      mockState.nextCargoId += 1
      return { cargo_id: cargoId, ...cargo }
    })
    return {
      stop_id: stopId,
      ...stop,
      loads,
      unloads,
    }
  })

  // Cek peringatan sisa umur simpan saat tiba di pembeli (BR-11)
  stopsWithIds.forEach((stop) => {
    if (stop.stop_type === 'PEMBELI') {
      ;(stop.unloads || []).forEach((cargo) => {
        const batch = getBatchById(cargo.batch_id)
        if (!batch) {
          return
        }
        const rem = projectRemainingShelfLifeAt(batch, stop.eta)
        if (
          rem !== null &&
          rem - DOMAIN_PARAMS.transit_shelf_life_loss_hours <
            DOMAIN_PARAMS.min_remaining_on_arrival_hours
        ) {
          warnings.push(
            `Peringatan kesegaran: ${batch.batch_id} pada pesanan ${cargo.order_id} diproyeksikan tersisa ${rem} jam saat tiba.`
          )
        }
      })
    }
  })

  // Hitung estimasi distribusi biaya proporsional untuk pencatatan internal (BR-14)
  allocateTripCostProportionally(selected.metrics.total_cost, [
    ...hubLoads,
    ...returnCsLoads,
  ])

  const recId = `REC-AI-${mockState.nextRecSeq}`
  mockState.nextRecSeq += 1

  const discussionHistory = []
  if (instruction) {
    discussionHistory.push({
      role: 'HUB',
      message: instruction,
      timestamp: getSimNow(),
    })
    discussionHistory.push({
      role: 'AI',
      message: `Rencana disusun ulang mempertimbangkan instruksi pengelola tanpa melanggar batasan kapasitas dan umur simpan.`,
      timestamp: getSimNow(),
    })
  }

  return {
    recommendation_id: recId,
    created_by: createdBy,
    trigger,
    status: 'MENUNGGU_PERSETUJUAN',
    trip_date: tripDate,
    batch_ids: Array.from(includedBatchIds),
    order_ids: Array.from(includedOrderIds),
    vehicle: {
      vehicle_id: chosenVehicle.vehicle_id,
      vendor_name: chosenVehicle.vendor_name,
      vehicle_type: chosenVehicle.vehicle_type,
      plate_number: chosenVehicle.plate_number,
      capacity_kg: chosenVehicle.capacity_kg,
      has_thermal_box: chosenVehicle.has_thermal_box,
      base_fee: chosenVehicle.base_fee,
      per_km_fee: chosenVehicle.per_km_fee,
    },
    departure_time: departureTime,
    estimated_return_time: selected.estimated_return_time,
    dispatched_at: null,
    completed_at: null,
    stops: stopsWithIds,
    metrics: selected.metrics,
    ai_explanation: `Perjalanan dua arah menggunakan ${chosenVehicle.vehicle_type} (${chosenVehicle.plate_number}) dengan jarak ${selected.metrics.total_distance_km} km dan estimasi biaya ${formatRupiah(
      selected.metrics.total_cost
    )} (${formatRupiah(selected.metrics.cost_per_kg)}/kg).`,
    warnings,
    unassigned_items: unassignedItems,
    is_fallback_mode: false,
    tool_calls: [
      {
        step: 1,
        tool_name: 'get_pending_cargo',
        summary: `${includedBatchIds.size} batch dan ${includedOrderIds.size} pesanan untuk ${tripDate}.`,
        status: 'OK',
        duration_ms: 24,
      },
      {
        step: 2,
        tool_name: 'list_vehicles',
        summary: `${mockState.vehicles.length} armada diperiksa, dipilih ${chosenVehicle.vehicle_id}.`,
        status: 'OK',
        duration_ms: 11,
      },
      {
        step: 3,
        tool_name: 'plan_route',
        summary: `Evaluasi ${candidates.length} kemungkinan urutan, jarak terbaik ${selected.metrics.total_distance_km} km.`,
        status: 'OK',
        duration_ms: 68,
      },
      {
        step: 4,
        tool_name: 'check_constraints',
        summary:
          warnings.length === 0
            ? 'Kapasitas dan sisa umur simpan saat tiba memenuhi syarat.'
            : `${warnings.length} catatan peringatan kesegaran/campuran ditambahkan.`,
        status: 'OK',
        duration_ms: 18,
      },
      {
        step: 5,
        tool_name: 'compute_cost',
        summary: `Total ${formatRupiah(
          selected.metrics.total_cost
        )}, ${formatRupiah(selected.metrics.cost_per_kg)}/kg.`,
        status: 'OK',
        duration_ms: 8,
      },
    ],
    quick_reject_reasons: [...QUICK_REJECT_REASONS],
    discussion_history: discussionHistory,
  }
}

// BR-25: susun/perbarui draf rencana otomatis oleh sistem berdasarkan pickup_deadline
function syncAutomaticTripDraft(trigger) {
  mockState.batches.forEach(enrichDynamicBatchFields)
  const horizonIso = addHoursWitaIso(
    getSimNow(),
    DOMAIN_PARAMS.planning_horizon_hours
  )
  const horizonMs = new Date(horizonIso).getTime()

  const pendingBatches = mockState.batches.filter((b) => {
    if (
      !['MENUNGGU_LOGISTIK', 'DIALOKASIKAN_EKSPOR'].includes(b.status) ||
      b.trip_recommendation_id ||
      isItemInActivePlan('BATCH', b.batch_id)
    ) {
      return false
    }
    const dl = b.pickup_deadline
    return !dl || new Date(dl).getTime() <= horizonMs
  })

  const pendingOrders = mockState.orders.filter((o) => {
    if (
      !['SEDANG_DISIAPKAN', 'SIAP_DIKIRIM'].includes(o.delivery_status) ||
      o.trip_recommendation_id ||
      isItemInActivePlan('ORDER', o.order_id) ||
      !isOrderFullyAllocated(o)
    ) {
      return false
    }
    const dl = getOrderPickupDeadline(o)
    return !dl || new Date(dl).getTime() <= horizonMs
  })

  if (pendingBatches.length === 0 && pendingOrders.length === 0) {
    return []
  }

  // Kelompokkan per trip_date = tanggal(pickup_deadline)
  const groups = new Map()
  const ensureGroup = (dateStr) => {
    if (!groups.has(dateStr)) {
      groups.set(dateStr, { batches: [], orders: [] })
    }
    return groups.get(dateStr)
  }

  pendingBatches.forEach((b) => {
    const dateStr = b.pickup_deadline
      ? getWitaDateOnly(b.pickup_deadline)
      : getWitaDateOnly(getSimNow())
    ensureGroup(dateStr).batches.push(b)
  })
  pendingOrders.forEach((o) => {
    const dateStr = o.delivery_date || getWitaDateOnly(getSimNow())
    ensureGroup(dateStr).orders.push(o)
  })

  const touched = []
  groups.forEach(({ batches, orders }, tripDate) => {
    const existingDraft = mockState.aiRecommendations.find(
      (r) =>
        r.trip_date === tripDate &&
        r.status === 'MENUNGGU_PERSETUJUAN' &&
        r.created_by === 'SISTEM'
    )

    if (existingDraft) {
      // Gabungkan muatan lama di draf + muatan baru lalu hitung ulang draf yang sama
      const mergedBatchIds = new Set([
        ...existingDraft.batch_ids,
        ...batches.map((b) => b.batch_id),
      ])
      const mergedOrderIds = new Set([
        ...existingDraft.order_ids,
        ...orders.map((o) => o.order_id),
      ])
      const mergedBatches = mockState.batches.filter(
        (b) =>
          mergedBatchIds.has(b.batch_id) &&
          ['MENUNGGU_LOGISTIK', 'DIALOKASIKAN_EKSPOR'].includes(b.status)
      )
      const mergedOrders = mockState.orders.filter((o) =>
        mergedOrderIds.has(o.order_id)
      )
      const rebuilt = buildDeterministicTripPlan({
        tripDate,
        candidateBatches: mergedBatches,
        candidateOrders: mergedOrders,
        departureTimeOverride: existingDraft.departure_time,
        createdBy: 'SISTEM',
        trigger,
      })
      if (rebuilt) {
        existingDraft.batch_ids = rebuilt.batch_ids
        existingDraft.order_ids = rebuilt.order_ids
        existingDraft.vehicle = rebuilt.vehicle
        existingDraft.estimated_return_time = rebuilt.estimated_return_time
        existingDraft.stops = rebuilt.stops
        existingDraft.metrics = rebuilt.metrics
        existingDraft.ai_explanation = rebuilt.ai_explanation
        existingDraft.warnings = rebuilt.warnings
        existingDraft.unassigned_items = rebuilt.unassigned_items
        existingDraft.tool_calls = rebuilt.tool_calls
        existingDraft.discussion_history.push({
          role: 'AI',
          message: `Draf diperbarui otomatis (pemicu: ${trigger}) dengan tambahan ${batches.length} batch dan ${orders.length} pesanan.`,
          timestamp: getSimNow(),
        })
        touched.push(existingDraft)
      }
    } else {
      const created = buildDeterministicTripPlan({
        tripDate,
        candidateBatches: batches,
        candidateOrders: orders,
        createdBy: 'SISTEM',
        trigger,
      })
      if (created) {
        mockState.aiRecommendations.unshift(created)
        touched.push(created)
      }
    }
  })

  return touched
}

// ==================== EVALUASI PERJALANAN BERJALAN (§4.2) ====================

function evaluateRunningTrips() {
  const nowMs = new Date(getSimNow()).getTime()
  let shouldBackfill = false

  mockState.aiRecommendations.forEach((rec) => {
    if (rec.status !== 'BERJALAN') {
      return
    }

    rec.stops.forEach((stop) => {
      if (stop.status === 'SELESAI') {
        return
      }
      const etaMs = new Date(stop.eta).getTime()
      if (nowMs < etaMs) {
        return
      }

      stop.status = 'SELESAI'

      // Proses bongkar (unloads)
      ;(stop.unloads || []).forEach((item) => {
        const batch = getBatchById(item.batch_id)

        if (item.cargo_type === 'KE_COLD_STORAGE' && batch) {
          batch.status = 'TERSEDIA_DI_KATALOG'
          batch.current_location = 'COLD_STORAGE'

          if (!batch.monitoring_phase_2_cold_storage) {
            batch.monitoring_phase_2_cold_storage = {
              cold_storage_partner:
                mockState.environment.cold_storage_simulator.partner_name,
              storage_temp_c:
                mockState.environment.cold_storage_simulator.current_temp_c,
              hours_in_storage: 0.0,
              prediction_method: 'Q10_FORMULA',
              remaining_shelf_life_hours: batch.remaining_shelf_life_hours,
            }
          }
          shouldBackfill = true
        }

        if (item.cargo_type === 'KE_ARMADA_EKSPOR' && batch) {
          batch.status = 'DISERAHKAN_KE_ARMADA_EKSPOR'
          batch.current_location = 'ARMADA_EKSPOR'
        }

        if (
          (item.cargo_type === 'KE_PEMBELI' ||
            item.cargo_type === 'DARI_COLD_STORAGE_KE_PEMBELI') &&
          item.order_id
        ) {
          const order = getOrderById(item.order_id)
          if (order) {
            // BR-15 & §4.1 #7: hanya mengisi arrived_at; status TETAP SEDANG_DIKIRIM
            if (!order.arrived_at) {
              order.arrived_at = stop.eta
            }
          }
          if (batch && batch.available_kg === 0) {
            batch.current_location = 'PEMBELI'
          }
        }
      })

      // Proses muat (loads) pada stop COLD_STORAGE (RETURN)
      ;(stop.loads || []).forEach((item) => {
        if (item.cargo_type === 'DARI_COLD_STORAGE_KE_PEMBELI') {
          if (item.order_id) {
            const order = getOrderById(item.order_id)
            // §4.1 #6: pesanan RETURN murni langsung menjadi SEDANG_DIKIRIM saat stop CS muat selesai
            if (
              order &&
              ['SEDANG_DISIAPKAN', 'SIAP_DIKIRIM'].includes(
                order.delivery_status
              )
            ) {
              order.delivery_status = 'SEDANG_DIKIRIM'
              if (!order.dispatched_at) {
                order.dispatched_at = stop.eta
              }
              order.tracking_steps = buildTrackingStepsForOrder(order)
            }
          }
        }
      })
    })

    const allStopsDone = rec.stops.every((s) => s.status === 'SELESAI')
    if (allStopsDone) {
      const lastStop = rec.stops[rec.stops.length - 1]
      rec.status = 'SELESAI'
      rec.completed_at = lastStop?.eta || getSimNow()

      const vehicle = mockState.vehicles.find(
        (v) => v.vehicle_id === rec.vehicle?.vehicle_id
      )
      if (vehicle) {
        vehicle.is_available = true
      }
    }
  })

  if (shouldBackfill) {
    runPreOrderBackfill()
  }
  syncColdStorageCapacityUsed()
}

// ==================== 6.1 SISTEM & SIMULASI ====================

export function isHealthDegraded(health) {
  if (!health || typeof health !== 'object') {
    return true
  }
  return (
    health.status === 'degraded' ||
    health.database === 'unavailable' ||
    (health.status !== undefined && health.status !== 'ok') ||
    (health.database !== undefined && health.database !== 'ok')
  )
}

export async function getHealth() {
  const data = !USE_MOCK_API
    ? await requestApi('/api/health')
    : {
        status: 'ok',
        database: 'ok',
        llm: 'ok',
        bmkg: mockState.environment.weather_bmkg.is_fallback_static
          ? 'fallback'
          : 'ok',
      }

  const degraded = isHealthDegraded(data)
  return {
    ...data,
    is_healthy: !degraded,
    is_degraded: degraded,
  }
}

export async function getEnvironment() {
  if (!USE_MOCK_API) {
    const data = await requestApi('/api/environment')
    return {
      ...data,
      capacity_warning: data?.capacity_warning ?? null,
    }
  }
  evaluateRunningTrips()
  syncColdStorageCapacityUsed()
  const envCopy = cloneData(mockState.environment)
  envCopy.capacity_warning = envCopy.capacity_warning ?? null
  if (envCopy?.weather_bmkg) {
    envCopy.weather_bmkg.attribution = envCopy.weather_bmkg.is_fallback_static
      ? null
      : envCopy.weather_bmkg.attribution ?? 'BMKG'
    if (envCopy.weather_bmkg.wind_speed_kmh === undefined) {
      envCopy.weather_bmkg.wind_speed_kmh = null
    }
    if (envCopy.weather_bmkg.wind_direction === undefined) {
      envCopy.weather_bmkg.wind_direction = null
    }
  }
  return envCopy
}

export async function simulateTemperature(storageTempInput) {
  const storageTempC =
    typeof storageTempInput === 'object' && storageTempInput !== null
      ? Number(storageTempInput.storage_temp_c)
      : Number(storageTempInput)

  if (!Number.isFinite(storageTempC) || storageTempC < -5 || storageTempC > 40) {
    throw createApiError('Suhu harus antara -5 dan 40 °C.', 422)
  }

  if (!USE_MOCK_API) {
    return requestApi('/api/simulate/temperature', {
      method: 'POST',
      body: JSON.stringify({ storage_temp_c: storageTempC }),
    })
  }

  // Ubah suhu cold storage tidak langsung mengurangi sisa umur simpan sebelum advanceTime dijalankan
  mockState.environment.cold_storage_simulator.current_temp_c = round1(storageTempC)

  mockState.batches.forEach((batch) => {
    if (
      batch.storage_route === 'EKSPOR' ||
      batch.current_location !== 'COLD_STORAGE' ||
      batch.remaining_shelf_life_hours === null
    ) {
      return
    }
    if (batch.monitoring_phase_2_cold_storage) {
      batch.monitoring_phase_2_cold_storage.storage_temp_c =
        round1(storageTempC)
    }
    enrichDynamicBatchFields(batch)
  })

  return getBatches()
}

export async function advanceTime(hoursInput) {
  const hours =
    typeof hoursInput === 'object' && hoursInput !== null
      ? Number(hoursInput.hours)
      : Number(hoursInput)

  if (!Number.isFinite(hours) || hours < 1 || hours > 168) {
    throw createApiError('Jumlah jam simulasi harus antara 1 dan 168 jam.', 422)
  }

  if (!USE_MOCK_API) {
    return requestApi('/api/simulate/advance-time', {
      method: 'POST',
      body: JSON.stringify({ hours }),
    })
  }

  const newNow = addHoursWitaIso(getSimNow(), hours)
  mockState.environment.simulated_now = newNow
  mockState.environment.weather_bmkg.last_updated = newNow

  // Hitung ulang umur simpan dua fase (BR-06)
  const ambientTemp = mockState.environment.weather_bmkg.temperature_c
  const csTemp = mockState.environment.cold_storage_simulator.current_temp_c

  mockState.batches.forEach((batch) => {
    if (
      batch.storage_route === 'EKSPOR' ||
      batch.remaining_shelf_life_hours === null ||
      batch.status === 'HABIS_TERJUAL' ||
      batch.status === 'DISERAHKAN_KE_ARMADA_EKSPOR'
    ) {
      return
    }

    if (batch.current_location === 'COLD_STORAGE') {
      const loss = hours * getShelfLifeDrainRate(csTemp)
      batch.remaining_shelf_life_hours = round1(
        Math.max(0, batch.remaining_shelf_life_hours - loss)
      )
      if (batch.monitoring_phase_2_cold_storage) {
        batch.monitoring_phase_2_cold_storage.hours_in_storage = round1(
          batch.monitoring_phase_2_cold_storage.hours_in_storage + hours
        )
        batch.monitoring_phase_2_cold_storage.remaining_shelf_life_hours =
          batch.remaining_shelf_life_hours
      }
    } else if (
      batch.current_location === 'HUB' ||
      batch.current_location === 'DALAM_PERJALANAN'
    ) {
      const loss = hours * getShelfLifeDrainRate(ambientTemp)
      batch.remaining_shelf_life_hours = round1(
        Math.max(0, batch.remaining_shelf_life_hours - loss)
      )
      if (batch.monitoring_phase_1_outside) {
        batch.monitoring_phase_1_outside.hours_outside = round1(
          batch.monitoring_phase_1_outside.hours_outside + hours
        )
        batch.monitoring_phase_1_outside.estimated_shelf_life_after_phase_1_hours =
          batch.remaining_shelf_life_hours
      }
    }

    enrichDynamicBatchFields(batch)
  })

  // Evaluasi stop perjalanan BERJALAN, backfill PRE_ORDER, dan pemicu draf otomatis (BR-25)
  evaluateRunningTrips()
  runPreOrderBackfill()
  syncAutomaticTripDraft('WAKTU')

  return getBatches()
}

export async function resetDemo() {
  if (!USE_MOCK_API) {
    const res = await requestApi('/api/demo/reset', {
      method: 'POST',
    })
    // Reset juga state mock lokal untuk 5 endpoint S8 agar sinkron pada mode hybrid
    mockState = createInitialMockState()
    syncColdStorageCapacityUsed()
    return res
  }

  mockState = createInitialMockState()
  syncColdStorageCapacityUsed()
  return {
    status: 'ok',
    message: 'Data demo dikembalikan ke kondisi awal.',
  }
}

export async function getVehicles() {
  if (!USE_MOCK_API) {
    return requestApi('/api/vehicles')
  }
  evaluateRunningTrips()
  return cloneData(mockState.vehicles)
}

export async function getDeliveryLocations(filters = {}) {
  const locationType =
    typeof filters === 'string' ? filters : filters?.location_type

  if (!USE_MOCK_API) {
    const query = buildQueryString({ location_type: locationType })
    return requestApi(`/api/delivery-locations${query}`)
  }

  let list = [...mockState.deliveryLocations]
  if (locationType) {
    list = list.filter((loc) => loc.location_type === locationType)
  }
  return cloneData(list)
}

// ==================== 6.2 BATCH ====================

export async function getBatches(filters = {}) {
  if (!USE_MOCK_API) {
    const query = buildQueryString(filters)
    return requestApi(`/api/batches${query}`)
  }

  evaluateRunningTrips()
  mockState.batches.forEach(enrichDynamicBatchFields)

  let result = [...mockState.batches]
  if (filters.category) {
    result = result.filter((b) => b.category === filters.category)
  }
  if (filters.status) {
    result = result.filter((b) => b.status === filters.status)
  }
  if (filters.current_location) {
    result = result.filter(
      (b) => b.current_location === filters.current_location
    )
  }

  result.sort(
    (a, b) =>
      new Date(b.intake_time).getTime() - new Date(a.intake_time).getTime()
  )
  return cloneData(result)
}

export async function previewBatchPrice(payload) {
  if (!USE_MOCK_API) {
    return requestApi('/api/batches/price-preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  }

  // Tidak menyimpan state apa pun (§6.2)
  return computePricePreviewInternal(payload)
}

export async function createBatch(payload) {
  const farmerName = String(payload?.farmer_name || '').trim()
  const farmerPhone = String(payload?.farmer_phone || '').trim()
  const weightKg = roundWeight(payload?.weight_kg)

  if (!farmerPhone || !/\d/.test(farmerPhone)) {
    throw createApiError(
      'Nomor telepon petani wajib mengandung minimal 1 digit angka.',
      422
    )
  }
  if (
    payload?.maturity_percent_assumption !== undefined &&
    payload?.maturity_percent_assumption !== null &&
    payload?.maturity_percent_assumption !== ''
  ) {
    const maturityPct = Number(payload.maturity_percent_assumption)
    if (!Number.isFinite(maturityPct) || maturityPct < 0 || maturityPct > 100) {
      throw createApiError(
        'Asumsi persentase kematangan harus berada di rentang 0 sampai 100.',
        422
      )
    }
  }

  const hasIntakeOverride =
    payload?.intake_time !== undefined &&
    payload?.intake_time !== null &&
    String(payload.intake_time).trim() !== ''
  if (hasIntakeOverride && !isValidWitaIso8601(String(payload.intake_time))) {
    throw createApiError(
      'Format intake_time wajib ISO 8601 dengan offset WITA +08:00 (mis. 2026-12-19T09:00:00+08:00).',
      422
    )
  }

  const sanitizedPayload = {
    ...payload,
    farmer_name: farmerName,
    farmer_phone: farmerPhone,
    weight_kg: weightKg,
  }
  if (!hasIntakeOverride) {
    delete sanitizedPayload.intake_time
  } else {
    sanitizedPayload.intake_time = String(payload.intake_time).trim()
  }

  if (!USE_MOCK_API) {
    return requestApi('/api/batches', {
      method: 'POST',
      body: JSON.stringify(sanitizedPayload),
    })
  }

  const grade = sanitizedPayload?.grade
  const maturityLevel = sanitizedPayload?.maturity_level
  const prodCost = Number(sanitizedPayload?.production_cost_per_kg)
  const farmerMargin = Number(sanitizedPayload?.farmer_margin_per_kg)

  if (!farmerName) {
    throw createApiError('Nama petani tidak boleh kosong.', 422)
  }
  if (!Number.isFinite(Number(payload?.weight_kg)) || weightKg <= 0) {
    throw createApiError('Berat setoran harus lebih dari 0 kg.', 422)
  }
  if (!['A', 'B'].includes(grade)) {
    throw createApiError('Grade tidak valid (harus A atau B).', 422)
  }
  if (
    !['SANGAT_MATANG', 'CUKUP_MATANG', 'SIAP_EKSPOR'].includes(maturityLevel)
  ) {
    throw createApiError(
      'Tingkat kematangan tidak valid (SANGAT_MATANG, CUKUP_MATANG, atau SIAP_EKSPOR).',
      422
    )
  }
  if (!Number.isInteger(prodCost) || prodCost <= 0) {
    throw createApiError(
      'Biaya produksi per kg harus berupa angka bulat lebih dari 0.',
      422
    )
  }
  if (!Number.isInteger(farmerMargin) || farmerMargin <= 0) {
    throw createApiError(
      'Margin petani per kg harus berupa angka bulat lebih dari 0.',
      422
    )
  }

  const floorPrice = prodCost + farmerMargin
  if (
    payload?.floor_price_per_kg !== undefined &&
    payload?.floor_price_per_kg !== null &&
    Number(payload.floor_price_per_kg) !== floorPrice
  ) {
    throw createApiError(
      'floor_price_per_kg harus sama dengan production_cost_per_kg + farmer_margin_per_kg.',
      422
    )
  }

  if (payload?.farmer_price_confirmed === undefined) {
    throw createApiError('Konfirmasi harga petani (farmer_price_confirmed) wajib diisi.', 422)
  }
  if (payload.farmer_price_confirmed !== true) {
    throw createApiError('Harga belum dikonfirmasi petani.', 400)
  }

  const todayStr = getWitaDateOnly(getSimNow())
  const exportHandoverDate = payload?.export_handover_date || null
  if (exportHandoverDate !== null) {
    if (!isValidDateString(exportHandoverDate) || exportHandoverDate < todayStr) {
      throw createApiError(
        'Tanggal serah ekspor harus valid dan tidak boleh di masa lalu.',
        422
      )
    }
  }

  const preview = computePricePreviewInternal({
    grade,
    production_cost_per_kg: prodCost,
    farmer_margin_per_kg: farmerMargin,
    final_price_per_kg: payload?.normal_price_per_kg,
    farmer_name: farmerName,
    farmer_phone: farmerPhone,
  })

  const intakeTime = payload?.intake_time || getSimNow()
  const nextSeq = String(mockState.batches.length + 1).padStart(3, '0')
  const batchId = `BATCH-BDG-${nextSeq}`
  const defaultMaturityPercent =
    maturityLevel === 'SANGAT_MATANG'
      ? 95
      : maturityLevel === 'SIAP_EKSPOR'
      ? 70
      : 85

  const initialHours =
    DOMAIN_PARAMS.initial_shelf_life_hours[maturityLevel] ?? 180.0
  const initialCategory = getCategoryByShelfLife(initialHours)
  const flashSchedule = preview.flash_sale_schedule

  const newBatch = {
    batch_id: batchId,
    farmer_name: farmerName,
    farmer_phone: farmerPhone,
    intake_time: intakeTime,
    weight_kg: weightKg,
    total_shrinkage_kg: 0.0,
    total_offline_sold_kg: 0.0,
    available_kg: weightKg,
    grade,
    maturity_level: maturityLevel,
    maturity_percent_assumption:
      payload?.maturity_percent_assumption ?? defaultMaturityPercent,
    production_cost_per_kg: prodCost,
    farmer_margin_per_kg: farmerMargin,
    floor_price_per_kg: floorPrice,
    upper_bound_price_per_kg: preview.recommended_price_per_kg,
    normal_price_per_kg: preview.final_price_per_kg,
    flash_sale_price_per_kg: null,
    recommended_price_per_kg: preview.final_price_per_kg,
    price_source: 'AUTO',
    flash_sale_schedule: flashSchedule,
    farmer_price_confirmed_at: getSimNow(),
    farmer_price_confirmation_notes:
      payload?.farmer_price_confirmation_notes || null,
    estimated_logistics_and_storage_cost_per_kg:
      DOMAIN_PARAMS.c_logistik_per_kg,
    hub_net_margin_per_kg: 0,
    is_at_floor_price: false,
    storage_route: null,
    routing_note: 'Menunggu keputusan alokasi pengelola hub.',
    current_location: 'HUB',
    trip_recommendation_id: null,
    monitoring_phase_1_outside: {
      source: mockState.environment.weather_bmkg.is_fallback_static
        ? 'STATIC_FALLBACK'
        : 'BMKG_API',
      ambient_temp_c: mockState.environment.weather_bmkg.temperature_c,
      humidity_percent: mockState.environment.weather_bmkg.humidity_percent,
      hours_outside: 0.0,
      estimated_shelf_life_after_phase_1_hours: initialHours,
    },
    monitoring_phase_2_cold_storage: null,
    remaining_shelf_life_hours: initialHours,
    category: initialCategory,
    status: 'MENUNGGU_KEPUTUSAN_ALOKASI',
    routing_decision_status: 'MENUNGGU_KEPUTUSAN',
    routing_decision_reason: null,
    routing_decided_at: null,
    export_handover_date: exportHandoverDate,
    pickup_deadline: null,
    is_sellable: true,
    sellable_until: null,
    routing_recommendation: null,
    hub_advisory: null,
    hub_advisory_message: null,
  }

  enrichDynamicBatchFields(newBatch)
  newBatch.routing_recommendation = buildRoutingRecommendation(newBatch)

  mockState.batches.unshift(newBatch)
  return cloneData(newBatch)
}

function batchHasActiveOrderAllocations(batchId) {
  return mockState.orders.some(
    (order) =>
      order.delivery_status !== 'SELESAI' &&
      order.delivery_status !== 'DIBATALKAN' &&
      order.items.some((item) =>
        (item.allocations || []).some(
          (al) => al.batch_id === batchId && Number(al.qty_kg || 0) > 0
        )
      )
  )
}

export async function submitRoutingDecisions(payload) {
  const decisions = Array.isArray(payload) ? payload : payload?.decisions

  if (!USE_MOCK_API) {
    return requestApi('/api/batches/routing-decisions', {
      method: 'POST',
      body: JSON.stringify({ decisions }),
    })
  }

  if (!Array.isArray(decisions) || decisions.length === 0) {
    throw createApiError('Daftar keputusan alokasi tidak boleh kosong.', 422)
  }

  // Validasi semua keputusan terlebih dahulu agar bersifat atomik (BR-24)
  const validated = decisions.map((decision) => {
    const batch = getBatchById(decision?.batch_id)
    if (!batch) {
      throw createApiError(
        `Batch ${decision?.batch_id} tidak ditemukan.`,
        404
      )
    }

    const route = decision?.route
    const reason = decision?.reason ?? null
    if (reason !== null && String(reason).length > 300) {
      throw createApiError('Alasan keputusan maksimal 300 karakter.', 422)
    }

    // Jika keputusan ulang, pastikan syarat BR-24 terpenuhi
    if (batch.status !== 'MENUNGGU_KEPUTUSAN_ALOKASI') {
      if (
        batch.current_location !== 'HUB' ||
        batch.trip_recommendation_id !== null ||
        isItemInActivePlan('BATCH', batch.batch_id) ||
        batchHasActiveOrderAllocations(batch.batch_id)
      ) {
        throw createApiError(
          'Batch tidak dapat dialihkan: masih ada pesanan aktif atau sudah masuk rencana.',
          400
        )
      }
    }

    const rec =
      batch.routing_recommendation || buildRoutingRecommendation(batch)
    batch.routing_recommendation = rec

    if (!rec.allowed_routes.includes(route)) {
      throw createApiError(
        'Rute tidak diizinkan untuk tingkat kematangan ini.',
        400
      )
    }

    const chosenOption = rec.options.find((opt) => opt.route === route)
    if (chosenOption && !chosenOption.feasible) {
      const blockerText =
        (chosenOption.blockers || []).join('; ') || 'tidak memenuhi syarat kelayakan'
      throw createApiError(`Rute tidak aman: ${blockerText}`, 400)
    }

    return { batch, route, reason, rec }
  })

  // Terapkan seluruh perubahan secara atomik
  const updatedBatches = []
  let hasDirectSell = false

  validated.forEach(({ batch, route, reason, rec }) => {
    batch.storage_route = route
    batch.routing_decision_status =
      route === rec.recommended_route ? 'DISETUJUI' : 'DIUBAH'
    batch.routing_decision_reason = reason
    batch.routing_decided_at = getSimNow()
    batch.hub_advisory = null
    batch.hub_advisory_message = null

    if (route === 'LANGSUNG_JUAL') {
      batch.status = 'TERSEDIA_DI_KATALOG'
      batch.current_location = 'HUB'
      batch.routing_note = 'Diputuskan langsung jual dari Hub Bedugul.'
      hasDirectSell = true
    } else if (route === 'COLD_STORAGE') {
      batch.status = 'MENUNGGU_LOGISTIK'
      batch.current_location = 'HUB'
      batch.routing_note =
        'Diputuskan menuju Cold Storage Mitra Tabanan; menunggu penjemputan.'
    } else if (route === 'EKSPOR') {
      batch.status = 'DIALOKASIKAN_EKSPOR'
      batch.current_location = 'HUB'
      batch.category = null
      batch.flash_sale_schedule = null
      batch.remaining_shelf_life_hours = null
      batch.available_kg = 0.0
      batch.monitoring_phase_1_outside = null
      batch.monitoring_phase_2_cold_storage = null
      batch.export_handover_date =
        batch.export_handover_date ||
        addDaysWita(
          batch.intake_time,
          DOMAIN_PARAMS.export_default_handover_days
        )
      batch.routing_note =
        'Diputuskan ekspor: tidak masuk katalog lokal, menunggu serah armada ekspor.'
    }

    enrichDynamicBatchFields(batch)
    updatedBatches.push(batch)
  })

  if (hasDirectSell) {
    runPreOrderBackfill()
  }

  // Picu penyusunan draf rencana otomatis (BR-25)
  syncAutomaticTripDraft('ALOKASI_BATCH')

  return cloneData(updatedBatches)
}

export async function updateBatchPrice(batchId, payload) {
  const body =
    typeof payload === 'object' && payload !== null
      ? payload
      : { price_per_kg: payload }

  if (!USE_MOCK_API) {
    return requestApi(`/api/batches/${encodeURIComponent(batchId)}/price`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    })
  }

  const batch = getBatchById(batchId)
  if (!batch) {
    throw createApiError(`Batch ${batchId} tidak ditemukan.`, 404)
  }
  const disabledReason = getUpdatePriceDisabledReason(batch)
  if (disabledReason) {
    throw createApiError(disabledReason, 400)
  }

  if (body.farmer_price_confirmed === undefined) {
    throw createApiError(
      'Konfirmasi perubahan harga petani (farmer_price_confirmed) wajib diisi.',
      422
    )
  }
  if (body.farmer_price_confirmed !== true) {
    throw createApiError('Perubahan harga belum dikonfirmasi petani.', 400)
  }

  const nextPrice = Number(body.price_per_kg)
  if (!Number.isInteger(nextPrice) || nextPrice <= 0) {
    throw createApiError(
      'Harga jual per kg harus berupa angka bulat positif.',
      422
    )
  }
  if (nextPrice < batch.floor_price_per_kg) {
    throw createApiError(
      `Harga jual tidak boleh di bawah harga dasar petani (${formatRupiah(
        batch.floor_price_per_kg
      )}).`,
      400
    )
  }

  batch.recommended_price_per_kg = nextPrice
  batch.price_source = 'MANUAL'
  batch.farmer_price_confirmed_at = getSimNow()
  enrichDynamicBatchFields(batch)

  return cloneData(batch)
}

export async function recordOfflineSale(batchId, payload) {
  const sanitizedPayload = {
    ...payload,
    qty_kg: roundWeight(payload?.qty_kg),
  }

  if (!USE_MOCK_API) {
    return requestApi(
      `/api/batches/${encodeURIComponent(batchId)}/offline-sale`,
      {
        method: 'POST',
        body: JSON.stringify(sanitizedPayload),
      }
    )
  }

  const batch = getBatchById(batchId)
  if (!batch) {
    throw createApiError(`Batch ${batchId} tidak ditemukan.`, 404)
  }
  if (
    batch.trip_recommendation_id !== null &&
    batch.trip_recommendation_id !== undefined &&
    batch.trip_recommendation_id !== ''
  ) {
    throw createApiError('Batch sudah masuk rencana pengiriman.', 400)
  }
  if (batch.current_location !== 'HUB') {
    throw createApiError(
      'Penjualan offline hanya dapat dicatat untuk stok bebas yang berada di HUB.',
      400
    )
  }
  if (!canRecordOfflineSale(batch)) {
    throw createApiError(
      'Penjualan offline hanya dapat dicatat jika batch berada di HUB, memiliki stok bebas, belum masuk rencana pengiriman, dan berstatus TERSEDIA_DI_KATALOG atau MENUNGGU_LOGISTIK.',
      400
    )
  }

  const qtyKg = sanitizedPayload.qty_kg
  if (!Number.isFinite(qtyKg) || qtyKg <= 0) {
    throw createApiError('Jumlah penjualan offline harus lebih dari 0 kg.', 422)
  }
  if (qtyKg > batch.available_kg) {
    throw createApiError('Jumlah melebihi stok bebas.', 400)
  }

  batch.available_kg = roundKg(batch.available_kg - qtyKg)
  batch.total_offline_sold_kg = roundKg(batch.total_offline_sold_kg + qtyKg)

  if (batch.available_kg === 0 && !batchHasActiveOrderAllocations(batch.batch_id)) {
    batch.status = 'HABIS_TERJUAL'
  }

  enrichDynamicBatchFields(batch)
  return cloneData(batch)
}

export async function reweighBatch(batchId, payload) {
  const sanitizedPayload = {
    ...payload,
    expected_kg: roundWeight(payload?.expected_kg),
    actual_kg: roundWeight(payload?.actual_kg),
  }

  if (!USE_MOCK_API) {
    return requestApi(`/api/batches/${encodeURIComponent(batchId)}/reweigh`, {
      method: 'POST',
      body: JSON.stringify(sanitizedPayload),
    })
  }

  const batch = getBatchById(batchId)
  if (!batch) {
    throw createApiError(`Batch ${batchId} tidak ditemukan.`, 404)
  }

  const recordedLocation = sanitizedPayload?.recorded_location
  const reason = sanitizedPayload?.reason
  const expectedKg = sanitizedPayload.expected_kg
  const actualKg = sanitizedPayload.actual_kg
  const orderId = sanitizedPayload?.order_id || null
  const orderItemId =
    sanitizedPayload?.order_item_id !== undefined &&
    sanitizedPayload?.order_item_id !== null
      ? Number(sanitizedPayload.order_item_id)
      : null
  const tripStopId =
    payload?.trip_stop_id !== undefined && payload?.trip_stop_id !== null
      ? Number(payload.trip_stop_id)
      : null
  const tripStopCargoId =
    payload?.trip_stop_cargo_id !== undefined &&
    payload?.trip_stop_cargo_id !== null
      ? Number(payload.trip_stop_cargo_id)
      : null
  const notes = payload?.notes || null

  if (!['HUB', 'COLD_STORAGE'].includes(recordedLocation)) {
    throw createApiError(
      'Lokasi penimbangan harus HUB atau COLD_STORAGE.',
      422
    )
  }
  if (recordedLocation !== batch.current_location) {
    throw createApiError(
      'Lokasi timbang tidak sesuai dengan lokasi batch saat ini.',
      400
    )
  }
  if (
    !['PENYUSUTAN_ALAMI', 'RUSAK_SORTIR', 'KOREKSI_TIMBANG'].includes(reason)
  ) {
    throw createApiError('Alasan penyusutan tidak valid.', 422)
  }
  if (!Number.isFinite(actualKg) || actualKg < 0) {
    throw createApiError('Berat aktual tidak boleh negatif.', 422)
  }
  if (!Number.isFinite(expectedKg) || expectedKg <= 0) {
    throw createApiError('Berat tercatat harus lebih dari 0 kg.', 422)
  }
  if (actualKg > expectedKg) {
    throw createApiError(
      'Berat aktual tidak boleh melebihi berat tercatat.',
      400
    )
  }
  if (actualKg === expectedKg) {
    throw createApiError('Tidak ada selisih berat untuk dicatat.', 400)
  }

  const shrinkageKg = roundKg(expectedKg - actualKg)

  // Validasi trip_stop_id & trip_stop_cargo_id bila diberikan
  let matchedCargo = null
  if (tripStopId !== null) {
    let foundStop = null
    mockState.aiRecommendations.forEach((rec) => {
      const s = (rec.stops || []).find((st) => st.stop_id === tripStopId)
      if (s) {
        foundStop = s
      }
    })
    if (!foundStop) {
      throw createApiError(`Stop perjalanan ${tripStopId} tidak ditemukan.`, 404)
    }
    if (tripStopCargoId !== null) {
      matchedCargo = [
        ...(foundStop.loads || []),
        ...(foundStop.unloads || []),
      ].find((c) => c.cargo_id === tripStopCargoId)
      if (!matchedCargo) {
        throw createApiError(
          `Muatan ${tripStopCargoId} tidak ditemukan pada stop ${tripStopId}.`,
          404
        )
      }
      if (
        matchedCargo.batch_id !== batchId ||
        (orderId && matchedCargo.order_id !== orderId)
      ) {
        throw createApiError(
          'trip_stop_cargo_id tidak cocok dengan batch atau pesanan terkait.',
          400
        )
      }
    }
  } else if (tripStopCargoId !== null) {
    mockState.aiRecommendations.forEach((rec) => {
      ;(rec.stops || []).forEach((st) => {
        const c = [...(st.loads || []), ...(st.unloads || [])].find(
          (item) => item.cargo_id === tripStopCargoId
        )
        if (c) {
          matchedCargo = c
        }
      })
    })
    if (!matchedCargo) {
      throw createApiError(`Muatan ${tripStopCargoId} tidak ditemukan.`, 404)
    }
    if (
      matchedCargo.batch_id !== batchId ||
      (orderId && matchedCargo.order_id !== orderId)
    ) {
      throw createApiError(
        'trip_stop_cargo_id tidak cocok dengan batch atau pesanan terkait.',
        400
      )
    }
  }

  if (matchedCargo) {
    const cargoCurrentKg = roundKg(
      matchedCargo.actual_qty_kg !== null &&
        matchedCargo.actual_qty_kg !== undefined
        ? matchedCargo.actual_qty_kg
        : matchedCargo.qty_kg
    )
    if (Math.abs(expectedKg - cargoCurrentKg) > 1e-6) {
      throw createApiError(
        'Berat tercatat tidak sama dengan berat muatan.',
        400
      )
    }
    if (actualKg > cargoCurrentKg + 1e-6) {
      throw createApiError('Berat aktual melebihi berat muatan.', 400)
    }
  }

  let updatedOrder = null
  let shortageKg
  const warnings = []

  if (orderId) {
    const order = getOrderById(orderId)
    if (!order) {
      throw createApiError(`Pesanan ${orderId} tidak ditemukan.`, 404)
    }
    if (order.delivery_status === 'SELESAI') {
      throw createApiError(
        'Pesanan sudah SELESAI dan tidak dapat ditimbang ulang.',
        400
      )
    }
    if (order.delivery_status === 'DIBATALKAN') {
      throw createApiError(
        'Pesanan sudah DIBATALKAN dan tidak dapat ditimbang ulang.',
        400
      )
    }

    let matchedItem = null
    let matchedAlloc = null
    order.items.forEach((item) => {
      const al = (item.allocations || []).find((a) => a.batch_id === batchId)
      if (al && !matchedAlloc) {
        matchedItem = item
        matchedAlloc = al
      }
    })

    if (!matchedAlloc || Math.abs(matchedAlloc.qty_kg - expectedKg) > 1e-6) {
      throw createApiError(
        'Berat tercatat (expected_kg) tidak sama dengan alokasi pesanan saat ini.',
        400
      )
    }

    // BR-19 (c), (d), (e), (f): kurangi alokasi, JANGAN sentuh available_kg, tanpa top-up FEFO
    const prevBillableItemKg = roundKg(
      matchedItem.actual_qty_kg !== null &&
        matchedItem.actual_qty_kg !== undefined
        ? matchedItem.actual_qty_kg
        : matchedItem.qty_kg
    )
    matchedAlloc.qty_kg = roundKg(matchedAlloc.qty_kg - shrinkageKg)
    batch.total_shrinkage_kg = roundKg(batch.total_shrinkage_kg + shrinkageKg)

    const totalAllocatedItemKg = getOrderAllocatedQtyForItem(matchedItem)
    const nextBillableItemKg = roundKg(
      Math.max(totalAllocatedItemKg, prevBillableItemKg - shrinkageKg)
    )
    matchedItem.actual_qty_kg = nextBillableItemKg
    recomputeOrderTotals(order)

    shortageKg = roundKg(matchedItem.qty_kg - nextBillableItemKg)
    const waitingBackfillKg = roundKg(
      Math.max(0, nextBillableItemKg - totalAllocatedItemKg)
    )
    if (order.order_type === 'PRE_ORDER' && waitingBackfillKg > 0.001) {
      warnings.push(
        `Pesanan ${order.order_id} mengalami susut ${shrinkageKg} kg (teralokasi ${totalAllocatedItemKg} kg, menunggu backfill ${waitingBackfillKg} kg dari ${matchedItem.qty_kg} kg dipesan). Tagihan disesuaikan.`
      )
    } else {
      warnings.push(
        `Pesanan ${order.order_id} menerima ${totalAllocatedItemKg} kg dari ${matchedItem.qty_kg} kg dipesan (susut ${shrinkageKg} kg). Tagihan disesuaikan.`
      )
    }
    updatedOrder = serializeOrder(order)
  } else {
    // BR-19 (b): stok bebas
    if (expectedKg > batch.available_kg) {
      throw createApiError(
        'Berat tercatat melebihi stok bebas (available_kg) batch.',
        400
      )
    }
    batch.available_kg = roundKg(batch.available_kg - shrinkageKg)
    batch.total_shrinkage_kg = roundKg(batch.total_shrinkage_kg + shrinkageKg)
    shortageKg = 0.0
  }

  if (matchedCargo) {
    matchedCargo.actual_qty_kg = actualKg
  }

  if (
    batch.available_kg === 0 &&
    !batchHasActiveOrderAllocations(batch.batch_id)
  ) {
    batch.status = 'HABIS_TERJUAL'
  }

  const log = {
    log_id: mockState.nextLogId,
    batch_id: batchId,
    order_id: orderId,
    order_item_id: orderItemId,
    trip_stop_id: tripStopId,
    trip_stop_cargo_id: tripStopCargoId,
    recorded_location: recordedLocation,
    expected_kg: expectedKg,
    actual_kg: actualKg,
    shrinkage_kg: shrinkageKg,
    reason,
    notes,
    recorded_at: getSimNow(),
  }
  mockState.nextLogId += 1
  mockState.weightLogs.unshift(log)

  enrichDynamicBatchFields(batch)
  syncColdStorageCapacityUsed()

  return {
    log: cloneData(log),
    batch: cloneData(batch),
    order: updatedOrder,
    shortage_kg: shortageKg,
    warnings,
  }
}

export async function getBatchWeightLogs(batchId) {
  if (!USE_MOCK_API) {
    return requestApi(`/api/batches/${encodeURIComponent(batchId)}/weight-logs`)
  }

  const batch = getBatchById(batchId)
  if (!batch) {
    throw createApiError(`Batch ${batchId} tidak ditemukan.`, 404)
  }

  const logs = mockState.weightLogs
    .filter((log) => log.batch_id === batchId)
    .sort(
      (a, b) =>
        new Date(b.recorded_at).getTime() - new Date(a.recorded_at).getTime()
    )
  return cloneData(logs)
}

// ==================== 6.3 RENCANA PERJALANAN & OPERASIONAL ====================

export async function getAiRecommendations(filters = {}) {
  const status = typeof filters === 'string' ? filters : filters?.status

  if (!USE_MOCK_API) {
    const query = buildQueryString({ status })
    return requestApi(`/api/ai/recommendations${query}`)
  }

  evaluateRunningTrips()

  let result = [...mockState.aiRecommendations]
  if (status) {
    result = result.filter((r) => r.status === status)
  }
  return cloneData(result)
}

export async function generateRecommendation(payload = {}) {
  // TODO(S8): sambungkan ke backend saat S8 siap
  // Endpoint POST /api/ai/recommendations/generate belum tersedia di backend (irisan S8);
  // tetap gunakan jalur mock lokal pada mode hybrid VITE_USE_MOCK=false.

  evaluateRunningTrips()
  mockState.batches.forEach(enrichDynamicBatchFields)

  const instruction =
    payload?.instruction !== undefined && payload?.instruction !== null
      ? String(payload.instruction).trim()
      : null
  if (instruction && instruction.length > 300) {
    throw createApiError('Instruksi maksimal 300 karakter.', 422)
  }

  const replaceId = payload?.replace_recommendation_id || null
  let replacedRec = null
  if (replaceId) {
    replacedRec = mockState.aiRecommendations.find(
      (r) => r.recommendation_id === replaceId
    )
    if (!replacedRec) {
      throw createApiError(`Rencana ${replaceId} tidak ditemukan.`, 404)
    }
    if (
      !['MENUNGGU_PERSETUJUAN', 'DIREVISI_AI'].includes(replacedRec.status)
    ) {
      throw createApiError(
        'Hanya draf berstatus MENUNGGU_PERSETUJUAN atau DIREVISI_AI yang dapat disusun ulang.',
        400
      )
    }
  }

  // Periksa conflict dengan rencana aktif lain (kecuali yang sedang diganti)
  const activeOtherPlans = mockState.aiRecommendations.filter(
    (r) =>
      r.recommendation_id !== replaceId &&
      ['MENUNGGU_PERSETUJUAN', 'DIREVISI_AI', 'DISETUJUI', 'BERJALAN'].includes(
        r.status
      )
  )

  const findBlockingPlan = (type, id) =>
    activeOtherPlans.find((r) =>
      type === 'ORDER'
        ? (r.order_ids || []).includes(id)
        : (r.batch_ids || []).includes(id)
    )

  let tripDate = payload?.trip_date || null
  if (!tripDate) {
    const upcomingOrderDates = mockState.orders
      .filter(
        (o) =>
          ['SEDANG_DISIAPKAN', 'SIAP_DIKIRIM'].includes(o.delivery_status) &&
          o.delivery_date &&
          !findBlockingPlan('ORDER', o.order_id)
      )
      .map((o) => o.delivery_date)
      .sort()
    tripDate =
      replacedRec?.trip_date ||
      upcomingOrderDates[0] ||
      getWitaDateOnly(getSimNow())
  }

  const requestedBatchIds = Array.isArray(payload?.batch_ids)
    ? payload.batch_ids
    : []
  const requestedOrderIds = Array.isArray(payload?.order_ids)
    ? payload.order_ids
    : []

  let candidateBatches = []
  let candidateOrders = []

  if (requestedBatchIds.length > 0 || requestedOrderIds.length > 0) {
    requestedBatchIds.forEach((bId) => {
      const blocking = findBlockingPlan('BATCH', bId)
      if (blocking) {
        throw createApiError(
          `${bId} sudah termasuk dalam rencana ${blocking.recommendation_id}.`,
          400
        )
      }
      const batch = getBatchById(bId)
      if (!batch) {
        throw createApiError(`Batch ${bId} tidak ditemukan.`, 404)
      }
      candidateBatches.push(batch)
    })

    requestedOrderIds.forEach((oId) => {
      const blocking = findBlockingPlan('ORDER', oId)
      if (blocking) {
        throw createApiError(
          `${oId} sudah termasuk dalam rencana ${blocking.recommendation_id}.`,
          400
        )
      }
      const order = getOrderById(oId)
      if (!order) {
        throw createApiError(`Pesanan ${oId} tidak ditemukan.`, 404)
      }
      candidateOrders.push(order)
    })
  } else {
    candidateBatches = mockState.batches.filter(
      (b) =>
        ['MENUNGGU_LOGISTIK', 'DIALOKASIKAN_EKSPOR'].includes(b.status) &&
        !findBlockingPlan('BATCH', b.batch_id)
    )
    candidateOrders = mockState.orders.filter(
      (o) =>
        ['SEDANG_DISIAPKAN', 'SIAP_DIKIRIM'].includes(o.delivery_status) &&
        o.delivery_date === tripDate &&
        !findBlockingPlan('ORDER', o.order_id)
    )
  }

  const created = buildDeterministicTripPlan({
    tripDate,
    candidateBatches,
    candidateOrders,
    preferredVehicleId: payload?.vehicle_id || null,
    instruction,
    createdBy: 'PENGELOLA',
    trigger: 'MANUAL',
  })

  if (!created) {
    throw createApiError(
      'Tidak ada muatan yang perlu diangkut untuk tanggal tersebut.',
      400
    )
  }

  // Jika mengganti draf lama, tandai draf lama DITOLAK dan lepas tautan sementara
  if (replacedRec) {
    replacedRec.status = 'DITOLAK'
    replacedRec.discussion_history.push({
      role: 'HUB',
      message: 'Disusun ulang oleh pengelola.',
      timestamp: getSimNow(),
    })
    mockState.orders.forEach((o) => {
      if (o.trip_recommendation_id === replacedRec.recommendation_id) {
        o.trip_recommendation_id = null
        o.delivery_leg = null
      }
    })
    mockState.batches.forEach((b) => {
      if (b.trip_recommendation_id === replacedRec.recommendation_id) {
        b.trip_recommendation_id = null
      }
    })
  }

  mockState.aiRecommendations.unshift(created)
  return cloneData(created)
}

export async function approveRecommendation(recommendationId) {
  // TODO(S8): sambungkan ke backend saat S8 siap
  // Endpoint POST /api/ai/recommendations/{id}/approve belum tersedia di backend (irisan S8);
  // tetap gunakan jalur mock lokal pada mode hybrid VITE_USE_MOCK=false.

  const rec = mockState.aiRecommendations.find(
    (r) => r.recommendation_id === recommendationId
  )
  if (!rec) {
    throw createApiError(`Rencana ${recommendationId} tidak ditemukan.`, 404)
  }
  if (rec.status === 'DISETUJUI' || rec.status === 'BERJALAN' || rec.status === 'SELESAI') {
    throw createApiError('Rencana ini sudah disetujui.', 400)
  }
  if (rec.status === 'DITOLAK') {
    throw createApiError('Rencana ini sudah ditolak.', 400)
  }

  rec.status = 'DISETUJUI'

  const vehicle = mockState.vehicles.find(
    (v) => v.vehicle_id === rec.vehicle?.vehicle_id
  )
  if (vehicle) {
    vehicle.is_available = false
  }

  // §4.2: tautkan pesanan dan batch ke rencana (status pesanan tidak berubah)
  ;(rec.order_ids || []).forEach((orderId) => {
    const order = getOrderById(orderId)
    if (!order) {
      return
    }
    order.trip_recommendation_id = rec.recommendation_id
    const unloadStop = rec.stops.find(
      (s) =>
        s.stop_type === 'PEMBELI' &&
        (s.unloads || []).some((u) => u.order_id === orderId)
    )
    order.delivery_leg = unloadStop?.leg || determineOrderDeliveryLeg(order)
  })

  ;(rec.batch_ids || []).forEach((batchId) => {
    const batch = getBatchById(batchId)
    if (
      batch &&
      ['MENUNGGU_LOGISTIK', 'DIALOKASIKAN_EKSPOR'].includes(batch.status)
    ) {
      batch.trip_recommendation_id = rec.recommendation_id
    }
  })

  return cloneData(rec)
}

export async function rejectRecommendation(recommendationId, payload) {
  const reason =
    typeof payload === 'string'
      ? payload.trim()
      : String(payload?.reason || '').trim()

  // TODO(S8): sambungkan ke backend saat S8 siap
  // Endpoint POST /api/ai/recommendations/{id}/reject belum tersedia di backend (irisan S8);
  // tetap gunakan jalur mock lokal pada mode hybrid VITE_USE_MOCK=false.

  if (!reason || reason.length > 300) {
    throw createApiError(
      'Alasan penolakan harus diisi (1 hingga 300 karakter).',
      422
    )
  }

  const rec = mockState.aiRecommendations.find(
    (r) => r.recommendation_id === recommendationId
  )
  if (!rec) {
    throw createApiError(`Rencana ${recommendationId} tidak ditemukan.`, 404)
  }
  if (!['MENUNGGU_PERSETUJUAN', 'DIREVISI_AI'].includes(rec.status)) {
    throw createApiError(
      'Rencana yang sudah disetujui tidak bisa ditolak.',
      400
    )
  }

  const lowerReason = reason.toLowerCase()
  const peakLoad = rec.metrics?.peak_load_kg || 0
  let revised = false
  let aiReply = ''

  // Cadangan deterministik wajib (§6.3)
  if (lowerReason.includes('biaya') || lowerReason.includes('mahal')) {
    const cheaper = mockState.vehicles
      .filter(
        (v) =>
          v.vehicle_id !== rec.vehicle.vehicle_id &&
          v.capacity_kg >= peakLoad &&
          v.base_fee + v.per_km_fee * rec.metrics.total_distance_km <
            rec.metrics.total_cost
      )
      .sort((a, b) => a.base_fee - b.base_fee)[0]

    if (cheaper) {
      rec.vehicle = {
        vehicle_id: cheaper.vehicle_id,
        vendor_name: cheaper.vendor_name,
        vehicle_type: cheaper.vehicle_type,
        plate_number: cheaper.plate_number,
        capacity_kg: cheaper.capacity_kg,
        has_thermal_box: cheaper.has_thermal_box,
        base_fee: cheaper.base_fee,
        per_km_fee: cheaper.per_km_fee,
      }
      const recomputed = computeTripMetricsAndEtas(
        rec.stops,
        rec.vehicle,
        rec.departure_time
      )
      rec.stops = recomputed.stops
      rec.estimated_return_time = recomputed.estimated_return_time
      rec.metrics = recomputed.metrics
      revised = true
      aiReply = `Armada dialihkan ke ${cheaper.vehicle_type} (${cheaper.plate_number}) yang lebih hemat menjadi ${formatRupiah(
        rec.metrics.total_cost
      )}.`
    }
  } else if (
    lowerReason.includes('jadwal') ||
    lowerReason.includes('jam') ||
    lowerReason.includes('berangkat')
  ) {
    rec.departure_time = addMinutesWitaIso(rec.departure_time, 60)
    const recomputed = computeTripMetricsAndEtas(
      rec.stops,
      rec.vehicle,
      rec.departure_time
    )
    rec.stops = recomputed.stops
    rec.estimated_return_time = recomputed.estimated_return_time
    rec.metrics = recomputed.metrics
    revised = true
    aiReply = `Jadwal keberangkatan digeser 1 jam menjadi ${getWitaClockHHMM(
      rec.departure_time
    )} WITA dan seluruh ETA telah disesuaikan.`
  } else if (
    lowerReason.includes('kapasitas') ||
    lowerReason.includes('kendaraan') ||
    lowerReason.includes('armada')
  ) {
    const bigger = mockState.vehicles
      .filter(
        (v) =>
          v.vehicle_id !== rec.vehicle.vehicle_id &&
          v.capacity_kg > rec.vehicle.capacity_kg
      )
      .sort((a, b) => a.capacity_kg - b.capacity_kg)[0]

    if (bigger) {
      rec.vehicle = {
        vehicle_id: bigger.vehicle_id,
        vendor_name: bigger.vendor_name,
        vehicle_type: bigger.vehicle_type,
        plate_number: bigger.plate_number,
        capacity_kg: bigger.capacity_kg,
        has_thermal_box: bigger.has_thermal_box,
        base_fee: bigger.base_fee,
        per_km_fee: bigger.per_km_fee,
      }
      const recomputed = computeTripMetricsAndEtas(
        rec.stops,
        rec.vehicle,
        rec.departure_time
      )
      rec.stops = recomputed.stops
      rec.estimated_return_time = recomputed.estimated_return_time
      rec.metrics = recomputed.metrics
      revised = true
      aiReply = `Armada ditingkatkan ke ${bigger.vehicle_type} berkapasitas ${bigger.capacity_kg} kg.`
    }
  } else {
    // Urutan pemberhentian alternatif: balik urutan stop outbound antara jika >= 2
    const outboundMiddle = rec.stops.filter(
      (s) => s.leg === 'OUTBOUND' && s.stop_type !== 'HUB'
    )
    if (outboundMiddle.length >= 2) {
      const firstHub = rec.stops[0]
      const restAfterOutbound = rec.stops.filter((s) => s.leg === 'RETURN')
      const swapped = [
        firstHub,
        ...[...outboundMiddle].reverse(),
        ...restAfterOutbound,
      ]
      const recomputed = computeTripMetricsAndEtas(
        swapped,
        rec.vehicle,
        rec.departure_time
      )
      rec.stops = recomputed.stops
      rec.estimated_return_time = recomputed.estimated_return_time
      rec.metrics = recomputed.metrics
      revised = true
      aiReply = `Urutan pemberhentian leg berangkat telah disesuaikan menjadi rute alternatif (${rec.metrics.total_distance_km} km).`
    }
  }

  rec.discussion_history.push({
    role: 'HUB',
    message: reason,
    timestamp: getSimNow(),
  })

  if (revised) {
    rec.status = 'DIREVISI_AI'
    rec.is_fallback_mode = true
    rec.ai_explanation = aiReply
    rec.discussion_history.push({
      role: 'AI',
      message: aiReply,
      timestamp: getSimNow(),
    })
  } else {
    rec.status = 'DITOLAK'
    rec.is_fallback_mode = true
    const noAltMsg =
      'Tidak tersedia alternatif kendaraan atau rute yang masih memenuhi seluruh batasan kapasitas dan umur simpan.'
    rec.discussion_history.push({
      role: 'AI',
      message: noAltMsg,
      timestamp: getSimNow(),
    })
  }

  return cloneData(rec)
}

export async function dispatchRecommendation(recommendationId) {
  // TODO(S8): sambungkan ke backend saat S8 siap
  // Endpoint POST /api/ai/recommendations/{id}/dispatch belum tersedia di backend (irisan S8);
  // tetap gunakan jalur mock lokal pada mode hybrid VITE_USE_MOCK=false.

  const rec = mockState.aiRecommendations.find(
    (r) => r.recommendation_id === recommendationId
  )
  if (!rec) {
    throw createApiError(`Rencana ${recommendationId} tidak ditemukan.`, 404)
  }
  if (rec.status !== 'DISETUJUI') {
    throw createApiError('Rencana belum disetujui.', 400)
  }

  // BR-15 Mode Ketat: periksa pesanan yang memiliki minimal 1 baris LOAD di stop HUB
  const hubStop = rec.stops.find((s) => s.stop_type === 'HUB' && s.stop_no === 1)
  const hubOrderIds = Array.from(
    new Set(
      (hubStop?.loads || [])
        .map((cargo) => cargo.order_id)
        .filter(Boolean)
    )
  )

  const notReadyOrderIds = hubOrderIds.filter((orderId) => {
    const order = getOrderById(orderId)
    return order && order.delivery_status !== 'SIAP_DIKIRIM'
  })

  if (notReadyOrderIds.length > 0) {
    throw createApiError(
      `Masih ada pesanan muatan hub yang belum berstatus Siap Dikirim: ${notReadyOrderIds.join(
        ', '
      )}.`,
      400
    )
  }

  // Mulai perjalanan (§4.2)
  const nowIso = getSimNow()
  rec.status = 'BERJALAN'
  rec.dispatched_at = nowIso
  rec.departure_time = nowIso

  const recomputed = computeTripMetricsAndEtas(rec.stops, rec.vehicle, nowIso)
  rec.stops = recomputed.stops
  rec.estimated_return_time = recomputed.estimated_return_time
  rec.metrics = recomputed.metrics

  // Stop 1 (HUB) langsung SELESAI
  if (rec.stops[0]) {
    rec.stops[0].status = 'SELESAI'
    ;(rec.stops[0].loads || []).forEach((cargo) => {
      const batch = getBatchById(cargo.batch_id)
      if (batch) {
        if (cargo.cargo_type === 'KE_COLD_STORAGE') {
          batch.status = 'DALAM_PENGIRIMAN_KE_COLD_STORAGE'
          batch.current_location = 'DALAM_PERJALANAN'
        } else if (cargo.cargo_type === 'KE_ARMADA_EKSPOR') {
          batch.status = 'DALAM_PENGIRIMAN_KE_ARMADA_EKSPOR'
          batch.current_location = 'DALAM_PERJALANAN'
        } else if (cargo.cargo_type === 'KE_PEMBELI') {
          batch.current_location = 'DALAM_PERJALANAN'
        }
      }
    })
  }

  // Pesanan muatan HUB langsung berubah menjadi SEDANG_DIKIRIM
  hubOrderIds.forEach((orderId) => {
    const order = getOrderById(orderId)
    if (order) {
      order.delivery_status = 'SEDANG_DIKIRIM'
      order.dispatched_at = nowIso
      order.tracking_steps = buildTrackingStepsForOrder(order)
    }
  })

  return cloneData(rec)
}

export async function getOperations(filters = {}) {
  // TODO(S8): sambungkan ke backend saat S8 siap
  // Endpoint GET /api/operations belum tersedia di backend (irisan S8);
  // tetap gunakan jalur mock lokal pada mode hybrid VITE_USE_MOCK=false.

  evaluateRunningTrips()

  const tasks = []

  mockState.aiRecommendations.forEach((rec) => {
    // §6.3: rencana DISETUJUI/BERJALAN, serta rencana SELESAI bila masih ingin menampilkan riwayat Terselesaikan
    if (!['DISETUJUI', 'BERJALAN', 'SELESAI'].includes(rec.status)) {
      return
    }
    if (filters.trip_date && rec.trip_date !== filters.trip_date) {
      return
    }
    if (
      filters.trip_recommendation_id &&
      rec.recommendation_id !== filters.trip_recommendation_id
    ) {
      return
    }

    ;(rec.order_ids || []).forEach((orderId) => {
      const order = getOrderById(orderId)
      if (
        !order ||
        ![
          'SEDANG_DISIAPKAN',
          'SIAP_DIKIRIM',
          'SEDANG_DIKIRIM',
          'SELESAI',
        ].includes(order.delivery_status)
      ) {
        return
      }
      if (
        filters.delivery_status &&
        order.delivery_status !== filters.delivery_status
      ) {
        return
      }

      const buyerStop = rec.stops.find(
        (s) =>
          s.stop_type === 'PEMBELI' &&
          (s.unloads || []).some((u) => u.order_id === orderId)
      )
      const destLoc = getLocationById(order.delivery_location_id)

      const batchItems = []
      rec.stops.forEach((stop) => {
        ;(stop.loads || []).forEach((cargo) => {
          if (cargo.order_id !== orderId) {
            return
          }
          const batch = getBatchById(cargo.batch_id)
          const hasWeightLog = mockState.weightLogs.some(
            (log) =>
              log.trip_stop_cargo_id === cargo.cargo_id ||
              (log.batch_id === cargo.batch_id && log.order_id === orderId)
          )
          batchItems.push({
            batch_id: cargo.batch_id,
            trip_stop_id: stop.stop_id,
            trip_stop_cargo_id: cargo.cargo_id,
            grade: batch?.grade || 'A',
            current_location:
              stop.stop_type === 'COLD_STORAGE' ? 'COLD_STORAGE' : 'HUB',
            location_detail: stop.location_name,
            expected_kg: roundKg(cargo.qty_kg),
            actual_kg:
              cargo.actual_qty_kg !== null && cargo.actual_qty_kg !== undefined
                ? roundKg(cargo.actual_qty_kg)
                : null,
            is_reweighed:
              cargo.actual_qty_kg !== null && cargo.actual_qty_kg !== undefined
                ? true
                : hasWeightLog,
          })
        })
      })

      tasks.push({
        trip_recommendation_id: rec.recommendation_id,
        trip_status: rec.status,
        trip_date: rec.trip_date,
        vehicle_id: rec.vehicle?.vehicle_id || null,
        vehicle_plate_number: rec.vehicle?.plate_number || null,
        order_id: order.order_id,
        delivery_status: order.delivery_status,
        delivery_leg: order.delivery_leg || buyerStop?.leg || 'OUTBOUND',
        recipient_name: order.recipient_name,
        recipient_phone: order.recipient_phone,
        destination_name:
          buyerStop?.location_name || order.delivery_location_name,
        destination_area: destLoc?.area || '',
        eta: buyerStop?.eta || rec.departure_time,
        arrived_at: order.arrived_at ?? null,
        received_at: order.received_at ?? null,
        batch_items: batchItems,
      })
    })
  })

  return cloneData(tasks)
}

// ==================== 6.4 KATALOG & PESANAN ====================

export async function getCatalog(filters = {}) {
  const deliveryDate =
    typeof filters === 'string' ? filters : filters?.delivery_date

  if (!USE_MOCK_API) {
    const query = buildQueryString({ delivery_date: deliveryDate })
    const data = await requestApi(`/api/catalog${query}`)
    return stripForbiddenCatalogFields(data)
  }

  evaluateRunningTrips()
  return buildCatalogFromBatches(deliveryDate)
}

export async function createOrder(payload) {
  const sanitizedPayload = {
    ...payload,
    items: Array.isArray(payload?.items)
      ? payload.items.map((item) => ({
          ...item,
          qty_kg: roundWeight(item?.qty_kg),
        }))
      : payload?.items,
  }

  if (!USE_MOCK_API) {
    return requestApi('/api/orders', {
      method: 'POST',
      body: JSON.stringify(sanitizedPayload),
    })
  }

  evaluateRunningTrips()
  mockState.batches.forEach(enrichDynamicBatchFields)

  const buyerName = String(payload?.buyer_name || '').trim()
  const buyerType = payload?.buyer_type || 'LAINNYA'
  const recipientName = String(payload?.recipient_name || '').trim()
  const recipientPhone = String(payload?.recipient_phone || '').trim()
  const deliveryLocationId = payload?.delivery_location_id
  const requestedDate = payload?.delivery_date
  const rawItems = payload?.items

  if (!buyerName) {
    throw createApiError('Nama pembeli tidak boleh kosong.', 422)
  }
  if (
    !['HOTEL_RITEL', 'KAFE_BAKERY', 'DAPUR_MBG', 'LAINNYA'].includes(buyerType)
  ) {
    throw createApiError('Tipe pembeli tidak valid.', 422)
  }
  if (!recipientName) {
    throw createApiError('Nama penerima tidak boleh kosong.', 422)
  }
  const phoneError = validateRecipientPhone(recipientPhone)
  if (phoneError) {
    throw createApiError(phoneError, 422)
  }
  if (!isValidDateString(requestedDate)) {
    throw createApiError(
      'Tanggal pengiriman harus berformat YYYY-MM-DD.',
      422
    )
  }
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw createApiError('Minimal satu item pesanan wajib diisi.', 422)
  }

  const location = getLocationById(deliveryLocationId)
  if (!location || location.location_type !== 'PEMBELI') {
    throw createApiError(
      `Lokasi pengiriman pembeli ${deliveryLocationId} tidak ditemukan.`,
      404
    )
  }

  // Ambil stok katalog pada tanggal kirim terawal per kategori (BR-26) untuk menentukan REGULER vs PRE_ORDER
  const defaultCatalog = buildCatalogFromBatches()
  const parsedItems = rawItems.map((raw) => {
    const qtyKg = roundKg(raw?.qty_kg)
    if (!Number.isFinite(qtyKg) || qtyKg <= 0) {
      throw createApiError('Jumlah pesanan (qty_kg) harus lebih dari 0.', 422)
    }
    const product = defaultCatalog.find((p) => p.product_id === raw?.product_id)
    if (!product) {
      throw createApiError(`Produk ${raw?.product_id} tidak ditemukan.`, 404)
    }
    return { product, qtyKg }
  })

  // Cek apakah ada item melebihi stok tersedia -> PRE_ORDER atau 400 untuk FLASH_SALE (BR-16)
  const exceedsStock = parsedItems.some(
    ({ product, qtyKg }) => qtyKg > product.available_stock_kg
  )

  const todayStr = getWitaDateOnly(getSimNow())
  const dateCompact = todayStr.replace(/-/g, '')
  const orderId = `ORD-${dateCompact}-${String(mockState.nextOrderSeq).padStart(
    2,
    '0'
  )}`

  if (exceedsStock) {
    const invalidFlash = parsedItems.find(
      ({ product }) => product.tier === 'FLASH_SALE'
    )
    if (invalidFlash) {
      throw createApiError(
        `Stok ${invalidFlash.product.title} tidak cukup (tersedia ${invalidFlash.product.available_stock_kg.toFixed(
          1
        )} kg); pre-order hanya untuk produk Premium.`,
        400
      )
    }

    // Buat PRE_ORDER (bebas lead time, tanpa alokasi)
    mockState.nextOrderSeq += 1
    const items = parsedItems.map(({ product, qtyKg }) => ({
      product_id: product.product_id,
      title: product.title,
      qty_kg: qtyKg,
      actual_qty_kg: null,
      price_per_kg: product.price_per_kg,
      subtotal: roundHalfUp(qtyKg * product.price_per_kg),
      allocations: [],
    }))
    const totalAmount = items.reduce((sum, it) => sum + it.subtotal, 0)
    const itemSummary = items
      .map((it) => `${it.title} sebanyak ${it.qty_kg} kg`)
      .join(', ')
    const draftMsg = `Halo ${recipientName} (${buyerName}), kami menerima pengajuan Pre-Order ${orderId} untuk ${itemSummary} (target kirim ${requestedDate}). Mari kita diskusikan jumlah, harga, dan jadwal pengirimannya.`

    const newOrder = {
      order_id: orderId,
      order_type: 'PRE_ORDER',
      payment_status: 'MENUNGGU_KESEPAKATAN',
      buyer_name: buyerName,
      buyer_type: buyerType,
      recipient_name: recipientName,
      recipient_phone: recipientPhone,
      delivery_location_id: location.location_id,
      delivery_location_name: location.name,
      requested_delivery_date: requestedDate,
      delivery_date: null,
      created_at: getSimNow(),
      items,
      total_amount: totalAmount,
      delivery_status: 'MENUNGGU_NEGOSIASI',
      delivery_leg: null,
      trip_recommendation_id: null,
      ready_to_ship_at: null,
      dispatched_at: null,
      arrived_at: null,
      received_at: null,
      receipt_notes: null,
      cancelled_at: null,
      cancel_reason: null,
      negotiation_notes: null,
      whatsapp_draft_message: draftMsg,
      whatsapp_url: null,
      tracking_steps: [],
    }
    newOrder.tracking_steps = buildTrackingStepsForOrder(newOrder)
    mockState.orders.unshift(newOrder)
    return serializeOrder(newOrder)
  }

  // REGULER: validasi lead time terlama lintas item (BR-17)
  const maxLeadDays = Math.max(
    ...parsedItems.map(
      ({ product }) => DOMAIN_PARAMS.min_lead_time_days[product.tier]
    )
  )
  const minAllowedDate = addDaysWita(todayStr, maxLeadDays)
  if (requestedDate < minAllowedDate) {
    const labelCat = maxLeadDays >= 2 ? 'produk Premium' : 'produk Flash Sale'
    throw createApiError(
      `Pengiriman minimal H+${maxLeadDays} dari hari ini untuk ${labelCat}.`,
      400
    )
  }

  // BR-23: pastikan stok layak jual pada requestedDate mencukupi untuk SEMUA item sebelum mutasi
  const catalogAtDate = buildCatalogFromBatches(requestedDate)
  parsedItems.forEach(({ product, qtyKg }) => {
    const atDateProd = catalogAtDate.find(
      (p) => p.product_id === product.product_id
    )
    if (!atDateProd || atDateProd.available_stock_kg < qtyKg) {
      throw createApiError(
        'Stok layak jual untuk tanggal kirim tersebut tidak mencukupi.',
        400
      )
    }
  })

  mockState.nextOrderSeq += 1
  const orderItems = parsedItems.map(({ product, qtyKg }) => {
    const atDateProd = catalogAtDate.find(
      (p) => p.product_id === product.product_id
    )
    const item = {
      product_id: product.product_id,
      title: product.title,
      qty_kg: qtyKg,
      actual_qty_kg: null,
      price_per_kg: atDateProd.price_per_kg,
      subtotal: roundHalfUp(qtyKg * atDateProd.price_per_kg),
      allocations: [],
    }
    allocateFefoForOrderItem(
      item,
      product.tier,
      product.grade,
      requestedDate,
      qtyKg
    )
    return item
  })

  const totalAmount = orderItems.reduce((sum, it) => sum + it.subtotal, 0)
  const newOrder = {
    order_id: orderId,
    order_type: 'REGULER',
    payment_status: 'LUNAS',
    buyer_name: buyerName,
    buyer_type: buyerType,
    recipient_name: recipientName,
    recipient_phone: recipientPhone,
    delivery_location_id: location.location_id,
    delivery_location_name: location.name,
    requested_delivery_date: requestedDate,
    delivery_date: requestedDate,
    created_at: getSimNow(),
    items: orderItems,
    total_amount: totalAmount,
    delivery_status: 'SEDANG_DISIAPKAN',
    delivery_leg: null,
    trip_recommendation_id: null,
    ready_to_ship_at: null,
    dispatched_at: null,
    arrived_at: null,
    received_at: null,
    receipt_notes: null,
    cancelled_at: null,
    cancel_reason: null,
    negotiation_notes: null,
    whatsapp_draft_message: null,
    whatsapp_url: null,
    tracking_steps: [],
  }
  newOrder.tracking_steps = buildTrackingStepsForOrder(newOrder)
  mockState.orders.unshift(newOrder)

  // Picu penyusunan draf rencana otomatis (BR-25)
  syncAutomaticTripDraft('PESANAN')

  return serializeOrder(newOrder)
}

export async function getOrders(filters = {}) {
  if (!USE_MOCK_API) {
    const query = buildQueryString(filters)
    return requestApi(`/api/orders${query}`)
  }

  evaluateRunningTrips()

  let result = [...mockState.orders]
  if (filters.buyer_name) {
    const keyword = String(filters.buyer_name).trim().toLowerCase()
    result = result.filter((o) => o.buyer_name.toLowerCase().includes(keyword))
  }
  if (filters.delivery_status) {
    result = result.filter(
      (o) => o.delivery_status === filters.delivery_status
    )
  }
  if (filters.order_type) {
    result = result.filter((o) => o.order_type === filters.order_type)
  }

  result.sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )
  return result.map(serializeOrder)
}

export async function confirmNegotiation(orderId, payload) {
  const sanitizedPayload = {
    ...payload,
    items: Array.isArray(payload?.items)
      ? payload.items.map((item) => ({
          ...item,
          agreed_qty_kg: roundWeight(item?.agreed_qty_kg),
        }))
      : payload?.items,
  }

  if (!USE_MOCK_API) {
    return requestApi(
      `/api/orders/${encodeURIComponent(orderId)}/confirm-negotiation`,
      {
        method: 'POST',
        body: JSON.stringify(sanitizedPayload),
      }
    )
  }

  const order = getOrderById(orderId)
  if (!order) {
    throw createApiError(`Pesanan ${orderId} tidak ditemukan.`, 404)
  }
  if (
    order.order_type !== 'PRE_ORDER' ||
    order.delivery_status !== 'MENUNGGU_NEGOSIASI'
  ) {
    throw createApiError(
      'Konfirmasi negosiasi hanya untuk pesanan PRE_ORDER berstatus MENUNGGU_NEGOSIASI.',
      400
    )
  }

  const agreedDate = payload?.agreed_delivery_date
  const todayStr = getWitaDateOnly(getSimNow())
  if (!isValidDateString(agreedDate) || agreedDate < todayStr) {
    throw createApiError(
      'Tanggal pengiriman kesepakatan tidak valid atau sudah lewat.',
      422
    )
  }

  const agreedItems = payload?.items
  if (!Array.isArray(agreedItems) || agreedItems.length === 0) {
    throw createApiError('Item kesepakatan wajib diisi.', 422)
  }

  // BR-16: seluruh item pesanan wajib tercantum tepat sekali
  const existingProductIds = order.items.map((it) => it.product_id)
  const seen = new Set()
  if (agreedItems.length !== existingProductIds.length) {
    throw createApiError(
      'Semua item pesanan wajib dicantumkan tepat sekali dalam konfirmasi negosiasi.',
      400
    )
  }

  mockState.batches.forEach(enrichDynamicBatchFields)

  const validatedItems = agreedItems.map((ag) => {
    const productId = ag?.product_id
    if (!existingProductIds.includes(productId) || seen.has(productId)) {
      throw createApiError(
        `Item ${productId} tidak cocok atau duplikat dengan pesanan asli.`,
        400
      )
    }
    seen.add(productId)

    const agreedQty = roundKg(ag?.agreed_qty_kg)
    const agreedPrice = Number(ag?.agreed_price_per_kg)
    if (!Number.isFinite(agreedQty) || agreedQty <= 0) {
      throw createApiError('Jumlah kesepakatan harus lebih dari 0 kg.', 422)
    }
    if (!Number.isInteger(agreedPrice) || agreedPrice <= 0) {
      throw createApiError(
        'Harga kesepakatan harus berupa angka bulat rupiah.',
        422
      )
    }

    const tpl = CATALOG_TEMPLATES.find((t) => t.product_id === productId)
    const activeBatchesInCategory = mockState.batches.filter(
      (b) =>
        b.storage_route !== 'EKSPOR' &&
        b.status !== 'HABIS_TERJUAL' &&
        b.grade === tpl.grade &&
        (b.category === tpl.tier || b.status === 'TERSEDIA_DI_KATALOG')
    )
    const highestFloor = activeBatchesInCategory.reduce(
      (max, b) => Math.max(max, b.floor_price_per_kg),
      0
    )
    if (highestFloor > 0 && agreedPrice < highestFloor) {
      throw createApiError(
        'Harga kesepakatan tidak boleh di bawah harga dasar petani.',
        400
      )
    }

    return { productId, agreedQty, agreedPrice, tpl }
  })

  // Terapkan kesepakatan dan coba alokasi FEFO (boleh parsial/kosong)
  validatedItems.forEach(({ productId, agreedQty, agreedPrice, tpl }) => {
    const orderItem = order.items.find((it) => it.product_id === productId)
    orderItem.qty_kg = agreedQty
    orderItem.actual_qty_kg = null
    orderItem.price_per_kg = agreedPrice
    orderItem.allocations = []
    allocateFefoForOrderItem(
      orderItem,
      tpl.tier,
      tpl.grade,
      agreedDate,
      agreedQty,
      agreedPrice
    )
  })

  order.payment_status = 'LUNAS'
  order.delivery_status = 'SEDANG_DISIAPKAN'
  order.delivery_date = agreedDate
  order.negotiation_notes = payload?.negotiation_notes || null
  order.whatsapp_draft_message = null
  order.whatsapp_url = null
  recomputeOrderTotals(order)
  order.tracking_steps = buildTrackingStepsForOrder(order)

  syncAutomaticTripDraft('PESANAN')
  return serializeOrder(order)
}

export async function updateOrderStatus(orderId, payload) {
  const nextStatus =
    typeof payload === 'string' ? payload : payload?.delivery_status

  if (!USE_MOCK_API) {
    return requestApi(`/api/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ delivery_status: nextStatus }),
    })
  }

  const order = getOrderById(orderId)
  if (!order) {
    throw createApiError(`Pesanan ${orderId} tidak ditemukan.`, 404)
  }

  // §4.1 #4: hanya SEDANG_DISIAPKAN -> SIAP_DIKIRIM
  if (
    order.delivery_status !== 'SEDANG_DISIAPKAN' ||
    nextStatus !== 'SIAP_DIKIRIM'
  ) {
    throw createApiError('Transisi status tidak diizinkan.', 400)
  }

  if (!isOrderFullyAllocated(order)) {
    throw createApiError(
      'Pesanan belum memiliki stok teralokasi penuh.',
      400
    )
  }

  order.delivery_status = 'SIAP_DIKIRIM'
  order.ready_to_ship_at = getSimNow()
  order.tracking_steps = buildTrackingStepsForOrder(order)

  return serializeOrder(order)
}

export async function confirmOrderReceipt(orderId, payload = {}) {
  if (!USE_MOCK_API) {
    return requestApi(
      `/api/orders/${encodeURIComponent(orderId)}/confirm-receipt`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    )
  }

  evaluateRunningTrips()

  const order = getOrderById(orderId)
  if (!order) {
    throw createApiError(`Pesanan ${orderId} tidak ditemukan.`, 404)
  }

  // BR-15 & §4.1 #8: wajib SEDANG_DIKIRIM dan arrived_at != null
  if (order.delivery_status !== 'SEDANG_DIKIRIM' || !order.arrived_at) {
    throw createApiError('Pesanan belum tiba, belum bisa dikonfirmasi.', 400)
  }

  order.delivery_status = 'SELESAI'
  order.received_at = getSimNow()
  order.receipt_notes = payload?.receipt_notes || null
  order.tracking_steps = buildTrackingStepsForOrder(order)

  // §4.2: Batch -> HABIS_TERJUAL jika available_kg = 0 dan seluruh pesanan beralokasi dari batch itu sudah SELESAI
  const allocatedBatchIds = new Set()
  order.items.forEach((item) => {
    ;(item.allocations || []).forEach((al) => {
      allocatedBatchIds.add(al.batch_id)
    })
  })

  allocatedBatchIds.forEach((batchId) => {
    const batch = getBatchById(batchId)
    if (!batch || batch.available_kg > 0) {
      return
    }
    if (!batchHasActiveOrderAllocations(batchId)) {
      batch.status = 'HABIS_TERJUAL'
      batch.current_location = 'PEMBELI'
    }
  })

  syncColdStorageCapacityUsed()
  return serializeOrder(order)
}

export async function cancelOrder(orderId, reasonInput) {
  const rawReason =
    typeof reasonInput === 'object' && reasonInput !== null
      ? reasonInput.reason
      : reasonInput
  const trimmedReason =
    rawReason !== undefined && rawReason !== null ? String(rawReason).trim() : ''

  if (trimmedReason.length > 500) {
    throw createApiError('Alasan pembatalan maksimal 500 karakter.', 422)
  }

  if (!USE_MOCK_API) {
    const options = { method: 'POST' }
    if (trimmedReason) {
      options.body = JSON.stringify({ reason: trimmedReason })
    }
    return requestApi(`/api/orders/${encodeURIComponent(orderId)}/cancel`, options)
  }

  evaluateRunningTrips()

  const order = getOrderById(orderId)
  if (!order) {
    throw createApiError(`Pesanan ${orderId} tidak ditemukan.`, 404)
  }

  if (!canCancelOrder(order)) {
    throw createApiError(
      'Pesanan tidak bisa dibatalkan: sudah siap dikirim, masuk rencana pengiriman, selesai, atau sudah dibatalkan.',
      400
    )
  }

  // Kembalikan stok teralokasi ke available_kg batch asal; baris allocations tetap ada dengan qty_kg: 0 (§5.6, BR-19)
  ;(order.items || []).forEach((item) => {
    ;(item.allocations || []).forEach((al) => {
      const qty = roundKg(al.qty_kg || 0)
      if (qty > 0) {
        const batch = getBatchById(al.batch_id)
        if (batch) {
          batch.available_kg = roundKg(Number(batch.available_kg || 0) + qty)
          if (batch.status === 'HABIS_TERJUAL' && batch.available_kg > 0) {
            batch.status = 'TERSEDIA_DI_KATALOG'
          }
          enrichDynamicBatchFields(batch)
        }
        al.qty_kg = 0
      }
    })
  })

  // total_amount dan payment_status tidak diubah (§5.6)
  order.delivery_status = 'DIBATALKAN'
  order.cancelled_at = getSimNow()
  order.cancel_reason = trimmedReason || null
  order.whatsapp_draft_message = null
  order.whatsapp_url = null
  order.tracking_steps = buildTrackingStepsForOrder(order)

  // Lepaskan pesanan dari draf rencana yang belum disetujui, lalu susun ulang draf
  mockState.aiRecommendations = mockState.aiRecommendations
    .map((rec) => {
      if (
        !['MENUNGGU_PERSETUJUAN', 'DIREVISI_AI'].includes(rec.status) ||
        !(rec.order_ids || []).includes(order.order_id)
      ) {
        return rec
      }
      const remainingOrderIds = (rec.order_ids || []).filter(
        (id) => id !== order.order_id
      )
      const remainingBatches = mockState.batches.filter(
        (b) =>
          (rec.batch_ids || []).includes(b.batch_id) &&
          ['MENUNGGU_LOGISTIK', 'DIALOKASIKAN_EKSPOR'].includes(b.status)
      )
      const remainingOrders = mockState.orders.filter(
        (o) =>
          remainingOrderIds.includes(o.order_id) &&
          ['SEDANG_DISIAPKAN', 'SIAP_DIKIRIM'].includes(o.delivery_status)
      )
      const rebuilt = buildDeterministicTripPlan({
        tripDate: rec.trip_date,
        candidateBatches: remainingBatches,
        candidateOrders: remainingOrders,
        departureTimeOverride: rec.departure_time,
        createdBy: rec.created_by || 'SISTEM',
        trigger: 'PESANAN',
      })
      if (!rebuilt) {
        return null
      }
      rec.batch_ids = rebuilt.batch_ids
      rec.order_ids = rebuilt.order_ids
      rec.vehicle = rebuilt.vehicle
      rec.estimated_return_time = rebuilt.estimated_return_time
      rec.stops = rebuilt.stops
      rec.metrics = rebuilt.metrics
      rec.ai_explanation = rebuilt.ai_explanation
      rec.warnings = rebuilt.warnings
      rec.unassigned_items = rebuilt.unassigned_items
      rec.tool_calls = rebuilt.tool_calls
      rec.discussion_history.push({
        role: 'AI',
        message: `Draf diperbarui otomatis setelah pembatalan pesanan ${order.order_id}.`,
        timestamp: getSimNow(),
      })
      return rec
    })
    .filter(Boolean)

  runPreOrderBackfill()
  syncAutomaticTripDraft('PESANAN')
  syncColdStorageCapacityUsed()

  return serializeOrder(order)
}

// ==================== 6.5 NOTA PETANI, KAS KELOMPOK & DAMPAK (BR-27) ====================

function buildFarmerStatementsInternal(farmerNameFilter = null) {
  const completedOrders = mockState.orders.filter(
    (o) => o.delivery_status === 'SELESAI'
  )

  // Hitung kg terjual online per batch dari pesanan SELESAI (alokasi sudah memuat actual_kg pasca-reweigh)
  const soldKgByBatch = new Map()
  completedOrders.forEach((order) => {
    order.items.forEach((item) => {
      ;(item.allocations || []).forEach((al) => {
        const prev = soldKgByBatch.get(al.batch_id) || 0
        soldKgByBatch.set(al.batch_id, roundKg(prev + Number(al.qty_kg || 0)))
      })
    })
  })

  const farmerMap = new Map()
  mockState.batches.forEach((batch) => {
    if (!farmerMap.has(batch.farmer_name)) {
      farmerMap.set(batch.farmer_name, {
        farmer_name: batch.farmer_name,
        intake_kg: 0.0,
        sold_kg: 0.0,
        total_shrinkage_kg: 0.0,
        farmer_payable_amount: 0,
        lines: [],
        note: 'Estimasi berdasarkan data simulasi. Hanya penjualan online pada pesanan SELESAI.',
      })
    }

    const entry = farmerMap.get(batch.farmer_name)
    entry.intake_kg = roundKg(entry.intake_kg + batch.weight_kg)
    entry.total_shrinkage_kg = roundKg(
      entry.total_shrinkage_kg + batch.total_shrinkage_kg
    )

    const batchSoldKg = soldKgByBatch.get(batch.batch_id) || 0.0
    if (batchSoldKg > 0) {
      const amount = roundHalfUp(batchSoldKg * batch.floor_price_per_kg)
      entry.sold_kg = roundKg(entry.sold_kg + batchSoldKg)
      entry.farmer_payable_amount += amount
      entry.lines.push({
        batch_id: batch.batch_id,
        grade: batch.grade,
        sold_kg: batchSoldKg,
        floor_price_per_kg: batch.floor_price_per_kg,
        amount,
      })
    }
  })

  let statements = Array.from(farmerMap.values())
  if (farmerNameFilter) {
    const keyword = String(farmerNameFilter).trim().toLowerCase()
    statements = statements.filter((s) =>
      s.farmer_name.toLowerCase().includes(keyword)
    )
  }

  return statements
}

export async function getFarmerStatements(filters = {}) {
  const farmerName =
    typeof filters === 'string' ? filters : filters?.farmer_name

  if (!USE_MOCK_API) {
    const query = buildQueryString({ farmer_name: farmerName })
    return requestApi(`/api/farmer-statements${query}`)
  }

  evaluateRunningTrips()
  return cloneData(buildFarmerStatementsInternal(farmerName))
}

export async function getImpactSummary() {
  if (!USE_MOCK_API) {
    return requestApi('/api/impact-summary')
  }

  evaluateRunningTrips()

  const statements = buildFarmerStatementsInternal()
  const completedOrders = mockState.orders.filter(
    (o) => o.delivery_status === 'SELESAI'
  )
  const completedTrips = mockState.aiRecommendations.filter(
    (r) => r.status === 'SELESAI'
  )

  const intakeKg = roundKg(
    mockState.batches.reduce((sum, b) => sum + b.weight_kg, 0)
  )
  const soldKg = roundKg(
    statements.reduce((sum, s) => sum + s.sold_kg, 0)
  )
  const totalShrinkageKg = roundKg(
    mockState.batches.reduce((sum, b) => sum + b.total_shrinkage_kg, 0)
  )
  const totalOfflineSoldKg = roundKg(
    mockState.batches.reduce((sum, b) => sum + b.total_offline_sold_kg, 0)
  )

  const foodLossRate =
    intakeKg > 0 ? round1((totalShrinkageKg / intakeKg) * 100) : 0.0
  const baselineLossRate = DOMAIN_PARAMS.baseline_food_loss_rate_percent
  const foodLossAvoidedKg = Math.max(
    0.0,
    round1((intakeKg * (baselineLossRate - foodLossRate)) / 100)
  )

  const grossRevenue = completedOrders.reduce(
    (sum, o) => sum + o.total_amount,
    0
  )
  const farmerPayableTotal = statements.reduce(
    (sum, s) => sum + s.farmer_payable_amount,
    0
  )
  const logisticsCostTotal = completedTrips.reduce(
    (sum, r) => sum + (r.metrics?.total_cost || 0),
    0
  )
  const grossSurplus = grossRevenue - farmerPayableTotal
  const netKas = grossSurplus - logisticsCostTotal

  const kasPerKgPotential =
    soldKg > 0 ? roundHalfUp(netKas / soldKg) : null
  const avgFarmerPrice =
    soldKg > 0 ? roundHalfUp(farmerPayableTotal / soldKg) : null
  const baselineFarmerPrice = DOMAIN_PARAMS.baseline_farmer_price_per_kg
  const farmerPriceUplift =
    avgFarmerPrice !== null
      ? round1((avgFarmerPrice / baselineFarmerPrice - 1) * 100)
      : null
  const logisticsCostPerKg =
    soldKg > 0 ? roundHalfUp(logisticsCostTotal / soldKg) : null

  const savingsValues = completedTrips
    .map((r) => r.metrics?.savings_vs_separate_trips_percent)
    .filter((v) => v !== null && v !== undefined)
  const savingsPercent =
    savingsValues.length > 0
      ? roundHalfUp(
          savingsValues.reduce((sum, v) => sum + v, 0) / savingsValues.length
        )
      : null

  return {
    as_of: getSimNow(),
    intake_kg: intakeKg,
    sold_kg: soldKg,
    total_shrinkage_kg: totalShrinkageKg,
    total_offline_sold_kg: totalOfflineSoldKg,
    food_loss_rate_percent: foodLossRate,
    baseline_food_loss_rate_percent: baselineLossRate,
    food_loss_avoided_kg: foodLossAvoidedKg,
    gross_revenue: grossRevenue,
    farmer_payable_total: farmerPayableTotal,
    kas_kelompok_tani: {
      gross_surplus: grossSurplus,
      logistics_cost_total: logisticsCostTotal,
      net: netKas,
    },
    kas_per_kg_potential: kasPerKgPotential,
    avg_farmer_price_per_kg: avgFarmerPrice,
    baseline_farmer_price_per_kg: baselineFarmerPrice,
    farmer_price_uplift_percent: farmerPriceUplift,
    logistics_cost_per_kg: logisticsCostPerKg,
    savings_vs_separate_trips_percent: savingsPercent,
    note: 'Estimasi berdasarkan data simulasi.',
  }
}
