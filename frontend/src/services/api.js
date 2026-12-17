import weatherAndStorageData from '../data/weatherAndStorage.json'
import batchesData from '../data/batches.json'
import catalogProductsData from '../data/catalogProducts.json'
import aiRecommendationsData from '../data/aiRecommendations.json'
import vehiclesData from '../data/vehicles.json'
import deliveryLocationsData from '../data/deliveryLocations.json'
import ordersData from '../data/orders.json'
import { formatRupiah } from '../utils/formatters'

export const API_BASE_URL =
  import.meta.env?.VITE_API_BASE_URL || 'http://localhost:8000'
export const USE_MOCK_API =
  String(import.meta.env?.VITE_USE_MOCK ?? 'true').toLowerCase() !== 'false'

const DEFAULT_NORMAL_PRICE_BY_GRADE = {
  A: 55000,
  B: 45000,
}

const DEFAULT_LOGISTICS_COST_PER_KG = 5000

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
      'Daya simpan panjang (> 48 jam)',
    ],
  },
  {
    product_id: 'CAT-PREM-B',
    category_code: 'PREMIUM_GRADE_B',
    title: 'Stroberi Premium — Grade B',
    tier: 'PREMIUM',
    grade: 'B',
    fallback_price: 45000,
    fallback_original_price: 45000,
    highlights: [
      'Rasa manis segar dengan ukuran bervariasi',
      'Daya simpan panjang (> 48 jam)',
    ],
  },
  {
    product_id: 'CAT-FLASH-A',
    category_code: 'FLASH_SALE_GRADE_A',
    title: 'Flash Sale — Grade A',
    tier: 'FLASH_SALE',
    grade: 'A',
    fallback_price: 39000,
    fallback_original_price: 55000,
    highlights: [
      'Harga hemat dinamis FEFO (<= 48 jam)',
      'Cocok untuk olahan jus, pastry, dan dapur hari ini',
    ],
  },
  {
    product_id: 'CAT-FLASH-B',
    category_code: 'FLASH_SALE_GRADE_B',
    title: 'Flash Sale — Grade B',
    tier: 'FLASH_SALE',
    grade: 'B',
    fallback_price: 32000,
    fallback_original_price: 45000,
    highlights: [
      'Harga ekonomis untuk kebutuhan olahan selai dan minuman',
      'Dipantau otomatis dengan sistem FEFO',
    ],
  },
]

const QUICK_REJECT_REASONS = [
  'Biaya terlalu mahal',
  'Jadwal berangkat tidak cocok',
  'Urutan pemberhentian kurang sesuai',
  'Kapasitas atau jenis kendaraan kurang sesuai',
]

// Tabel jarak tetap (km) dan waktu tempuh (menit) antar lokasi di Bali (Bagian 4.3 & 7)
const DISTANCE_KM_MATRIX = {
  'LOC-HUB-01': {
    'LOC-HUB-01': 0,
    'LOC-CS-01': 28,
    'LOC-EXP-01': 62,
    'LOC-PBL-01': 49,
    'LOC-PBL-02': 4,
    'LOC-PBL-03': 54,
    'LOC-PBL-04': 42,
  },
  'LOC-CS-01': {
    'LOC-HUB-01': 28,
    'LOC-CS-01': 0,
    'LOC-EXP-01': 26,
    'LOC-PBL-01': 26,
    'LOC-PBL-02': 22,
    'LOC-PBL-03': 24,
    'LOC-PBL-04': 28,
  },
  'LOC-EXP-01': {
    'LOC-HUB-01': 62,
    'LOC-CS-01': 26,
    'LOC-EXP-01': 0,
    'LOC-PBL-01': 14,
    'LOC-PBL-02': 58,
    'LOC-PBL-03': 12,
    'LOC-PBL-04': 36,
  },
  'LOC-PBL-01': {
    'LOC-HUB-01': 49,
    'LOC-CS-01': 26,
    'LOC-EXP-01': 14,
    'LOC-PBL-01': 0,
    'LOC-PBL-02': 45,
    'LOC-PBL-03': 11,
    'LOC-PBL-04': 22,
  },
  'LOC-PBL-02': {
    'LOC-HUB-01': 4,
    'LOC-CS-01': 22,
    'LOC-EXP-01': 58,
    'LOC-PBL-01': 45,
    'LOC-PBL-02': 0,
    'LOC-PBL-03': 50,
    'LOC-PBL-04': 38,
  },
  'LOC-PBL-03': {
    'LOC-HUB-01': 54,
    'LOC-CS-01': 24,
    'LOC-EXP-01': 12,
    'LOC-PBL-01': 11,
    'LOC-PBL-02': 50,
    'LOC-PBL-03': 0,
    'LOC-PBL-04': 31,
  },
  'LOC-PBL-04': {
    'LOC-HUB-01': 42,
    'LOC-CS-01': 28,
    'LOC-EXP-01': 36,
    'LOC-PBL-01': 22,
    'LOC-PBL-02': 38,
    'LOC-PBL-03': 31,
    'LOC-PBL-04': 0,
  },
}

const TRAVEL_MIN_MATRIX = {
  'LOC-HUB-01': {
    'LOC-HUB-01': 0,
    'LOC-CS-01': 70,
    'LOC-EXP-01': 115,
    'LOC-PBL-01': 90,
    'LOC-PBL-02': 15,
    'LOC-PBL-03': 95,
    'LOC-PBL-04': 75,
  },
  'LOC-CS-01': {
    'LOC-HUB-01': 70,
    'LOC-CS-01': 0,
    'LOC-EXP-01': 70,
    'LOC-PBL-01': 70,
    'LOC-PBL-02': 40,
    'LOC-PBL-03': 55,
    'LOC-PBL-04': 60,
  },
  'LOC-EXP-01': {
    'LOC-HUB-01': 115,
    'LOC-CS-01': 70,
    'LOC-EXP-01': 0,
    'LOC-PBL-01': 40,
    'LOC-PBL-02': 105,
    'LOC-PBL-03': 30,
    'LOC-PBL-04': 75,
  },
  'LOC-PBL-01': {
    'LOC-HUB-01': 90,
    'LOC-CS-01': 70,
    'LOC-EXP-01': 40,
    'LOC-PBL-01': 0,
    'LOC-PBL-02': 85,
    'LOC-PBL-03': 25,
    'LOC-PBL-04': 45,
  },
  'LOC-PBL-02': {
    'LOC-HUB-01': 50,
    'LOC-CS-01': 40,
    'LOC-EXP-01': 105,
    'LOC-PBL-01': 85,
    'LOC-PBL-02': 0,
    'LOC-PBL-03': 90,
    'LOC-PBL-04': 70,
  },
  'LOC-PBL-03': {
    'LOC-HUB-01': 95,
    'LOC-CS-01': 55,
    'LOC-EXP-01': 30,
    'LOC-PBL-01': 25,
    'LOC-PBL-02': 90,
    'LOC-PBL-03': 0,
    'LOC-PBL-04': 65,
  },
  'LOC-PBL-04': {
    'LOC-HUB-01': 75,
    'LOC-CS-01': 60,
    'LOC-EXP-01': 75,
    'LOC-PBL-01': 45,
    'LOC-PBL-02': 70,
    'LOC-PBL-03': 65,
    'LOC-PBL-04': 0,
  },
}

function cloneData(data) {
  return JSON.parse(JSON.stringify(data))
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
  const year = witaDate.getUTCFullYear()
  const month = pad(witaDate.getUTCMonth() + 1)
  const day = pad(witaDate.getUTCDate())
  const hours = pad(witaDate.getUTCHours())
  const minutes = pad(witaDate.getUTCMinutes())
  const seconds = pad(witaDate.getUTCSeconds())
  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}+08:00`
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

// BR-02: > 48 jam = PREMIUM, <= 48 jam = FLASH_SALE
function getCategoryByShelfLife(hours) {
  if (hours === null || hours === undefined) {
    return null
  }
  return hours > 48 ? 'PREMIUM' : 'FLASH_SALE'
}

// BR-09: hub_net_margin_per_kg = recommended_price_per_kg - floor_price_per_kg - estimated_logistics_and_storage_cost_per_kg
function recalculateBatchFinancials(batch, allowAutoDiscount = false) {
  if (batch.storage_route === 'EKSPOR') {
    batch.category = null
    batch.remaining_shelf_life_hours = null
    batch.is_at_floor_price =
      batch.recommended_price_per_kg === batch.floor_price_per_kg
    batch.hub_net_margin_per_kg =
      batch.recommended_price_per_kg -
      batch.floor_price_per_kg -
      batch.estimated_logistics_and_storage_cost_per_kg
    return
  }

  batch.category = getCategoryByShelfLife(batch.remaining_shelf_life_hours)

  if (
    allowAutoDiscount &&
    batch.price_source === 'AUTO' &&
    batch.category === 'FLASH_SALE'
  ) {
    const ratio = batch.remaining_shelf_life_hours <= 24 ? 0.72 : 0.85
    const targetPrice =
      Math.round((batch.normal_price_per_kg * ratio) / 1000) * 1000
    // BR-01: Hard Floor Guardrail
    batch.recommended_price_per_kg = Math.max(
      batch.floor_price_per_kg,
      targetPrice
    )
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

function setOrderTrackingStep(order, stepKey, isoTime) {
  if (!Array.isArray(order.tracking_steps)) {
    return
  }
  const stepOrder = [
    'PESANAN_MASUK',
    'DISIAPKAN_DI_HUB',
    'DIANGKUT_TRUK',
    'TIBA_DI_PEMBELI',
  ]
  const targetIdx = stepOrder.indexOf(stepKey)
  const hhmm = getWitaClockHHMM(isoTime)

  order.tracking_steps.forEach((step) => {
    const idx = stepOrder.indexOf(step.step)
    if (idx <= targetIdx) {
      step.done = true
      if (!step.time) {
        step.time = hhmm
      }
    }
  })
}

function createInitialMockState() {
  return {
    environment: cloneData(weatherAndStorageData),
    batches: cloneData(batchesData),
    catalogProducts: cloneData(catalogProductsData),
    aiRecommendations: cloneData(aiRecommendationsData),
    vehicles: cloneData(vehiclesData),
    deliveryLocations: cloneData(deliveryLocationsData),
    orders: cloneData(ordersData),
  }
}

let mockState = createInitialMockState()

// Agregasi 4 produk katalog dari batch TERSEDIA_DI_KATALOG (tanpa EKSPOR & tanpa floor_price_per_kg — BR-04 & BR-10)
function buildCatalogFromBatches() {
  const eligibleBatches = mockState.batches.filter(
    (batch) =>
      batch.status === 'TERSEDIA_DI_KATALOG' &&
      batch.storage_route !== 'EKSPOR' &&
      batch.available_kg > 0
  )

  return CATALOG_TEMPLATES.map((tpl) => {
    const matched = eligibleBatches.filter(
      (batch) => batch.category === tpl.tier && batch.grade === tpl.grade
    )

    const totalAvailableKg = matched.reduce(
      (sum, batch) => sum + batch.available_kg,
      0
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
        available_stock_kg: 0,
        min_remaining_shelf_life_hours: null,
        origin_tag:
          tpl.tier === 'FLASH_SALE'
            ? 'Langsung dari Hub Bedugul'
            : 'Cold Storage Terpantau',
        highlights: [...tpl.highlights],
        transparency_note: `Belum ada stok ${tpl.title} yang tersedia saat ini.`,
        source_batch_ids: [],
      }
    }

    const weightedPrice = Math.round(
      matched.reduce(
        (sum, batch) => sum + batch.recommended_price_per_kg * batch.available_kg,
        0
      ) / totalAvailableKg
    )
    const weightedOriginalPrice = Math.round(
      matched.reduce(
        (sum, batch) => sum + batch.normal_price_per_kg * batch.available_kg,
        0
      ) / totalAvailableKg
    )
    const minShelfLife = Math.min(
      ...matched.map((batch) => batch.remaining_shelf_life_hours)
    )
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
}

function stripForbiddenCatalogFields(products) {
  if (!Array.isArray(products)) {
    return []
  }
  return products.map((product) => {
    const clean = { ...product }
    delete clean.floor_price_per_kg
    return clean
  })
}

function getLocationById(locationId) {
  return mockState.deliveryLocations.find(
    (loc) => loc.location_id === locationId
  )
}

function computeTripMetricsAndEtas(stops, vehicle, departureTimeIso) {
  let totalDistanceKm = 0
  let currentEta = departureTimeIso
  let currentLoad = 0
  let outboundPeak = 0
  let returnPeak = 0
  let totalCargoKg = 0

  const updatedStops = stops.map((stop, index) => {
    const clonedStop = cloneData(stop)
    clonedStop.stop_no = index + 1

    if (index === 0) {
      clonedStop.eta = currentEta
    } else {
      const prevLoc = stops[index - 1].location_id
      const dist = getDistanceKm(prevLoc, clonedStop.location_id)
      const mins = getTravelMinutes(prevLoc, clonedStop.location_id)
      totalDistanceKm += dist
      currentEta = addMinutesWitaIso(currentEta, mins)
      clonedStop.eta = currentEta
    }

    const unloadedKg = (clonedStop.unloads || []).reduce(
      (sum, item) => sum + item.qty_kg,
      0
    )
    const loadedKg = (clonedStop.loads || []).reduce(
      (sum, item) => sum + item.qty_kg,
      0
    )

    currentLoad = Math.max(0, currentLoad - unloadedKg + loadedKg)
    totalCargoKg += loadedKg

    if (clonedStop.leg === 'OUTBOUND') {
      outboundPeak = Math.max(outboundPeak, currentLoad)
    } else {
      returnPeak = Math.max(returnPeak, currentLoad)
    }

    return clonedStop
  })

  const peakLoadKg = Math.max(outboundPeak, returnPeak)
  // BR-14: Biaya trip = base_fee + per_km_fee * total_distance_km
  const totalCost = Math.round(
    vehicle.base_fee + vehicle.per_km_fee * totalDistanceKm
  )
  const costPerKg =
    totalCargoKg > 0 ? Math.round(totalCost / totalCargoKg) : totalCost
  const outboundUtil = Math.round((outboundPeak / vehicle.capacity_kg) * 100)
  const returnUtil = Math.round((returnPeak / vehicle.capacity_kg) * 100)

  const uniqueNonHubStops = updatedStops.filter(
    (s) => s.stop_type !== 'HUB'
  ).length
  const savingsPercent =
    uniqueNonHubStops >= 2
      ? Math.min(55, 18 + uniqueNonHubStops * 5)
      : 0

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

// Mengurutkan stop antara pada suatu leg dengan pendekatan jarak terdekat (nearest-neighbor)
function reorderLegByNearestDistance(stops, startLocationId) {
  const remaining = [...stops]
  const ordered = []
  let currentLoc = startLocationId

  while (remaining.length > 0) {
    let bestIdx = 0
    let bestDist = Infinity

    remaining.forEach((candidate, idx) => {
      const dist = getDistanceKm(currentLoc, candidate.location_id)
      if (dist < bestDist) {
        bestDist = dist
        bestIdx = idx
      }
    })

    const [picked] = remaining.splice(bestIdx, 1)
    ordered.push(picked)
    currentLoc = picked.location_id
  }

  return ordered
}

// Mengevaluasi stop perjalanan BERJALAN yang simulated_now >= eta (Bagian 6)
function evaluateRunningTrips() {
  const nowMs = new Date(mockState.environment.simulated_now).getTime()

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
        const batch = mockState.batches.find(
          (b) => b.batch_id === item.batch_id
        )

        if (item.cargo_type === 'KE_COLD_STORAGE' && batch) {
          batch.status = 'TERSEDIA_DI_KATALOG'
          batch.current_location = 'COLD_STORAGE'
          mockState.environment.cold_storage_simulator.capacity_used_kg +=
            item.qty_kg

          if (!batch.monitoring_phase_2_cold_storage) {
            batch.monitoring_phase_2_cold_storage = {
              cold_storage_partner:
                mockState.environment.cold_storage_simulator.partner_name,
              storage_temp_c:
                mockState.environment.cold_storage_simulator.current_temp_c,
              hours_in_storage: 0,
              prediction_method: 'RANDOM_FOREST',
              remaining_shelf_life_hours: batch.remaining_shelf_life_hours,
            }
          }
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
          const order = mockState.orders.find(
            (o) => o.order_id === item.order_id
          )
          if (order) {
            order.delivery_status = 'TIBA_DI_PEMBELI'
            setOrderTrackingStep(order, 'TIBA_DI_PEMBELI', stop.eta)
          }

          if (batch) {
            const allOrdersForBatch = mockState.orders.filter((o) =>
              o.items.some((it) =>
                (it.allocations || []).some(
                  (al) => al.batch_id === batch.batch_id
                )
              )
            )
            const allDelivered = allOrdersForBatch.every(
              (o) => o.delivery_status === 'TIBA_DI_PEMBELI'
            )

            if (batch.available_kg === 0 && allDelivered) {
              batch.status = 'HABIS_TERJUAL'
              batch.current_location = 'PEMBELI'
            }
          }
        }
      })

      // Proses muat (loads) pada stop COLD_STORAGE (RETURN)
      ;(stop.loads || []).forEach((item) => {
        if (item.cargo_type === 'DARI_COLD_STORAGE_KE_PEMBELI') {
          mockState.environment.cold_storage_simulator.capacity_used_kg =
            Math.max(
              0,
              mockState.environment.cold_storage_simulator.capacity_used_kg -
                item.qty_kg
            )

          if (item.order_id) {
            const order = mockState.orders.find(
              (o) => o.order_id === item.order_id
            )
            if (order && order.delivery_status !== 'TIBA_DI_PEMBELI') {
              order.delivery_status = 'DIANGKUT_TRUK'
              setOrderTrackingStep(order, 'DIANGKUT_TRUK', stop.eta)
            }
          }
        }
      })
    })

    const allStopsDone = rec.stops.every((s) => s.status === 'SELESAI')
    if (allStopsDone) {
      const lastStop = rec.stops[rec.stops.length - 1]
      rec.status = 'SELESAI'
      rec.completed_at = lastStop?.eta || mockState.environment.simulated_now

      const vehicle = mockState.vehicles.find(
        (v) => v.vehicle_id === rec.vehicle?.vehicle_id
      )
      if (vehicle) {
        vehicle.is_available = true
      }
    }
  })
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
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
    ...options,
  })

  const payload = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw createApiError(
      payload?.detail || 'Terjadi kesalahan saat menghubungi server ColdChain OS.',
      response.status
    )
  }

  return payload
}

// ==================== 5.6 ENVIRONMENT & 5.18 HEALTH ====================

export async function getEnvironment() {
  if (!USE_MOCK_API) {
    return requestApi('/api/environment')
  }

  evaluateRunningTrips()
  return cloneData(mockState.environment)
}

export async function getHealth() {
  if (!USE_MOCK_API) {
    return requestApi('/api/health')
  }

  return {
    status: 'ok',
    database: 'ok',
    llm: 'ok',
    bmkg: mockState.environment.weather_bmkg.is_fallback_static
      ? 'fallback'
      : 'ok',
  }
}

// ==================== 5.1 - 5.3 BATCHES & HARGA ====================

export async function getBatches(filters = {}) {
  if (!USE_MOCK_API) {
    const query = buildQueryString(filters)
    return requestApi(`/api/batches${query}`)
  }

  evaluateRunningTrips()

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

export async function createBatch(payload) {
  if (!USE_MOCK_API) {
    return requestApi('/api/batches', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  }

  const farmerName = String(payload?.farmer_name || '').trim()
  const weightKg = Number(payload?.weight_kg)
  const floorPrice = Number(payload?.floor_price_per_kg)
  const grade = payload?.grade
  const maturityLevel = payload?.maturity_level

  if (!farmerName) {
    throw createApiError('Nama petani tidak boleh kosong.', 422)
  }
  if (!Number.isFinite(weightKg) || weightKg <= 0) {
    throw createApiError('Berat setoran harus lebih dari 0 kg.', 422)
  }
  if (!Number.isFinite(floorPrice) || floorPrice <= 0) {
    throw createApiError('Harga dasar petani harus lebih dari 0.', 422)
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

  const nextSeq = String(mockState.batches.length + 1).padStart(3, '0')
  const batchId = `BATCH-BDG-${nextSeq}`
  const intakeTime = payload?.intake_time || mockState.environment.simulated_now
  const normalPrice =
    maturityLevel === 'SIAP_EKSPOR'
      ? 65000
      : DEFAULT_NORMAL_PRICE_BY_GRADE[grade]

  let storageRoute = 'COLD_STORAGE'
  let status = 'MENUNGGU_LOGISTIK'
  let remainingHours = 72
  let category = 'PREMIUM'
  let routingNote = 'Cukup matang: dialokasikan ke Cold Storage Mitra Tabanan.'
  let availableKg = weightKg
  let recommendedPrice = Math.max(floorPrice, normalPrice)
  let monitoringPhase1 = {
    source: mockState.environment.weather_bmkg.is_fallback_static
      ? 'STATIC_FALLBACK'
      : 'BMKG_API',
    ambient_temp_c: mockState.environment.weather_bmkg.temperature_c,
    humidity_percent: mockState.environment.weather_bmkg.humidity_percent,
    hours_outside: 1.0,
    estimated_shelf_life_after_phase_1_hours: 72,
  }

  if (maturityLevel === 'SANGAT_MATANG') {
    storageRoute = 'LANGSUNG_JUAL'
    status = 'TERSEDIA_DI_KATALOG'
    remainingHours = 24
    category = 'FLASH_SALE'
    routingNote =
      'Sangat matang: langsung dijual sebagai Flash Sale dari Hub Bedugul tanpa masuk cold storage.'
    recommendedPrice = Math.max(
      floorPrice,
      Math.round((normalPrice * 0.72) / 1000) * 1000
    )
    monitoringPhase1.estimated_shelf_life_after_phase_1_hours = 24
  } else if (maturityLevel === 'SIAP_EKSPOR') {
    storageRoute = 'EKSPOR'
    status = 'DIALOKASIKAN_EKSPOR'
    remainingHours = null
    category = null
    availableKg = 0
    routingNote =
      'Siap ekspor: tidak tampil di katalog lokal dan menunggu pengiriman ke Titik Serah Armada Ekspor.'
    monitoringPhase1 = null
  }

  const newBatch = {
    batch_id: batchId,
    farmer_name: farmerName,
    farmer_phone: payload?.farmer_phone || '',
    intake_time: intakeTime,
    weight_kg: weightKg,
    available_kg: availableKg,
    grade,
    maturity_level: maturityLevel,
    maturity_percent_assumption:
      payload?.maturity_percent_assumption ??
      (maturityLevel === 'SANGAT_MATANG'
        ? 95
        : maturityLevel === 'SIAP_EKSPOR'
          ? 70
          : 85),
    floor_price_per_kg: Math.round(floorPrice),
    normal_price_per_kg: normalPrice,
    recommended_price_per_kg: Math.round(recommendedPrice),
    price_source: 'AUTO',
    estimated_logistics_and_storage_cost_per_kg: DEFAULT_LOGISTICS_COST_PER_KG,
    hub_net_margin_per_kg: 0,
    is_at_floor_price: false,
    storage_route: storageRoute,
    routing_note: routingNote,
    current_location: 'HUB',
    trip_recommendation_id: null,
    monitoring_phase_1_outside: monitoringPhase1,
    monitoring_phase_2_cold_storage: null,
    remaining_shelf_life_hours: remainingHours,
    category,
    status,
  }

  recalculateBatchFinancials(newBatch, false)
  mockState.batches.push(newBatch)

  return cloneData(newBatch)
}

export async function updateBatchPrice(batchId, pricePerKg) {
  if (!USE_MOCK_API) {
    return requestApi(`/api/batches/${batchId}/price`, {
      method: 'PATCH',
      body: JSON.stringify({ price_per_kg: pricePerKg }),
    })
  }

  const batch = mockState.batches.find((item) => item.batch_id === batchId)
  if (!batch) {
    throw createApiError(`Batch ${batchId} tidak ditemukan.`, 404)
  }

  if (batch.storage_route === 'EKSPOR') {
    throw createApiError('Batch ekspor tidak dijual lewat katalog.', 400)
  }

  const numericPrice = Number(pricePerKg)
  if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
    throw createApiError('Harga jual harus berupa angka lebih dari 0.', 422)
  }

  // BR-01: Hard Floor Guardrail
  if (numericPrice < batch.floor_price_per_kg) {
    throw createApiError(
      `Harga jual tidak boleh di bawah harga dasar petani (${formatRupiah(
        batch.floor_price_per_kg
      )}).`,
      400
    )
  }

  batch.recommended_price_per_kg = Math.round(numericPrice)
  batch.price_source = 'MANUAL'
  recalculateBatchFinancials(batch, false)

  return cloneData(batch)
}

// ==================== 5.4 & 5.5 SIMULATOR SUHU & WAKTU ====================

export async function simulateTemperature(storageTempC) {
  if (!USE_MOCK_API) {
    return requestApi('/api/simulate/temperature', {
      method: 'POST',
      body: JSON.stringify({ storage_temp_c: storageTempC }),
    })
  }

  const numericTemp = Number(storageTempC)
  if (!Number.isFinite(numericTemp) || numericTemp < -5 || numericTemp > 40) {
    throw createApiError('Suhu harus antara -5 dan 40 °C.', 422)
  }

  const roundedTemp = Number(numericTemp.toFixed(1))
  mockState.environment.cold_storage_simulator.current_temp_c = roundedTemp

  const hoursPenalty =
    roundedTemp > 4.0 ? Math.round((roundedTemp - 4.0) * 6) : 0

  mockState.batches.forEach((batch) => {
    if (batch.storage_route === 'EKSPOR') {
      return
    }

    if (batch.monitoring_phase_2_cold_storage) {
      batch.monitoring_phase_2_cold_storage.storage_temp_c = roundedTemp

      if (hoursPenalty > 0) {
        batch.remaining_shelf_life_hours = Math.max(
          0,
          batch.remaining_shelf_life_hours - hoursPenalty
        )
        batch.monitoring_phase_2_cold_storage.remaining_shelf_life_hours =
          batch.remaining_shelf_life_hours
      }
    }

    recalculateBatchFinancials(batch, hoursPenalty > 0)
  })

  return getBatches()
}

export async function advanceTime(hours = 12) {
  if (!USE_MOCK_API) {
    return requestApi('/api/simulate/advance-time', {
      method: 'POST',
      body: JSON.stringify({ hours }),
    })
  }

  const numericHours = Number(hours)
  if (!Number.isFinite(numericHours) || numericHours <= 0 || numericHours > 168) {
    throw createApiError(
      'Jumlah jam harus lebih dari 0 dan maksimal 168 jam.',
      422
    )
  }

  mockState.environment.simulated_now = addHoursWitaIso(
    mockState.environment.simulated_now,
    numericHours
  )
  mockState.environment.weather_bmkg.last_updated =
    mockState.environment.simulated_now

  const storageTemp =
    mockState.environment.cold_storage_simulator.current_temp_c
  const storageDecayFactor = storageTemp > 4.0 ? 1.5 : 1.0

  mockState.batches.forEach((batch) => {
    if (
      batch.storage_route === 'EKSPOR' ||
      batch.status === 'HABIS_TERJUAL' ||
      batch.status === 'DISERAHKAN_KE_ARMADA_EKSPOR'
    ) {
      return
    }

    if (batch.current_location === 'COLD_STORAGE') {
      const lostHours = Math.round(numericHours * storageDecayFactor)
      batch.remaining_shelf_life_hours = Math.max(
        0,
        batch.remaining_shelf_life_hours - lostHours
      )
      if (batch.monitoring_phase_2_cold_storage) {
        batch.monitoring_phase_2_cold_storage.hours_in_storage += numericHours
        batch.monitoring_phase_2_cold_storage.remaining_shelf_life_hours =
          batch.remaining_shelf_life_hours
      }
    } else {
      const lostHours = Math.round(numericHours * 1.4)
      batch.remaining_shelf_life_hours = Math.max(
        0,
        batch.remaining_shelf_life_hours - lostHours
      )
      if (batch.monitoring_phase_1_outside) {
        batch.monitoring_phase_1_outside.hours_outside = Number(
          (batch.monitoring_phase_1_outside.hours_outside + numericHours).toFixed(
            1
          )
        )
      }
    }

    recalculateBatchFinancials(batch, true)
  })

  // Selesaikan otomatis stop perjalanan BERJALAN yang simulated_now >= eta (Bagian 6)
  evaluateRunningTrips()

  return getBatches()
}

export const simulateAdvanceTime = advanceTime

// ==================== 5.7 VEHICLES & 5.8 DELIVERY LOCATIONS ====================

export async function getVehicles() {
  if (!USE_MOCK_API) {
    return requestApi('/api/vehicles')
  }

  return cloneData(mockState.vehicles)
}

export async function getDeliveryLocations(locationType) {
  if (!USE_MOCK_API) {
    const query = buildQueryString({ location_type: locationType })
    return requestApi(`/api/delivery-locations${query}`)
  }

  const locations = locationType
    ? mockState.deliveryLocations.filter(
        (loc) => loc.location_type === locationType
      )
    : mockState.deliveryLocations

  return cloneData(locations)
}

// ==================== 5.14 E-KATALOG (BR-10) ====================

export async function getCatalog() {
  if (!USE_MOCK_API) {
    const products = await requestApi('/api/catalog')
    return stripForbiddenCatalogFields(products)
  }

  evaluateRunningTrips()
  return buildCatalogFromBatches()
}

export const getCatalogProducts = getCatalog

// ==================== 5.15 - 5.17 ORDERS ====================

export async function getOrders(filters = {}) {
  if (!USE_MOCK_API) {
    const query = buildQueryString(filters)
    return requestApi(`/api/orders${query}`)
  }

  evaluateRunningTrips()

  let result = [...mockState.orders]
  if (filters.buyer_name) {
    const keyword = String(filters.buyer_name).toLowerCase()
    result = result.filter((o) =>
      o.buyer_name.toLowerCase().includes(keyword)
    )
  }
  if (filters.delivery_status) {
    result = result.filter(
      (o) => o.delivery_status === filters.delivery_status
    )
  }

  return cloneData(result)
}

export async function createOrder(payload) {
  if (!USE_MOCK_API) {
    return requestApi('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  }

  const buyerName = String(payload?.buyer_name || '').trim()
  const buyerType = payload?.buyer_type || 'LAINNYA'
  const deliveryDate = payload?.delivery_date

  if (!buyerName) {
    throw createApiError('Nama pembeli tidak boleh kosong.', 422)
  }
  if (!Array.isArray(payload?.items) || payload.items.length === 0) {
    throw createApiError('Daftar item pesanan tidak boleh kosong.', 422)
  }

  const location = getLocationById(payload?.delivery_location_id)
  if (!location || location.location_type !== 'PEMBELI') {
    throw createApiError(
      'Lokasi pengiriman pembeli tidak ditemukan atau tidak valid.',
      404
    )
  }

  const todayWita = getWitaDateOnly(mockState.environment.simulated_now)
  if (!deliveryDate || deliveryDate < todayWita) {
    throw createApiError(
      'Tanggal pengiriman tidak boleh sebelum tanggal hari ini.',
      400
    )
  }

  const currentCatalog = buildCatalogFromBatches()
  const pendingDeductions = []
  const orderItems = []
  let totalAmount = 0

  for (const requested of payload.items) {
    const qtyKg = Number(requested?.qty_kg)
    if (!Number.isFinite(qtyKg) || qtyKg <= 0) {
      throw createApiError('Jumlah pesanan (qty_kg) harus lebih dari 0.', 422)
    }

    const catalogItem = currentCatalog.find(
      (item) => item.product_id === requested.product_id
    )
    if (!catalogItem) {
      throw createApiError(
        `Produk katalog ${requested.product_id} tidak ditemukan.`,
        404
      )
    }

    const candidateBatches = mockState.batches
      .filter(
        (batch) =>
          batch.status === 'TERSEDIA_DI_KATALOG' &&
          batch.storage_route !== 'EKSPOR' &&
          batch.available_kg > 0 &&
          batch.category === catalogItem.tier &&
          batch.grade === catalogItem.grade
      )
      .sort(
        (a, b) => a.remaining_shelf_life_hours - b.remaining_shelf_life_hours
      )

    const availableTotal = candidateBatches.reduce(
      (sum, batch) => sum + batch.available_kg,
      0
    )

    if (availableTotal < qtyKg) {
      throw createApiError(
        `Stok ${catalogItem.title} tidak cukup (tersedia ${availableTotal} kg).`,
        400
      )
    }

    let remaining = qtyKg
    const allocations = []
    let itemSubtotal = 0

    for (const batch of candidateBatches) {
      if (remaining <= 0) {
        break
      }
      const takeKg = Math.min(batch.available_kg, remaining)
      pendingDeductions.push({ batch, takeKg })
      allocations.push({ batch_id: batch.batch_id, qty_kg: takeKg })
      itemSubtotal += takeKg * batch.recommended_price_per_kg
      remaining -= takeKg
    }

    const effectivePrice = Math.round(itemSubtotal / qtyKg)
    orderItems.push({
      product_id: catalogItem.product_id,
      title: catalogItem.title,
      qty_kg: qtyKg,
      price_per_kg: effectivePrice,
      subtotal: Math.round(itemSubtotal),
      allocations,
    })
    totalAmount += Math.round(itemSubtotal)
  }

  pendingDeductions.forEach(({ batch, takeKg }) => {
    batch.available_kg = Math.max(0, batch.available_kg - takeKg)
  })

  const createdAt = mockState.environment.simulated_now
  const compactDate = todayWita.replaceAll('-', '')
  const nextSeq = String(mockState.orders.length + 1).padStart(2, '0')

  const newOrder = {
    order_id: `ORD-${compactDate}-${nextSeq}`,
    buyer_name: buyerName,
    buyer_type: buyerType,
    delivery_location_id: location.location_id,
    delivery_location_name: location.name,
    delivery_date: deliveryDate,
    created_at: createdAt,
    items: orderItems,
    total_amount: totalAmount,
    delivery_status: 'PESANAN_MASUK',
    delivery_leg: null,
    trip_recommendation_id: null,
    tracking_steps: [
      {
        step: 'PESANAN_MASUK',
        label: 'Pesanan Masuk',
        done: true,
        time: getWitaClockHHMM(createdAt),
      },
      {
        step: 'DISIAPKAN_DI_HUB',
        label: 'Disiapkan di Hub',
        done: false,
        time: null,
      },
      {
        step: 'DIANGKUT_TRUK',
        label: 'Diangkut Truk',
        done: false,
        time: null,
      },
      {
        step: 'TIBA_DI_PEMBELI',
        label: 'Tiba di Pembeli',
        done: false,
        time: null,
      },
    ],
    farmer_receipt_preview_optional: null,
  }

  mockState.orders.push(newOrder)
  return cloneData(newOrder)
}

export async function updateOrderStatus(orderId, deliveryStatus) {
  if (!USE_MOCK_API) {
    return requestApi(`/api/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ delivery_status: deliveryStatus }),
    })
  }

  const order = mockState.orders.find((o) => o.order_id === orderId)
  if (!order) {
    throw createApiError(`Pesanan ${orderId} tidak ditemukan.`, 404)
  }

  // BR-15 & Bagian 5.17: Hanya 1 transisi manual (PESANAN_MASUK -> DISIAPKAN_DI_HUB)
  if (
    deliveryStatus === 'DIANGKUT_TRUK' ||
    deliveryStatus === 'TIBA_DI_PEMBELI'
  ) {
    throw createApiError(
      'Status pengiriman diatur otomatis oleh perjalanan truk.',
      400
    )
  }

  if (
    order.delivery_status !== 'PESANAN_MASUK' ||
    deliveryStatus !== 'DISIAPKAN_DI_HUB'
  ) {
    throw createApiError(
      'Status pesanan tidak boleh melompat atau mundur.',
      400
    )
  }

  order.delivery_status = 'DISIAPKAN_DI_HUB'
  setOrderTrackingStep(
    order,
    'DISIAPKAN_DI_HUB',
    mockState.environment.simulated_now
  )

  return cloneData(order)
}

// ==================== 5.9 - 5.13 AI RECOMMENDATIONS & TRIPS ====================

export async function getAiRecommendations(status) {
  if (!USE_MOCK_API) {
    const query = buildQueryString({ status })
    return requestApi(`/api/ai/recommendations${query}`)
  }

  evaluateRunningTrips()

  const list = status
    ? mockState.aiRecommendations.filter((rec) => rec.status === status)
    : mockState.aiRecommendations

  return cloneData(list)
}

export async function generateRecommendation(payload = {}) {
  if (!USE_MOCK_API) {
    return requestApi('/api/ai/recommendations/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  }

  evaluateRunningTrips()

  const activeStatuses = [
    'MENUNGGU_PERSETUJUAN',
    'DIREVISI_AI',
    'DISETUJUI',
    'BERJALAN',
  ]
  const activePlans = mockState.aiRecommendations.filter((r) =>
    activeStatuses.includes(r.status)
  )

  const findActivePlanForBatch = (batchId) =>
    activePlans.find((r) => (r.batch_ids || []).includes(batchId))
  const findActivePlanForOrder = (orderId) =>
    activePlans.find((r) => (r.order_ids || []).includes(orderId))

  const unassignedPendingOrders = mockState.orders.filter(
    (o) =>
      ['PESANAN_MASUK', 'DISIAPKAN_DI_HUB'].includes(o.delivery_status) &&
      !o.trip_recommendation_id &&
      !findActivePlanForOrder(o.order_id)
  )

  const tripDate =
    payload.trip_date ||
    unassignedPendingOrders
      .map((o) => o.delivery_date)
      .sort()[0] ||
    getWitaDateOnly(mockState.environment.simulated_now)

  let selectedBatches = []
  if (Array.isArray(payload.batch_ids) && payload.batch_ids.length > 0) {
    for (const batchId of payload.batch_ids) {
      const existingPlan = findActivePlanForBatch(batchId)
      if (existingPlan) {
        throw createApiError(
          `${batchId} sudah termasuk dalam rencana ${existingPlan.recommendation_id}.`,
          400
        )
      }
      const batch = mockState.batches.find((b) => b.batch_id === batchId)
      if (batch) {
        selectedBatches.push(batch)
      }
    }
  } else {
    selectedBatches = mockState.batches.filter(
      (b) =>
        ['MENUNGGU_LOGISTIK', 'DIALOKASIKAN_EKSPOR'].includes(b.status) &&
        !b.trip_recommendation_id &&
        !findActivePlanForBatch(b.batch_id)
    )
  }

  let selectedOrders = []
  if (Array.isArray(payload.order_ids) && payload.order_ids.length > 0) {
    for (const orderId of payload.order_ids) {
      const existingPlan = findActivePlanForOrder(orderId)
      if (existingPlan) {
        throw createApiError(
          `${orderId} sudah termasuk dalam rencana ${existingPlan.recommendation_id}.`,
          400
        )
      }
      const order = mockState.orders.find((o) => o.order_id === orderId)
      if (order) {
        selectedOrders.push(order)
      }
    }
  } else {
    selectedOrders = unassignedPendingOrders.filter(
      (o) => o.delivery_date === tripDate
    )
  }

  if (selectedBatches.length === 0 && selectedOrders.length === 0) {
    throw createApiError(
      'Tidak ada muatan yang perlu diangkut untuk tanggal tersebut.',
      400
    )
  }

  // Susun muatan OUTBOUND & RETURN (BR-11, BR-13)
  const hubLoads = []
  const outboundStops = []
  const returnCsLoads = []
  const returnStops = []
  const involvedBatchIds = new Set()
  const involvedOrderIds = []
  const warnings = []
  const unassignedItems = []

  // Batch dari HUB ke COLD_STORAGE atau ARMADA_EKSPOR
  const csUnloads = []
  const exportUnloads = []

  selectedBatches.forEach((batch) => {
    if (batch.storage_route === 'COLD_STORAGE' && batch.current_location === 'HUB') {
      const cargo = {
        cargo_type: 'KE_COLD_STORAGE',
        batch_id: batch.batch_id,
        order_id: null,
        qty_kg: batch.weight_kg,
      }
      hubLoads.push(cargo)
      csUnloads.push(cargo)
      involvedBatchIds.add(batch.batch_id)
    } else if (
      batch.storage_route === 'EKSPOR' &&
      batch.current_location === 'HUB'
    ) {
      const cargo = {
        cargo_type: 'KE_ARMADA_EKSPOR',
        batch_id: batch.batch_id,
        order_id: null,
        qty_kg: batch.weight_kg,
      }
      hubLoads.push(cargo)
      exportUnloads.push(cargo)
      involvedBatchIds.add(batch.batch_id)
    }
  })

  if (csUnloads.length > 0) {
    outboundStops.push({
      stop_no: 0,
      leg: 'OUTBOUND',
      stop_type: 'COLD_STORAGE',
      location_id: 'LOC-CS-01',
      location_name: 'Cold Storage Mitra Tabanan',
      eta: '',
      status: 'MENUNGGU',
      loads: [],
      unloads: csUnloads,
    })
  }

  selectedOrders.forEach((order) => {
    const orderAllocations = order.items.flatMap((it) => it.allocations || [])
    const hasColdStorageSource = orderAllocations.some((al) => {
      const b = mockState.batches.find((item) => item.batch_id === al.batch_id)
      return b?.current_location === 'COLD_STORAGE'
    })
    const hasHubSource = orderAllocations.some((al) => {
      const b = mockState.batches.find((item) => item.batch_id === al.batch_id)
      return b?.current_location === 'HUB'
    })

    if (hasColdStorageSource && hasHubSource) {
      warnings.push(
        `Pesanan ${order.order_id} memiliki alokasi campuran Hub & Cold Storage sehingga dikirim pada leg RETURN (BR-11).`
      )
    }

    const buyerUnloads = []
    orderAllocations.forEach((al) => {
      const b = mockState.batches.find((item) => item.batch_id === al.batch_id)
      involvedBatchIds.add(al.batch_id)

      if (b?.current_location === 'COLD_STORAGE') {
        const cargo = {
          cargo_type: 'DARI_COLD_STORAGE_KE_PEMBELI',
          batch_id: al.batch_id,
          order_id: order.order_id,
          qty_kg: al.qty_kg,
        }
        returnCsLoads.push(cargo)
        buyerUnloads.push(cargo)
      } else {
        const cargo = {
          cargo_type: 'KE_PEMBELI',
          batch_id: al.batch_id,
          order_id: order.order_id,
          qty_kg: al.qty_kg,
        }
        hubLoads.push(cargo)
        buyerUnloads.push(cargo)
      }
    })

    const buyerStop = {
      stop_no: 0,
      leg: hasColdStorageSource ? 'RETURN' : 'OUTBOUND',
      stop_type: 'PEMBELI',
      location_id: order.delivery_location_id,
      location_name: order.delivery_location_name,
      eta: '',
      status: 'MENUNGGU',
      loads: [],
      unloads: buyerUnloads,
    }

    if (hasColdStorageSource) {
      returnStops.push(buyerStop)
    } else {
      outboundStops.push(buyerStop)
    }

    involvedOrderIds.push(order.order_id)
  })

  if (exportUnloads.length > 0) {
    outboundStops.push({
      stop_no: 0,
      leg: 'OUTBOUND',
      stop_type: 'ARMADA_EKSPOR',
      location_id: 'LOC-EXP-01',
      location_name: 'Titik Serah Armada Ekspor',
      eta: '',
      status: 'MENUNGGU',
      loads: [],
      unloads: exportUnloads,
    })
  }

  const orderedOutbound = reorderLegByNearestDistance(
    outboundStops,
    'LOC-HUB-01'
  )
  const lastOutboundLoc =
    orderedOutbound[orderedOutbound.length - 1]?.location_id || 'LOC-HUB-01'

  const finalReturnStops = []
  if (returnCsLoads.length > 0) {
    finalReturnStops.push({
      stop_no: 0,
      leg: 'RETURN',
      stop_type: 'COLD_STORAGE',
      location_id: 'LOC-CS-01',
      location_name: 'Cold Storage Mitra Tabanan',
      eta: '',
      status: 'MENUNGGU',
      loads: returnCsLoads,
      unloads: [],
    })
  }
  const orderedReturnBuyers = reorderLegByNearestDistance(
    returnStops,
    returnCsLoads.length > 0 ? 'LOC-CS-01' : lastOutboundLoc
  )
  finalReturnStops.push(...orderedReturnBuyers)

  const rawStops = [
    {
      stop_no: 1,
      leg: 'OUTBOUND',
      stop_type: 'HUB',
      location_id: 'LOC-HUB-01',
      location_name: 'Hub Stroberi Bedugul',
      eta: '',
      status: 'MENUNGGU',
      loads: hubLoads,
      unloads: [],
    },
    ...orderedOutbound,
    ...finalReturnStops,
    {
      stop_no: 0,
      leg: 'RETURN',
      stop_type: 'HUB',
      location_id: 'LOC-HUB-01',
      location_name: 'Hub Stroberi Bedugul',
      eta: '',
      status: 'MENUNGGU',
      loads: [],
      unloads: [],
    },
  ]

  const outboundLoadKg = hubLoads.reduce((sum, item) => sum + item.qty_kg, 0)
  const returnLoadKg = returnCsLoads.reduce((sum, item) => sum + item.qty_kg, 0)
  const requiredCapacity = Math.max(outboundLoadKg, returnLoadKg, 1)

  let chosenVehicle
  if (payload.vehicle_id) {
    chosenVehicle = mockState.vehicles.find(
      (v) => v.vehicle_id === payload.vehicle_id
    )
    if (!chosenVehicle) {
      throw createApiError(`Armada ${payload.vehicle_id} tidak ditemukan.`, 404)
    }
  } else {
    const sortedVehicles = [...mockState.vehicles]
      .filter((v) => v.is_available)
      .sort((a, b) => a.base_fee - b.base_fee)
    chosenVehicle =
      sortedVehicles.find((v) => v.capacity_kg >= requiredCapacity) ||
      sortedVehicles[sortedVehicles.length - 1] ||
      mockState.vehicles[0]
  }

  if (requiredCapacity > chosenVehicle.capacity_kg) {
    warnings.push(
      `Muatan puncak (${requiredCapacity} kg) mendekati/melebihi kapasitas ${chosenVehicle.vehicle_id} (${chosenVehicle.capacity_kg} kg).`
    )
  }

  const departureTime = `${tripDate}T07:00:00+08:00`
  const computed = computeTripMetricsAndEtas(
    rawStops,
    chosenVehicle,
    departureTime
  )

  const nextIdNum = 101 + mockState.aiRecommendations.length
  const newRecommendation = {
    recommendation_id: `REC-AI-${nextIdNum}`,
    status: 'MENUNGGU_PERSETUJUAN',
    trip_date: tripDate,
    batch_ids: Array.from(involvedBatchIds),
    order_ids: involvedOrderIds,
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
    estimated_return_time: computed.estimated_return_time,
    dispatched_at: null,
    completed_at: null,
    stops: computed.stops,
    metrics: computed.metrics,
    ai_explanation: `Rencana perjalanan dua arah menggunakan ${chosenVehicle.vehicle_type} (${chosenVehicle.plate_number}) untuk ${involvedBatchIds.size} batch dan ${involvedOrderIds.length} pesanan dengan total jarak ${computed.metrics.total_distance_km} km dan estimasi biaya ${formatRupiah(computed.metrics.total_cost)}.`,
    warnings,
    unassigned_items: unassignedItems,
    is_fallback_mode: false,
    tool_calls: [
      {
        step: 1,
        tool_name: 'get_pending_cargo',
        summary: `${involvedBatchIds.size} batch dan ${involvedOrderIds.length} pesanan untuk ${tripDate}.`,
        status: 'OK',
        duration_ms: 28,
      },
      {
        step: 2,
        tool_name: 'list_vehicles',
        summary: `Memilih ${chosenVehicle.vehicle_id} (kapasitas ${chosenVehicle.capacity_kg} kg).`,
        status: 'OK',
        duration_ms: 14,
      },
      {
        step: 3,
        tool_name: 'plan_route',
        summary: `Rute dua arah ${computed.stops.length} titik, jarak ${computed.metrics.total_distance_km} km.`,
        status: 'OK',
        duration_ms: 74,
      },
      {
        step: 4,
        tool_name: 'check_constraints',
        summary:
          warnings.length === 0
            ? 'Kapasitas dan alokasi FEFO memenuhi syarat.'
            : `${warnings.length} catatan peringatan terdeteksi.`,
        status: 'OK',
        duration_ms: 19,
      },
      {
        step: 5,
        tool_name: 'compute_cost',
        summary: `Total ${formatRupiah(computed.metrics.total_cost)}, ${formatRupiah(computed.metrics.cost_per_kg)}/kg.`,
        status: 'OK',
        duration_ms: 11,
      },
    ],
    quick_reject_reasons: [...QUICK_REJECT_REASONS],
    discussion_history: [],
  }

  mockState.aiRecommendations.unshift(newRecommendation)
  return cloneData(newRecommendation)
}

export async function approveRecommendation(recommendationId) {
  if (!USE_MOCK_API) {
    return requestApi(`/api/ai/recommendations/${recommendationId}/approve`, {
      method: 'POST',
    })
  }

  const rec = mockState.aiRecommendations.find(
    (item) => item.recommendation_id === recommendationId
  )
  if (!rec) {
    throw createApiError(
      `Rencana pengiriman ${recommendationId} tidak ditemukan.`,
      404
    )
  }

  if (['DISETUJUI', 'BERJALAN', 'SELESAI'].includes(rec.status)) {
    throw createApiError('Rencana ini sudah disetujui.', 400)
  }
  if (rec.status === 'DITOLAK') {
    throw createApiError('Rencana ini sudah ditolak.', 400)
  }

  rec.status = 'DISETUJUI'

  // Cadangkan armada
  const vehicle = mockState.vehicles.find(
    (v) => v.vehicle_id === rec.vehicle?.vehicle_id
  )
  if (vehicle) {
    vehicle.is_available = false
  }

  // Perbarui pesanan dalam rencana
  ;(rec.order_ids || []).forEach((orderId) => {
    const order = mockState.orders.find((o) => o.order_id === orderId)
    if (!order) {
      return
    }

    const stopForOrder = rec.stops.find((s) =>
      (s.unloads || []).some((u) => u.order_id === orderId)
    )
    order.trip_recommendation_id = rec.recommendation_id
    order.delivery_leg = stopForOrder?.leg || 'OUTBOUND'
    order.delivery_status = 'DISIAPKAN_DI_HUB'
    setOrderTrackingStep(
      order,
      'DISIAPKAN_DI_HUB',
      mockState.environment.simulated_now
    )
  })

  // Perbarui batch dalam rencana & alokasi biaya proporsional berat (BR-14 & BR-09)
  ;(rec.batch_ids || []).forEach((batchId) => {
    const batch = mockState.batches.find((b) => b.batch_id === batchId)
    if (!batch) {
      return
    }
    batch.trip_recommendation_id = rec.recommendation_id
    if (rec.metrics?.cost_per_kg) {
      batch.estimated_logistics_and_storage_cost_per_kg =
        rec.metrics.cost_per_kg
      recalculateBatchFinancials(batch, false)
    }
  })

  return cloneData(rec)
}

export async function rejectRecommendation(recommendationId, reason) {
  if (!USE_MOCK_API) {
    return requestApi(`/api/ai/recommendations/${recommendationId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    })
  }

  const trimmedReason = String(reason || '').trim()
  if (trimmedReason.length === 0 || trimmedReason.length > 300) {
    throw createApiError(
      'Alasan penolakan wajib diisi (1 sampai 300 karakter).',
      422
    )
  }

  const rec = mockState.aiRecommendations.find(
    (item) => item.recommendation_id === recommendationId
  )
  if (!rec) {
    throw createApiError(
      `Rencana pengiriman ${recommendationId} tidak ditemukan.`,
      404
    )
  }

  if (!['MENUNGGU_PERSETUJUAN', 'DIREVISI_AI'].includes(rec.status)) {
    throw createApiError(
      'Rencana yang sudah disetujui tidak bisa ditolak.',
      400
    )
  }

  const now = mockState.environment.simulated_now
  rec.discussion_history.push({
    role: 'HUB',
    message: trimmedReason,
    timestamp: now,
  })

  const lower = trimmedReason.toLowerCase()
  let aiReply

  if (
    lower.includes('urutan') ||
    lower.includes('rute') ||
    lower.includes('pemberhentian') ||
    lower.includes('jarak')
  ) {
    // Arahkan ulang ke alur jarak terdekat (nearest-neighbor)
    const firstHub = rec.stops[0]
    const lastHub = rec.stops[rec.stops.length - 1]
    const middleStops = rec.stops.slice(1, -1)

    const outboundMiddle = middleStops.filter((s) => s.leg === 'OUTBOUND')
    const returnMiddle = middleStops.filter((s) => s.leg === 'RETURN')

    const reorderedOutbound = reorderLegByNearestDistance(
      outboundMiddle,
      firstHub.location_id
    )

    // Pada RETURN, jaga stop muat COLD_STORAGE tetap sebelum stop PEMBELI
    const returnCsLoads = returnMiddle.filter(
      (s) => s.stop_type === 'COLD_STORAGE' && (s.loads || []).length > 0
    )
    const returnOthers = returnMiddle.filter(
      (s) => !(s.stop_type === 'COLD_STORAGE' && (s.loads || []).length > 0)
    )
    const returnStartLoc =
      returnCsLoads[0]?.location_id ||
      reorderedOutbound[reorderedOutbound.length - 1]?.location_id ||
      firstHub.location_id
    const reorderedReturn = [
      ...returnCsLoads,
      ...reorderLegByNearestDistance(returnOthers, returnStartLoc),
    ]

    const newStops = [firstHub, ...reorderedOutbound, ...reorderedReturn, lastHub]
    const computed = computeTripMetricsAndEtas(
      newStops,
      rec.vehicle,
      rec.departure_time
    )

    rec.stops = computed.stops
    rec.estimated_return_time = computed.estimated_return_time
    rec.metrics = computed.metrics
    rec.status = 'DIREVISI_AI'
    aiReply = `Urutan pemberhentian telah disusun ulang mengikuti alur jarak terdekat (${computed.metrics.total_distance_km} km, estimasi biaya ${formatRupiah(computed.metrics.total_cost)}).`
    rec.ai_explanation = `${aiReply} Seluruh muatan berangkat dan pulang tetap terjaga sesuai aturan FEFO.`
  } else if (
    lower.includes('biaya') ||
    lower.includes('mahal') ||
    lower.includes('hemat')
  ) {
    const peakLoad = rec.metrics?.peak_load_kg || 0
    const cheaperVehicle = [...mockState.vehicles]
      .filter(
        (v) =>
          v.is_available &&
          v.capacity_kg >= peakLoad &&
          v.base_fee < rec.vehicle.base_fee
      )
      .sort((a, b) => a.base_fee - b.base_fee)[0]

    if (cheaperVehicle) {
      rec.vehicle = {
        vehicle_id: cheaperVehicle.vehicle_id,
        vendor_name: cheaperVehicle.vendor_name,
        vehicle_type: cheaperVehicle.vehicle_type,
        plate_number: cheaperVehicle.plate_number,
        capacity_kg: cheaperVehicle.capacity_kg,
        has_thermal_box: cheaperVehicle.has_thermal_box,
        base_fee: cheaperVehicle.base_fee,
        per_km_fee: cheaperVehicle.per_km_fee,
      }
      const computed = computeTripMetricsAndEtas(
        rec.stops,
        rec.vehicle,
        rec.departure_time
      )
      rec.stops = computed.stops
      rec.estimated_return_time = computed.estimated_return_time
      rec.metrics = computed.metrics
      rec.status = 'DIREVISI_AI'
      aiReply = `Armada dialihkan ke ${cheaperVehicle.vehicle_type} (${cheaperVehicle.plate_number}) yang lebih hemat dengan total biaya baru ${formatRupiah(computed.metrics.total_cost)}.`
      rec.ai_explanation = aiReply
    } else {
      rec.status = 'DITOLAK'
      aiReply =
        'Tidak tersedia armada lebih murah yang mencukupi kapasitas muatan saat ini. Rencana ditandai DITOLAK.'
    }
  } else if (
    lower.includes('jadwal') ||
    lower.includes('jam') ||
    lower.includes('berangkat') ||
    lower.includes('waktu')
  ) {
    const shiftedDeparture = addHoursWitaIso(rec.departure_time, 2)
    const computed = computeTripMetricsAndEtas(
      rec.stops,
      rec.vehicle,
      shiftedDeparture
    )
    rec.departure_time = shiftedDeparture
    rec.stops = computed.stops
    rec.estimated_return_time = computed.estimated_return_time
    rec.metrics = computed.metrics
    rec.status = 'DIREVISI_AI'
    aiReply = `Jadwal keberangkatan digeser 2 jam ke ${getWitaClockHHMM(shiftedDeparture)} WITA dan seluruh ETA pemberhentian telah diperbarui.`
    rec.ai_explanation = aiReply
  } else if (
    lower.includes('kapasitas') ||
    lower.includes('kendaraan') ||
    lower.includes('armada') ||
    lower.includes('jenis')
  ) {
    const largerVehicle = [...mockState.vehicles]
      .filter(
        (v) => v.is_available && v.capacity_kg > rec.vehicle.capacity_kg
      )
      .sort((a, b) => a.capacity_kg - b.capacity_kg)[0]

    if (largerVehicle) {
      rec.vehicle = {
        vehicle_id: largerVehicle.vehicle_id,
        vendor_name: largerVehicle.vendor_name,
        vehicle_type: largerVehicle.vehicle_type,
        plate_number: largerVehicle.plate_number,
        capacity_kg: largerVehicle.capacity_kg,
        has_thermal_box: largerVehicle.has_thermal_box,
        base_fee: largerVehicle.base_fee,
        per_km_fee: largerVehicle.per_km_fee,
      }
      const computed = computeTripMetricsAndEtas(
        rec.stops,
        rec.vehicle,
        rec.departure_time
      )
      rec.stops = computed.stops
      rec.estimated_return_time = computed.estimated_return_time
      rec.metrics = computed.metrics
      rec.status = 'DIREVISI_AI'
      aiReply = `Armada ditingkatkan ke ${largerVehicle.vehicle_type} (${largerVehicle.plate_number}, kapasitas ${largerVehicle.capacity_kg} kg) dengan estimasi biaya ${formatRupiah(computed.metrics.total_cost)}.`
      rec.ai_explanation = aiReply
    } else {
      rec.status = 'DITOLAK'
      aiReply =
        'Tidak ada armada dengan kapasitas lebih besar yang tersedia saat ini. Rencana ditandai DITOLAK.'
    }
  } else {
    const shiftedDeparture = addHoursWitaIso(rec.departure_time, 1)
    const computed = computeTripMetricsAndEtas(
      rec.stops,
      rec.vehicle,
      shiftedDeparture
    )
    rec.departure_time = shiftedDeparture
    rec.stops = computed.stops
    rec.estimated_return_time = computed.estimated_return_time
    rec.metrics = computed.metrics
    rec.status = 'DIREVISI_AI'
    aiReply = `Rencana telah disesuaikan berdasarkan catatan Hub (berangkat pukul ${getWitaClockHHMM(shiftedDeparture)} WITA, jarak ${computed.metrics.total_distance_km} km).`
    rec.ai_explanation = aiReply
  }

  rec.discussion_history.push({
    role: 'AI',
    message: aiReply,
    timestamp: now,
  })

  rec.tool_calls.push({
    step: rec.tool_calls.length + 1,
    tool_name: 'revise_trip_plan',
    summary: aiReply,
    status: 'OK',
    duration_ms: 42,
  })

  return cloneData(rec)
}

export async function dispatchRecommendation(recommendationId) {
  if (!USE_MOCK_API) {
    return requestApi(`/api/ai/recommendations/${recommendationId}/dispatch`, {
      method: 'POST',
    })
  }

  const rec = mockState.aiRecommendations.find(
    (item) => item.recommendation_id === recommendationId
  )
  if (!rec) {
    throw createApiError(
      `Rencana pengiriman ${recommendationId} tidak ditemukan.`,
      404
    )
  }

  if (rec.status !== 'DISETUJUI') {
    throw createApiError('Rencana belum disetujui.', 400)
  }

  const dispatchedAt = mockState.environment.simulated_now
  rec.status = 'BERJALAN'
  rec.dispatched_at = dispatchedAt
  rec.departure_time = dispatchedAt

  // Hitung ulang ETA seluruh stop dari simulated_now
  const computed = computeTripMetricsAndEtas(
    rec.stops,
    rec.vehicle,
    dispatchedAt
  )
  rec.stops = computed.stops
  rec.estimated_return_time = computed.estimated_return_time

  // Stop 1 (HUB) langsung SELESAI dan muatan dari HUB mulai dikirim
  const firstStop = rec.stops[0]
  if (firstStop) {
    firstStop.status = 'SELESAI'
    ;(firstStop.loads || []).forEach((item) => {
      const batch = mockState.batches.find(
        (b) => b.batch_id === item.batch_id
      )

      if (item.cargo_type === 'KE_COLD_STORAGE' && batch) {
        batch.status = 'DALAM_PENGIRIMAN_KE_COLD_STORAGE'
        batch.current_location = 'DALAM_PERJALANAN'
      } else if (item.cargo_type === 'KE_ARMADA_EKSPOR' && batch) {
        batch.status = 'DALAM_PENGIRIMAN_KE_ARMADA_EKSPOR'
        batch.current_location = 'DALAM_PERJALANAN'
      } else if (item.cargo_type === 'KE_PEMBELI') {
        if (batch && batch.available_kg === 0) {
          batch.current_location = 'DALAM_PERJALANAN'
        }
        if (item.order_id) {
          const order = mockState.orders.find(
            (o) => o.order_id === item.order_id
          )
          if (order) {
            order.delivery_status = 'DIANGKUT_TRUK'
            setOrderTrackingStep(order, 'DIANGKUT_TRUK', dispatchedAt)
          }
        }
      }
    })
  }

  return cloneData(rec)
}

export function resetMockState() {
  mockState = createInitialMockState()
}
