import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { useInbox } from '../../context/InboxContext'
import { useSuccessToast } from '../../context/SuccessToastContext'
import {
  approveRecommendation,
  dispatchRecommendation,
  generateRecommendation,
  getAiRecommendations,
  getOrders,
  getVehicleOptions,
  getVehicles,
} from '../../services/api'
import {
  formatRupiah,
  formatWeight,
  formatWitaDate,
  formatWitaDateTime,
  formatWitaTime,
  roundWeight,
} from '../../utils/formatters'
import AiBadge from '../../components/ui/AiBadge'
import Button from '../../components/ui/Button'
import FadeUp from '../../components/ui/FadeUp'
import InfoTooltip from '../../components/ui/InfoTooltip'
import PlanApprovedModal from '../../components/hub/rencana/PlanApprovedModal'
import RejectRecommendationModal from '../../components/hub/rencana/RejectRecommendationModal'
import VehicleDetailModal from '../../components/hub/rencana/VehicleDetailModal'
import VehicleOptionsCard from '../../components/hub/rencana/VehicleOptionsCard'

const STATUS_BADGE_META = {
  MENUNGGU_PERSETUJUAN: {
    label: 'Menunggu persetujuan',
    className: 'bg-[#F1F5F9] text-[#141A21] border border-[#E2E8F0]',
  },
  DIREVISI_AI: {
    label: 'Direvisi AI',
    className: 'bg-[#FEF3C7] text-[#92400E] border border-[#FCD34D]',
  },
  DISETUJUI: {
    label: 'Disetujui',
    className: 'bg-[#F1F5F9] text-[#141A21] border border-[#E2E8F0]',
  },
  BERJALAN: {
    label: 'Berjalan',
    className: 'bg-[#F1F5F9] text-[#141A21] border border-[#E2E8F0]',
  },
  SELESAI: {
    label: 'Selesai',
    className: 'bg-[#F1F5F9] text-[#141A21] border border-[#E2E8F0]',
  },
  DITOLAK: {
    label: 'Ditolak',
    className: 'bg-[#FFEDC2] text-[#141A21] border border-black/10',
  },
}

const TRIGGER_LABELS = {
  ALOKASI_BATCH: 'alokasi batch',
  PESANAN: 'pesanan',
  WAKTU: 'waktu',
  MANUAL: 'manual',
}

const STOP_TYPE_LABELS = {
  HUB: 'Hub',
  COLD_STORAGE: 'Cold storage',
  PEMBELI: 'Pembeli',
  ARMADA_EKSPOR: 'Armada ekspor',
}

const WAITING_STATUSES = ['MENUNGGU_PERSETUJUAN', 'DIREVISI_AI', 'DISETUJUI']

const MIN_AI_OVERLAY_MS = 4500

function getTabForStatus(status) {
  if (WAITING_STATUSES.includes(status)) {
    return 'MENUNGGU'
  }
  if (status === 'BERJALAN') {
    return 'BERJALAN'
  }
  if (status === 'DITOLAK') {
    return 'DITOLAK'
  }
  return 'SELESAI'
}

/**
 * Format jam WITA menjadi "HH.mm" sesuai desain Berry Slate.
 */
function formatClockDot(isoString) {
  if (!isoString) {
    return '--.--'
  }
  const timeWita = formatWitaTime(isoString)
  if (timeWita === '-') {
    return '--.--'
  }
  return timeWita.replace(/\s+WITA$/, '').replace(':', '.')
}

/**
 * Format tanggal rencana dengan nama hari WITA (mis. "Senin, 21 Des 2026").
 */
function formatTripHeaderDate(tripDate) {
  if (!tripDate) {
    return '-'
  }
  const raw = String(tripDate).trim()
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00+08:00`)
    : new Date(raw)
  if (Number.isNaN(parsed.getTime())) {
    return formatWitaDate(tripDate)
  }
  const weekday = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    timeZone: 'Asia/Makassar',
  }).format(parsed)
  return `${weekday}, ${formatWitaDate(tripDate)}`
}

/**
 * Menyusun label ringkas satu item muatan pada stop `loads[]`.
 */
function formatLoadCargoItem(cargo, orderMap) {
  const effectiveQty = cargo.actual_qty_kg ?? cargo.qty_kg
  const qtyText = formatWeight(effectiveQty)
  const reweighNote =
    cargo.actual_qty_kg !== null &&
    cargo.actual_qty_kg !== undefined &&
    cargo.actual_qty_kg !== cargo.qty_kg
      ? ` (awal ${formatWeight(cargo.qty_kg)})`
      : ''

  if (cargo.cargo_type === 'KE_COLD_STORAGE') {
    return `${qtyText}${reweighNote} ke Cold Storage (${cargo.batch_id})`
  }
  if (cargo.cargo_type === 'KE_ARMADA_EKSPOR') {
    return `${qtyText}${reweighNote} ke Armada Ekspor (${cargo.batch_id})`
  }
  if (cargo.cargo_type === 'DARI_COLD_STORAGE_KE_PEMBELI') {
    return `${qtyText}${reweighNote} ${cargo.batch_id}${
      cargo.order_id ? ` untuk ${cargo.order_id}` : ''
    }`
  }
  const order = cargo.order_id ? orderMap.get(cargo.order_id) : null
  const destinationLabel = order?.delivery_location_name || cargo.order_id
  if (destinationLabel) {
    return `${qtyText}${reweighNote} ke ${destinationLabel} (${cargo.batch_id})`
  }
  return `${qtyText}${reweighNote} (${cargo.batch_id})`
}

/**
 * Menyusun label ringkas satu item bongkar pada stop `unloads[]`.
 */
function formatUnloadCargoItem(cargo, orderMap) {
  const effectiveQty = cargo.actual_qty_kg ?? cargo.qty_kg
  const qtyText = formatWeight(effectiveQty)
  const reweighNote =
    cargo.actual_qty_kg !== null &&
    cargo.actual_qty_kg !== undefined &&
    cargo.actual_qty_kg !== cargo.qty_kg
      ? ` (awal ${formatWeight(cargo.qty_kg)})`
      : ''

  if (cargo.order_id) {
    const order = orderMap.get(cargo.order_id)
    const recipientPart = order?.recipient_name
      ? ` · ${order.recipient_name}`
      : ''
    return `${qtyText}${reweighNote} ${cargo.batch_id} untuk ${cargo.order_id}${recipientPart}`
  }
  return `${qtyText}${reweighNote} ${cargo.batch_id}`
}

/**
 * Menyusun label tujuan ringkas untuk satu baris pada panel "Muatan ditahan" (Figma 2404:772).
 */
function formatHeldCargoDescription(cargo, stops, orderMap) {
  const safeStops = Array.isArray(stops) ? stops : []

  if (cargo.order_id) {
    const order = orderMap.get(cargo.order_id)
    const matchingUnloadStop = safeStops.find((stop) =>
      (stop.unloads || []).some(
        (u) => u.order_id === cargo.order_id && u.batch_id === cargo.batch_id
      )
    )
    const destName =
      order?.delivery_location_name || matchingUnloadStop?.location_name || null
    return destName ? `${cargo.order_id} ke ${destName}` : cargo.order_id
  }

  if (cargo.cargo_type === 'KE_COLD_STORAGE') {
    const csStop = safeStops.find((stop) => stop.stop_type === 'COLD_STORAGE')
    return `Ke ${csStop?.location_name || 'Cold Storage'}`
  }

  if (cargo.cargo_type === 'KE_ARMADA_EKSPOR') {
    const exportStop = safeStops.find(
      (stop) => stop.stop_type === 'ARMADA_EKSPOR'
    )
    return `Ke ${exportStop?.location_name || 'Titik Serah Armada Ekspor'}`
  }

  const matchingUnloadStop = safeStops.find((stop) =>
    (stop.unloads || []).some((u) => u.batch_id === cargo.batch_id)
  )
  if (matchingUnloadStop?.location_name) {
    return `Ke ${matchingUnloadStop.location_name}`
  }
  return String(cargo.cargo_type || 'Muatan ditahan').replace(/_/g, ' ')
}

/**
 * Mengambil seluruh order_id yang dimuat di stop HUB (BR-15).
 */
function getHubLoadOrderIds(rec) {
  if (!rec || !Array.isArray(rec.stops)) {
    return []
  }
  const hubStops = rec.stops.filter(
    (stop) => stop.stop_type === 'HUB' && (stop.loads || []).length > 0
  )
  const ids = new Set()
  hubStops.forEach((stop) => {
    ;(stop.loads || []).forEach((cargo) => {
      if (cargo.order_id) {
        ids.add(cargo.order_id)
      }
    })
  })
  return Array.from(ids)
}

function getToolCallStatusMeta(rawStatus) {
  const status = String(rawStatus || 'OK').toUpperCase()
  if (status === 'OK') {
    return {
      label: 'OK',
      className: 'bg-emerald-400/90 text-slate-950',
      isError: false,
    }
  }
  if (status === 'ERROR') {
    return {
      label: 'ERROR',
      className: 'bg-[#FDEAE9] text-[#AE2D3F] border border-[#AE2D3F]/30',
      isError: true,
    }
  }
  if (status === 'FALLBACK') {
    return {
      label: 'FALLBACK',
      className: 'bg-[#FEF3C7] text-[#92400E] border border-[#FCD34D]',
      isError: false,
    }
  }
  return {
    label: status,
    className: 'bg-[#FEF3C7] text-[#92400E] border border-[#FCD34D]',
    isError: false,
  }
}

function hasExplainPlanTrace(rec) {
  return (
    Array.isArray(rec?.tool_calls) &&
    rec.tool_calls.some(
      (tc) => String(tc?.tool_name || '').toLowerCase() === 'explain_plan'
    )
  )
}

/**
 * Total kg muatan yang dimuat pada rencana (seluruh baris LOAD di stops).
 */
function getCarriedKgFromRec(rec) {
  if (!rec || !Array.isArray(rec.stops)) {
    return 0
  }
  const total = rec.stops.reduce(
    (sum, stop) =>
      sum +
      (stop.loads || []).reduce(
        (s, cargo) => s + Number(cargo?.qty_kg || 0),
        0
      ),
    0
  )
  return roundWeight(total)
}

/**
 * Halaman Pengelola Hub – Rencana Pengiriman AI (`/hub/rencana`, Berry Slate).
 */
export default function HubRencanaPage() {
  const {
    recommendations: contextRecommendations,
    orders: contextOrders,
    batches: contextBatches,
    loading: contextLoading,
    refreshTrigger,
    isResettingDemo,
    triggerRefresh,
    syncRecommendationsSilently,
    showToast,
    handleApiError,
  } = useAppData()
  const { showSuccessToast } = useSuccessToast()
  const { pushActivity } = useInbox()

  const [searchParams, setSearchParams] = useSearchParams()
  const replanParam = searchParams.get('replan')
  const planParam = searchParams.get('plan')

  const [recommendations, setRecommendations] = useState(
    contextRecommendations || []
  )
  const [orders, setOrders] = useState(contextOrders || [])
  const [pageLoading, setPageLoading] = useState(true)

  const [userSelectedTab, setUserSelectedTab] = useState(null)
  const [userSelectedRecId, setUserSelectedRecId] = useState(null)
  const [instruction, setInstruction] = useState('')
  const [busyAction, setBusyAction] = useState(null)
  const [approvedPlanModal, setApprovedPlanModal] = useState(null)
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false)
  const [explanationPollSeed, setExplanationPollSeed] = useState(0)
  const [recsSyncEpoch, setRecsSyncEpoch] = useState(0)
  const [vehicleOptionsReloadSeed, setVehicleOptionsReloadSeed] = useState(0)
  const [vehicleOptionsState, setVehicleOptionsState] = useState({
    recId: null,
    items: [],
    loading: false,
    error: null,
  })
  const [masterVehicles, setMasterVehicles] = useState([])
  const [masterVehiclesLoading, setMasterVehiclesLoading] = useState(false)
  const [vehicleModalState, setVehicleModalState] = useState(null)
  const [isTabletOrDesktopGrid, setIsTabletOrDesktopGrid] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(min-width: 768px)').matches
  )

  const instructionInputRef = useRef(null)
  const focusedReplanRef = useRef(null)
  const masterVehiclesLoadedRef = useRef(false)
  const masterVehiclesInFlightRef = useRef(false)

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return undefined
    }
    const mq = window.matchMedia('(min-width: 768px)')
    const handleChange = (event) => setIsTabletOrDesktopGrid(event.matches)
    mq.addEventListener('change', handleChange)
    return () => mq.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    let cancelled = false

    async function loadRencanaData() {
      try {
        const [recData, orderData] = await Promise.all([
          getAiRecommendations(),
          getOrders(),
        ])
        if (cancelled) {
          return
        }
        setRecommendations(Array.isArray(recData) ? recData : [])
        setOrders(Array.isArray(orderData) ? orderData : [])
        setRecsSyncEpoch((prev) => prev + 1)
      } catch (error) {
        if (!cancelled) {
          handleApiError(error, 'Gagal memuat data rencana pengiriman.')
        }
      } finally {
        if (!cancelled) {
          setPageLoading(false)
        }
      }
    }

    loadRencanaData()
    return () => {
      cancelled = true
    }
  }, [handleApiError, refreshTrigger])

  // Kelompokkan rencana per tab filter
  const groupedRecs = useMemo(() => {
    const waiting = []
    const running = []
    const completed = []
    const rejected = []

    recommendations.forEach((rec) => {
      if (WAITING_STATUSES.includes(rec.status)) {
        waiting.push(rec)
      } else if (rec.status === 'BERJALAN') {
        running.push(rec)
      } else if (rec.status === 'SELESAI') {
        completed.push(rec)
      } else if (rec.status === 'DITOLAK') {
        rejected.push(rec)
      }
    })

    return {
      MENUNGGU: waiting,
      BERJALAN: running,
      SELESAI: completed,
      DITOLAK: rejected,
    }
  }, [recommendations])

  // Rencana target dari query parameter ?replan=<id> atau ?plan=<id>
  const targetQueryId = replanParam || planParam
  const replanTarget = useMemo(() => {
    if (!targetQueryId) {
      return null
    }
    return (
      recommendations.find((rec) => rec.recommendation_id === targetQueryId) ||
      null
    )
  }, [targetQueryId, recommendations])

  const activeTab =
    userSelectedTab ||
    (replanTarget ? getTabForStatus(replanTarget.status) : 'MENUNGGU')

  const activeTabList = useMemo(
    () => groupedRecs[activeTab] || [],
    [groupedRecs, activeTab]
  )

  const selectedRec = useMemo(() => {
    if (activeTabList.length === 0) {
      return null
    }
    const targetId = userSelectedRecId || replanTarget?.recommendation_id || null
    const found = targetId
      ? activeTabList.find((rec) => rec.recommendation_id === targetId)
      : null
    return found || activeTabList[0]
  }, [activeTabList, userSelectedRecId, replanTarget])

  // Fokuskan input instruksi "Susun Ulang" saat membuka ?replan=<id>
  useEffect(() => {
    if (!replanParam || !replanTarget || pageLoading) {
      return
    }
    if (focusedReplanRef.current === replanParam) {
      return
    }
    focusedReplanRef.current = replanParam

    const timer = window.setTimeout(() => {
      const targetInput = instructionInputRef.current
      if (targetInput) {
        targetInput.focus()
        targetInput.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        })
      }
    }, 100)

    return () => window.clearTimeout(timer)
  }, [replanParam, replanTarget, pageLoading])

  const orderMap = useMemo(() => {
    const map = new Map()
    orders.forEach((order) => {
      map.set(order.order_id, order)
    })
    return map
  }, [orders])

  const batchMap = useMemo(() => {
    const map = new Map()
    ;(contextBatches || []).forEach((batch) => {
      map.set(batch.batch_id, batch)
    })
    return map
  }, [contextBatches])

  // Cek aturan BR-15: pesanan muatan HUB wajib SIAP_DIKIRIM sebelum dispatch
  const hubDispatchCheck = useMemo(() => {
    if (!selectedRec) {
      return { hubOrderIds: [], notReadyOrderIds: [], canDispatch: false }
    }
    const hubOrderIds = getHubLoadOrderIds(selectedRec)
    const notReadyOrderIds = hubOrderIds.filter((orderId) => {
      const order = orderMap.get(orderId)
      return !order || order.delivery_status !== 'SIAP_DIKIRIM'
    })
    return {
      hubOrderIds,
      notReadyOrderIds,
      canDispatch:
        selectedRec.status === 'DISETUJUI' && notReadyOrderIds.length === 0,
    }
  }, [selectedRec, orderMap])

  const isLoading = pageLoading && contextLoading && recommendations.length === 0

  const isEditableDraft =
    selectedRec &&
    (selectedRec.status === 'MENUNGGU_PERSETUJUAN' ||
      selectedRec.status === 'DIREVISI_AI')

  const isCargoHeld =
    selectedRec?.status === 'DITOLAK' && Boolean(selectedRec?.cargo_held)

  const heldLoads = useMemo(
    () => (selectedRec?.stops || []).flatMap((s) => s.loads || []),
    [selectedRec]
  )

  const displayedDiscussionHistory = useMemo(
    () =>
      Array.isArray(selectedRec?.discussion_history)
        ? selectedRec.discussion_history
        : [],
    [selectedRec]
  )

  const canApprovePlan = Boolean(isEditableDraft)
  const canReplan = Boolean(isEditableDraft || isCargoHeld)

  const selectedRecId = selectedRec?.recommendation_id || null
  const selectedRecStatus = selectedRec?.status || null
  const selectedRecCargoHeld = Boolean(selectedRec?.cargo_held)
  const selectedRecExplanation = selectedRec?.ai_explanation || ''
  const selectedRecHasExplainTrace = hasExplainPlanTrace(selectedRec)

  const canFetchVehicleOptions = Boolean(
    selectedRecId &&
      (selectedRecStatus === 'MENUNGGU_PERSETUJUAN' ||
        selectedRecStatus === 'DIREVISI_AI' ||
        (selectedRecStatus === 'DITOLAK' && selectedRecCargoHeld))
  )

  // Fetch perbandingan armada HANYA untuk rencana yang bisa diubah (nol HTTP 400 saat/setelah approve atau read-only)
  useEffect(() => {
    if (
      !canFetchVehicleOptions ||
      pageLoading ||
      isResettingDemo ||
      busyAction === 'approve' ||
      busyAction === 'dispatch' ||
      busyAction === 'replan' ||
      busyAction === 'change-vehicle'
    ) {
      return undefined
    }

    let cancelled = false

    async function loadVehicleOptions() {
      setVehicleOptionsState((prev) => ({
        recId: selectedRecId,
        items: prev.recId === selectedRecId ? prev.items : [],
        loading: true,
        error: null,
      }))

      try {
        const data = await getVehicleOptions(selectedRecId)
        if (cancelled) {
          return
        }
        setVehicleOptionsState({
          recId: selectedRecId,
          items: Array.isArray(data) ? data : [],
          loading: false,
          error: null,
        })
      } catch (error) {
        if (cancelled) {
          return
        }
        const detail =
          (typeof error?.detail === 'string' && error.detail.trim()) ||
          (typeof error?.message === 'string' && error.message.trim()) ||
          'Gagal memuat pilihan armada sewa.'
        setVehicleOptionsState({
          recId: selectedRecId,
          items: [],
          loading: false,
          error: detail,
        })
      }
    }

    loadVehicleOptions()
    return () => {
      cancelled = true
    }
  }, [
    selectedRecId,
    selectedRecStatus,
    selectedRecCargoHeld,
    canFetchVehicleOptions,
    pageLoading,
    isResettingDemo,
    busyAction,
    recsSyncEpoch,
    vehicleOptionsReloadSeed,
  ])

  const hasSelectedRec = Boolean(selectedRecId)

  // Mode read-only (Opsi 1): cache daftar master armada via GET /api/vehicles (hanya fetch sekali atau setelah reset demo)
  useEffect(() => {
    if (isResettingDemo) {
      masterVehiclesLoadedRef.current = false
      return undefined
    }
    if (
      !hasSelectedRec ||
      canFetchVehicleOptions ||
      masterVehiclesLoadedRef.current ||
      masterVehiclesInFlightRef.current
    ) {
      return undefined
    }

    let cancelled = false
    masterVehiclesInFlightRef.current = true

    async function loadMasterVehicles() {
      setMasterVehiclesLoading(true)
      try {
        const data = await getVehicles()
        if (!cancelled && Array.isArray(data)) {
          setMasterVehicles(data)
          if (data.length > 0) {
            masterVehiclesLoadedRef.current = true
          }
        }
      } catch {
        // Fallback aman: tetap tampilkan armada dari selectedRec.vehicle
      } finally {
        masterVehiclesInFlightRef.current = false
        if (!cancelled) {
          setMasterVehiclesLoading(false)
        }
      }
    }

    loadMasterVehicles()
    return () => {
      cancelled = true
      masterVehiclesInFlightRef.current = false
    }
  }, [hasSelectedRec, canFetchVehicleOptions, isResettingDemo])

  const displayedVehicleOptions = useMemo(() => {
    if (!selectedRec) {
      return []
    }
    if (canReplan) {
      return vehicleOptionsState.recId === selectedRec.recommendation_id
        ? vehicleOptionsState.items
        : []
    }

    const currentVehicle = selectedRec.vehicle
    const currentVehicleId = currentVehicle?.vehicle_id || null
    const recCarriedKg = getCarriedKgFromRec(selectedRec)

    const buildCurrentReadOnlyOption = () =>
      currentVehicle
        ? {
            vehicle: currentVehicle,
            is_current: true,
            is_recommended: false,
            is_available: true,
            total_cost: selectedRec.metrics?.total_cost ?? null,
            cost_per_kg: selectedRec.metrics?.cost_per_kg ?? null,
            total_distance_km: selectedRec.metrics?.total_distance_km ?? null,
            departure_time: selectedRec.departure_time ?? null,
            estimated_return_time: selectedRec.estimated_return_time ?? null,
            carried_kg: recCarriedKg,
            unassigned_items: Array.isArray(selectedRec.unassigned_items)
              ? selectedRec.unassigned_items
              : [],
            warnings: Array.isArray(selectedRec.warnings)
              ? selectedRec.warnings
              : [],
            is_read_only_other: false,
          }
        : null

    if (!Array.isArray(masterVehicles) || masterVehicles.length === 0) {
      const currentOnly = buildCurrentReadOnlyOption()
      return currentOnly ? [currentOnly] : []
    }

    const mapped = masterVehicles.map((vehicle) => {
      if (currentVehicleId && vehicle.vehicle_id === currentVehicleId) {
        return buildCurrentReadOnlyOption()
      }
      return {
        vehicle: {
          vehicle_id: vehicle.vehicle_id,
          vendor_name: vehicle.vendor_name,
          vehicle_type: vehicle.vehicle_type,
          plate_number: vehicle.plate_number,
          capacity_kg: vehicle.capacity_kg,
          has_thermal_box: Boolean(vehicle.has_thermal_box),
          base_fee: vehicle.base_fee,
          per_km_fee: vehicle.per_km_fee,
        },
        is_current: false,
        is_recommended: false,
        is_available: vehicle.is_available !== false,
        total_cost: null,
        cost_per_kg: null,
        total_distance_km: null,
        departure_time: null,
        estimated_return_time: null,
        carried_kg: null,
        unassigned_items: [],
        warnings: [],
        is_read_only_other: true,
      }
    })

    const hasCurrentInMaster =
      currentVehicleId &&
      mapped.some((opt) => opt?.vehicle?.vehicle_id === currentVehicleId)
    if (!hasCurrentInMaster) {
      const currentOnly = buildCurrentReadOnlyOption()
      if (currentOnly) {
        mapped.unshift(currentOnly)
      }
    }

    return mapped.filter(Boolean)
  }, [selectedRec, canReplan, vehicleOptionsState, masterVehicles])

  const totalDemandKg = useMemo(() => {
    if (!selectedRec) {
      return null
    }
    const recCarried = getCarriedKgFromRec(selectedRec)
    const fullCarrier = displayedVehicleOptions.find(
      (opt) =>
        !opt.is_read_only_other &&
        opt.is_available !== false &&
        Number(opt.carried_kg || 0) > 0 &&
        (!Array.isArray(opt.unassigned_items) ||
          opt.unassigned_items.length === 0)
    )
    if (fullCarrier) {
      return roundWeight(Number(fullCarrier.carried_kg))
    }
    if (
      recCarried > 0 &&
      (!Array.isArray(selectedRec.unassigned_items) ||
        selectedRec.unassigned_items.length === 0)
    ) {
      return recCarried
    }
    const maxCarried = displayedVehicleOptions.reduce(
      (max, opt) => Math.max(max, Number(opt.carried_kg || 0)),
      recCarried
    )
    return maxCarried > 0 ? roundWeight(maxCarried) : null
  }, [selectedRec, displayedVehicleOptions])

  const isVehicleOptionsLoading = canReplan
    ? vehicleOptionsState.loading ||
      vehicleOptionsState.recId !== selectedRecId
    : masterVehiclesLoading && displayedVehicleOptions.length === 0

  const vehicleOptionsError = canReplan ? vehicleOptionsState.error : null

  // Modal otomatis tertutup saat isResettingDemo aktif atau selectedRecId berubah
  const activeVehicleModal =
    !isResettingDemo &&
    vehicleModalState &&
    vehicleModalState.recId === selectedRecId
      ? vehicleModalState
      : null

  // Re-fetch ringan untuk menangkap pembaruan latar belakang `ai_explanation` (jejak `explain_plan`, Poin E)
  useEffect(() => {
    if (
      !selectedRecId ||
      pageLoading ||
      !['MENUNGGU_PERSETUJUAN', 'DIREVISI_AI'].includes(selectedRecStatus) ||
      selectedRecHasExplainTrace
    ) {
      return undefined
    }

    let cancelled = false
    let attempt = 0
    const maxAttempts = 4
    let timerId = null
    const initialExplanation = selectedRecExplanation

    const scheduleNext = () => {
      if (cancelled || attempt >= maxAttempts) {
        return
      }
      timerId = window.setTimeout(async () => {
        attempt += 1
        try {
          const freshRecs = await getAiRecommendations()
          if (cancelled || !Array.isArray(freshRecs)) {
            return
          }
          setRecommendations(freshRecs)
          const updated = freshRecs.find(
            (r) => r.recommendation_id === selectedRecId
          )
          const explanationUpdated =
            updated &&
            (hasExplainPlanTrace(updated) ||
              (updated.ai_explanation &&
                updated.ai_explanation !== initialExplanation))
          if (explanationUpdated) {
            syncRecommendationsSilently()
            return
          }
        } catch {
          // Abaikan error re-fetch latar belakang
        }
        scheduleNext()
      }, 4000)
    }

    scheduleNext()
    return () => {
      cancelled = true
      if (timerId !== null) {
        window.clearTimeout(timerId)
      }
    }
  }, [
    selectedRecId,
    selectedRecStatus,
    selectedRecHasExplainTrace,
    selectedRecExplanation,
    pageLoading,
    explanationPollSeed,
    syncRecommendationsSilently,
  ])

  const clearReplanParam = () => {
    if (searchParams.has('replan') || searchParams.has('plan')) {
      const next = new URLSearchParams(searchParams)
      next.delete('replan')
      next.delete('plan')
      setSearchParams(next, { replace: true })
    }
  }

  const handleSelectTab = (tabId) => {
    if (busyAction) {
      return
    }
    clearReplanParam()
    setUserSelectedTab(tabId)
    const list = groupedRecs[tabId] || []
    setUserSelectedRecId(list[0]?.recommendation_id || null)
  }

  const handleApprove = async () => {
    if (!selectedRec || !isEditableDraft) {
      return
    }
    setBusyAction('approve')
    try {
      const updated = await approveRecommendation(selectedRec.recommendation_id)
      // Perbarui status lokal seketika ke DISETUJUI sebelum refresh agar vehicle-options tidak terpanggil
      setRecommendations((prev) =>
        prev.map((rec) =>
          rec.recommendation_id === updated.recommendation_id ? updated : rec
        )
      )
      setVehicleModalState(null)
      clearReplanParam()
      setUserSelectedTab('MENUNGGU')
      setUserSelectedRecId(updated.recommendation_id)
      await triggerRefresh()
      pushActivity({
        role: 'hub',
        type: 'success',
        categoryLabel: 'Rencana Disetujui',
        title: `Rencana ${updated.recommendation_id} disetujui`,
        message: `${updated.vehicle?.vehicle_type || 'Armada'} · ${(updated.stops || []).length} pemberhentian siap ditindaklanjuti di Operasional.`,
        route: '/hub/operasional',
      })
      setApprovedPlanModal(updated)
    } catch (error) {
      handleApiError(error)
    } finally {
      setBusyAction(null)
    }
  }

  const handleDispatch = async () => {
    if (!selectedRec) {
      return
    }
    setBusyAction('dispatch')
    try {
      const updated = await dispatchRecommendation(
        selectedRec.recommendation_id
      )
      setRecommendations((prev) =>
        prev.map((rec) =>
          rec.recommendation_id === updated.recommendation_id ? updated : rec
        )
      )
      clearReplanParam()
      await triggerRefresh()
      setUserSelectedTab('BERJALAN')
      setUserSelectedRecId(updated.recommendation_id)
      const returnEtaClock = updated.estimated_return_time
        ? `${formatClockDot(updated.estimated_return_time)} WITA`
        : null
      const dispatchDetails = [
        { label: 'Kode rencana', value: updated.recommendation_id, mono: true },
        {
          label: 'Status perjalanan',
          value: 'Berjalan · Pesanan diperbarui',
          accent: true,
          divider: true,
        },
      ]
      if (returnEtaClock) {
        dispatchDetails.push({
          label: 'Perkiraan kembali',
          value: returnEtaClock,
          mono: true,
        })
      }
      showSuccessToast({
        title: 'Pesanan Telah Diberangkatkan',
        description:
          'Armada mulai berjalan, ETA seluruh pemberhentian dan status pesanan telah diperbarui.',
        details: dispatchDetails,
      })
      pushActivity({
        role: 'hub',
        type: 'plan',
        categoryLabel: 'Keberangkatan',
        title: `Armada ${updated.recommendation_id} diberangkatkan`,
        message: returnEtaClock
          ? `Perjalanan dimulai. Perkiraan kembali ke hub pukul ${returnEtaClock}.`
          : 'Armada mulai berjalan dan status pesanan telah diperbarui.',
        route: '/hub/operasional',
      })
    } catch (error) {
      handleApiError(error)
    } finally {
      setBusyAction(null)
    }
  }

  const handleReplan = async () => {
    if (!selectedRec || !canReplan) {
      return
    }
    const trimmed = instruction.trim()
    if (trimmed.length > 300) {
      showToast('Instruksi maksimal 300 karakter.', 'error')
      return
    }

    const currentVehicleId = selectedRec.vehicle?.vehicle_id || null
    const currentVehicleOpt = currentVehicleId
      ? displayedVehicleOptions.find(
          (opt) => opt.vehicle?.vehicle_id === currentVehicleId
        )
      : null
    const preservedVehicleId =
      currentVehicleId && currentVehicleOpt?.is_available !== false
        ? currentVehicleId
        : undefined

    const startedAt = Date.now()
    let generated = null
    let replanError = null
    setBusyAction('replan')
    try {
      generated = await generateRecommendation({
        trip_date: selectedRec.trip_date,
        vehicle_id: preservedVehicleId,
        instruction: trimmed || undefined,
        replace_recommendation_id: selectedRec.recommendation_id,
      })
      setInstruction('')
      clearReplanParam()
      setRecommendations((prev) => [
        generated,
        ...prev.map((rec) =>
          rec.recommendation_id === selectedRec.recommendation_id
            ? { ...rec, status: 'DITOLAK', cargo_held: false }
            : rec
        ),
      ])
      setUserSelectedTab(getTabForStatus(generated.status))
      setUserSelectedRecId(generated.recommendation_id)
      setVehicleOptionsReloadSeed((prev) => prev + 1)
      setExplanationPollSeed((prev) => prev + 1)
      await triggerRefresh()
    } catch (error) {
      replanError = error
    } finally {
      if (!replanError) {
        const remaining = Math.max(
          0,
          MIN_AI_OVERLAY_MS - (Date.now() - startedAt)
        )
        if (remaining > 0) {
          await new Promise((resolve) => setTimeout(resolve, remaining))
        }
      }
      setBusyAction(null)
    }

    if (replanError) {
      handleApiError(replanError)
      return
    }
    if (generated) {
      const replanDetails = [
        {
          label: 'Kode rencana baru',
          value: generated.recommendation_id,
          mono: true,
        },
      ]
      if (generated.vehicle?.vehicle_type) {
        replanDetails.push({
          label: 'Armada',
          value: generated.vehicle.vehicle_type,
          divider: true,
        })
      }
      if (
        generated.metrics?.total_cost !== null &&
        generated.metrics?.total_cost !== undefined
      ) {
        replanDetails.push({
          label: 'Total biaya',
          value: formatRupiah(generated.metrics.total_cost),
          mono: true,
        })
      }
      showSuccessToast({
        title: 'Rencana Berhasil Disusun Ulang',
        description:
          'Draf rencana pengiriman baru sudah siap ditinjau sebelum disetujui.',
        details: replanDetails,
      })
      pushActivity({
        role: 'hub',
        type: 'plan',
        categoryLabel: 'Susun Ulang',
        title: `Rencana ${generated.recommendation_id} disusun ulang`,
        message: `Draf baru siap ditinjau${generated.metrics?.total_cost != null ? ` (${formatRupiah(generated.metrics.total_cost)})` : ''}.`,
        route: `/hub/rencana?plan=${encodeURIComponent(generated.recommendation_id)}`,
      })
    }
  }

  const executeUseVehicle = async (option) => {
    if (!selectedRec || !canReplan || !option?.vehicle?.vehicle_id) {
      return
    }
    const targetVehicle = option.vehicle
    const startedAt = Date.now()
    let generated = null
    let changeError = null
    setVehicleModalState(null)
    setBusyAction('change-vehicle')

    try {
      generated = await generateRecommendation({
        vehicle_id: targetVehicle.vehicle_id,
        replace_recommendation_id: selectedRec.recommendation_id,
        trip_date: selectedRec.trip_date,
      })
      clearReplanParam()
      setRecommendations((prev) => [
        generated,
        ...prev.map((rec) =>
          rec.recommendation_id === selectedRec.recommendation_id
            ? { ...rec, status: 'DITOLAK', cargo_held: false }
            : rec
        ),
      ])
      setUserSelectedTab(getTabForStatus(generated.status))
      setUserSelectedRecId(generated.recommendation_id)
      setVehicleOptionsReloadSeed((prev) => prev + 1)
      setExplanationPollSeed((prev) => prev + 1)
      await triggerRefresh()
    } catch (error) {
      changeError = error
    } finally {
      if (!changeError) {
        const remaining = Math.max(
          0,
          MIN_AI_OVERLAY_MS - (Date.now() - startedAt)
        )
        if (remaining > 0) {
          await new Promise((resolve) => setTimeout(resolve, remaining))
        }
      }
      setBusyAction(null)
    }

    if (changeError) {
      handleApiError(changeError)
      return
    }
    if (generated) {
      const vehicleDetails = [
        { label: 'Kode rencana', value: generated.recommendation_id, mono: true },
        {
          label: 'Armada dipilih',
          value: generated.vehicle?.vehicle_type || targetVehicle.vehicle_type,
          subvalue: generated.vehicle?.plate_number || targetVehicle.plate_number,
          divider: true,
        },
      ]
      if (
        generated.metrics?.total_cost !== null &&
        generated.metrics?.total_cost !== undefined
      ) {
        vehicleDetails.push({
          label: 'Total biaya',
          value: formatRupiah(generated.metrics.total_cost),
          mono: true,
        })
      }
      showSuccessToast({
        title: 'Armada Rencana Diperbarui',
        description:
          'Rencana pengiriman telah diperbarui menggunakan armada pilihan Anda.',
        details: vehicleDetails,
      })
      pushActivity({
        role: 'hub',
        type: 'plan',
        categoryLabel: 'Ganti Armada',
        title: `Armada rencana ${generated.recommendation_id} diperbarui`,
        message: `Menggunakan ${generated.vehicle?.vehicle_type || targetVehicle.vehicle_type}${generated.metrics?.total_cost != null ? ` · total ${formatRupiah(generated.metrics.total_cost)}` : ''}.`,
        route: `/hub/rencana?plan=${encodeURIComponent(generated.recommendation_id)}`,
      })
    }
  }

  const handleOpenVehicleDetail = (option) => {
    if (!selectedRecId || !option) {
      return
    }
    setVehicleModalState({
      recId: selectedRecId,
      option,
      confirmUnassigned: false,
    })
  }

  const handleRequestUseVehicle = (option) => {
    if (!selectedRecId || !canReplan || !option) {
      return
    }
    const hasUnassigned =
      Array.isArray(option.unassigned_items) &&
      option.unassigned_items.length > 0
    if (hasUnassigned) {
      setVehicleModalState({
        recId: selectedRecId,
        option,
        confirmUnassigned: true,
      })
      return
    }
    executeUseVehicle(option)
  }

  const handleRejected = async (updatedRec) => {
    if (updatedRec?.recommendation_id) {
      setRecommendations((prev) => {
        const exists = prev.some(
          (rec) => rec.recommendation_id === updatedRec.recommendation_id
        )
        if (exists) {
          return prev.map((rec) =>
            rec.recommendation_id === updatedRec.recommendation_id
              ? updatedRec
              : rec
          )
        }
        return [updatedRec, ...prev]
      })
    }
    clearReplanParam()
    await triggerRefresh()
    if (updatedRec?.recommendation_id) {
      setUserSelectedTab(getTabForStatus(updatedRec.status))
      setUserSelectedRecId(updatedRec.recommendation_id)
      if (updatedRec.status === 'DIREVISI_AI') {
        setExplanationPollSeed((prev) => prev + 1)
      }
    }
  }

  const outboundStops = useMemo(
    () => (selectedRec?.stops || []).filter((stop) => stop.leg === 'OUTBOUND'),
    [selectedRec]
  )
  const returnStops = useMemo(
    () => (selectedRec?.stops || []).filter((stop) => stop.leg === 'RETURN'),
    [selectedRec]
  )

  const filterPills = [
    {
      id: 'MENUNGGU',
      label: `Menunggu (${groupedRecs.MENUNGGU.length})`,
    },
    {
      id: 'BERJALAN',
      label: `Berjalan (${groupedRecs.BERJALAN.length})`,
    },
    {
      id: 'SELESAI',
      label: `Selesai (${groupedRecs.SELESAI.length})`,
    },
    ...(groupedRecs.DITOLAK.length > 0
      ? [
          {
            id: 'DITOLAK',
            label: `Ditolak (${groupedRecs.DITOLAK.length})`,
          },
        ]
      : []),
  ]

  const statusMeta = selectedRec
    ? STATUS_BADGE_META[selectedRec.status] || {
        label: selectedRec.status,
        className: 'bg-[#F1F5F9] text-[#141A21] border border-[#E2E8F0]',
      }
    : null

  const savingsRaw = selectedRec?.metrics?.savings_vs_separate_trips_percent
  const savingsDisplay =
    savingsRaw !== null &&
    savingsRaw !== undefined &&
    Number.isFinite(Number(savingsRaw))
      ? `${savingsRaw}%`
      : '—'

  const renderStopCard = (stop, legType) => {
    const loads = Array.isArray(stop.loads) ? stop.loads : []
    const unloads = Array.isArray(stop.unloads) ? stop.unloads : []
    const isCompleted =
      stop.status === 'SELESAI' || selectedRec?.status === 'SELESAI'
    const isOutbound = legType === 'OUTBOUND'
    const isFinalReturnHub =
      stop.leg === 'RETURN' &&
      stop.stop_type === 'HUB' &&
      loads.length === 0 &&
      unloads.length === 0

    return (
      <div
        key={stop.stop_id ?? `${stop.leg}-${stop.stop_no}`}
        className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 md:p-4 flex items-start gap-3 md:gap-3.5"
      >
        {/* Lingkaran nomor urut: slate gelap #0F172A untuk Outbound, abu terang #E2E8F0 untuk Return */}
        <span
          aria-label={`Stop ${stop.stop_no}${isCompleted ? ' selesai' : ''}`}
          className={[
            'mt-0.5 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 tabular-nums',
            isOutbound
              ? 'bg-[#0F172A] text-white'
              : 'bg-[#E2E8F0] text-[#141A21]',
          ].join(' ')}
        >
          {stop.stop_no}
        </span>

        {/* Kolom Jam Tablet & Desktop (>= md) */}
        <div className="hidden md:block w-14 shrink-0 pt-0.5">
          <p className="font-mono text-xs font-semibold text-[#141A21] leading-tight">
            {formatClockDot(stop.eta)}
          </p>
          <p
            className={[
              'mt-0.5 font-mono text-[11px] leading-tight',
              isCompleted ? 'text-[#004E5E] font-medium' : 'text-[#64748B]',
            ].join(' ')}
          >
            {isCompleted ? 'Selesai' : 'ETA'}
          </p>
        </div>

        {/* Detail Tipe Titik, Lokasi & Muatan */}
        <div className="min-w-0 flex-1 space-y-1">
          {/* Baris Jam + Status + Chip Tipe Stop khusus Mobile (< md) sesuai Figma 2128:937 */}
          <div className="md:hidden flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-mono text-xs font-semibold text-[#141A21]">
              {formatClockDot(stop.eta)}
            </span>
            <span
              className={[
                'font-mono text-[11px]',
                isCompleted ? 'text-[#004E5E] font-medium' : 'text-[#64748B]',
              ].join(' ')}
            >
              {isCompleted ? 'Selesai' : 'ETA'}
            </span>
            <span className="inline-flex items-center rounded border border-[#D8DCE2] bg-white px-2 py-0.5 text-[11px] leading-[14px] font-semibold text-[#141A21]">
              {STOP_TYPE_LABELS[stop.stop_type] || stop.stop_type}
            </span>
          </div>

          <p className="hidden md:block text-[11px] font-medium text-[#44474B] leading-none">
            {STOP_TYPE_LABELS[stop.stop_type] || stop.stop_type}
          </p>
          <p className="text-sm font-semibold text-[#141A21] leading-snug">
            {stop.location_name}
          </p>

          {isFinalReturnHub ? (
            <p className="text-xs text-[#44474B] leading-relaxed">
              Kembali ke hub · rencana selesai saat truk tiba
            </p>
          ) : (
            <div className="space-y-0.5 text-xs text-[#44474B] leading-relaxed break-words">
              {loads.length > 0 ? (
                <p>
                  Muat:{' '}
                  {loads
                    .map((cargo) => formatLoadCargoItem(cargo, orderMap))
                    .join(' · ')}
                </p>
              ) : null}
              {unloads.length > 0 ? (
                <p>
                  Bongkar:{' '}
                  {unloads
                    .map((cargo) => formatUnloadCargoItem(cargo, orderMap))
                    .join(' · ')}
                </p>
              ) : null}
            </div>
          )}
        </div>
      </div>
    )
  }

  const isRunningOrCompleted =
    selectedRec?.status === 'BERJALAN' || selectedRec?.status === 'SELESAI'
  const isApprovedOnly = selectedRec?.status === 'DISETUJUI'
  const showFullDecisionPanel = Boolean(selectedRec && isEditableDraft)
  const isFinalRejectedWithoutHold =
    selectedRec?.status === 'DITOLAK' && !isCargoHeld

  // Komponen kartu terpisah agar urutan Mobile (Figma 2128:937) dan Grid 7/5 Desktop (>= lg) akurat tanpa duplikasi DOM
  const heldCargoPanel = isCargoHeld ? (
    <section
      aria-label="Muatan ditahan"
      className="rounded-[12px] border border-[#D9A633] bg-[#FFF5DB] p-4 md:p-6 space-y-3"
    >
      <h2 className="text-[16px] font-semibold leading-snug text-[#6B4005]">
        Muatan ditahan
      </h2>
      <p className="text-[13px] font-medium leading-relaxed text-[#6B4005]">
        Rencana ditolak dan tidak ada rencana pengganti yang memenuhi syarat.
        Muatan di bawah ini tidak direncanakan otomatis sampai Anda menekan
        Susun Ulang.
      </p>

      <div className="rounded-[8px] border border-[#D8DCE2] bg-white px-3 py-1 divide-y divide-[#D8DCE2]">
        {heldLoads.length > 0 ? (
          heldLoads.map((cargo, idx) => (
            <div
              key={`${cargo.batch_id || 'load'}-${cargo.order_id || 'no-order'}-${idx}`}
              className="py-2.5 md:py-2 flex items-center justify-between gap-3"
            >
              <div className="flex flex-col md:flex-row md:items-center gap-0.5 md:gap-3 min-w-0 flex-1">
                <span className="font-mono text-[12px] font-semibold leading-[16px] text-[#141A21] whitespace-nowrap shrink-0">
                  {cargo.batch_id}
                </span>
                <span className="text-[12.5px] md:text-[13px] leading-[18px] md:leading-[19px] text-[#44474B] break-words md:truncate">
                  {formatHeldCargoDescription(
                    cargo,
                    selectedRec.stops,
                    orderMap
                  )}
                </span>
              </div>
              <span className="font-mono text-[12px] font-semibold leading-[16px] text-[#141A21] whitespace-nowrap shrink-0 tabular-nums">
                {formatWeight(cargo.actual_qty_kg ?? cargo.qty_kg)}
              </span>
            </div>
          ))
        ) : (
          <p className="py-2 text-[13px] text-[#44474B]">
            Tidak ada rincian muatan yang tercatat pada rencana ini.
          </p>
        )}
      </div>

      <div className="space-y-1.5 pt-0.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="held-cargo-replan-instruction"
            className="block text-[12px] font-medium leading-[16px] md:leading-[14px] tracking-[0.2px] text-[#44474B]"
          >
            Instruksi untuk &quot;Susun Ulang&quot; (opsional, maks. 300
            karakter)
          </label>
          {instruction.length > 0 ? (
            <span className="font-mono text-[11px] text-[#44474B]">
              {instruction.length}/300
            </span>
          ) : null}
        </div>
        <input
          ref={instructionInputRef}
          id="held-cargo-replan-instruction"
          type="text"
          maxLength={300}
          disabled={Boolean(busyAction)}
          value={instruction}
          onChange={(event) =>
            setInstruction(String(event.target.value || '').slice(0, 300))
          }
          placeholder="Mis. berangkat lebih siang dan utamakan pesanan hotel"
          className="w-full rounded-[8px] border border-[#D8DCE2] bg-white px-3.5 md:px-4 py-2.5 text-[14px] leading-[21px] text-[#141A21] placeholder:text-[#6B7280] focus:outline-none focus:border-[#004E5E] disabled:opacity-60"
        />
      </div>

      <div className="pt-0.5">
        <button
          type="button"
          disabled={Boolean(busyAction)}
          onClick={handleReplan}
          className="w-full md:w-auto inline-flex items-center justify-center gap-2 rounded-[8px] bg-[#AE2D3F] hover:bg-[#932333] h-[42px] md:h-[40px] px-6 text-[13px] md:text-[12px] font-semibold text-white transition-colors disabled:opacity-55 disabled:cursor-not-allowed"
        >
          {busyAction === 'replan' ? (
            <>
              <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" />
              <span>Menyusun Ulang...</span>
            </>
          ) : (
            'Susun Ulang'
          )}
        </button>
      </div>
    </section>
  ) : null

  const summaryCard = selectedRec ? (
    <section
      aria-label="Ringkasan rencana pengiriman"
      className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-6 space-y-4 md:space-y-5"
    >
      <div className="space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <h2 className="font-display font-semibold text-[20px] md:text-[22px] leading-snug tracking-[-0.01em] text-[#141A21]">
            <span className="font-mono text-[17px] md:text-[19px]">
              {selectedRec.recommendation_id}
            </span>{' '}
            · {formatTripHeaderDate(selectedRec.trip_date)}
          </h2>
          <InfoTooltip
            title="Rencana AI & Rute Konsolidasi"
            content="Sistem menghitung rute konsolidasi dua arah (backhaul) dan urutan pemberhentian secara deterministik untuk menekan biaya per kg serta menjaga umur simpan. AI menjelaskan dan merevisi atas persetujuan Anda."
            className="mt-0.5"
          />
        </div>
        <p className="text-xs text-[#44474B] leading-relaxed">
          {selectedRec.created_by === 'PENGELOLA'
            ? 'Disusun ulang pengelola'
            : selectedRec.created_by === 'SISTEM'
              ? 'Dibuat otomatis oleh sistem'
              : 'Rencana pengiriman'}
          {selectedRec.trigger
            ? ` · pemicu: ${TRIGGER_LABELS[selectedRec.trigger] || selectedRec.trigger}`
            : ''}{' '}
          · berangkat{' '}
          <span className="font-mono">
            {formatClockDot(
              selectedRec.dispatched_at || selectedRec.departure_time
            )}
          </span>{' '}
          · perkiraan kembali{' '}
          <span className="font-mono">
            {formatClockDot(selectedRec.estimated_return_time)}
          </span>{' '}
          WITA
        </p>
        {statusMeta ? (
          <div className="pt-1 flex flex-wrap items-center gap-2">
            <span
              className={[
                'inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold',
                statusMeta.className,
              ].join(' ')}
            >
              {statusMeta.label}
            </span>
            {isCargoHeld ? (
              <span className="inline-flex items-center rounded-md bg-[#FEF3C7] text-[#92400E] border border-[#FCD34D] px-2.5 py-1 text-xs font-semibold">
                Muatan ditahan
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* KPI Mobile (< md): Grid 2x2 dengan Utilisasi pergi/pulang gabungan + bar penuh Hemat (Figma 2128:937) */}
      <div className="md:hidden space-y-2.5">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] px-3.5 py-3">
            <p className="text-[11.5px] text-[#44474B]">Total jarak</p>
            <p className="mt-0.5 font-display font-bold text-[20px] leading-tight text-[#141A21] tabular-nums">
              {selectedRec.metrics?.total_distance_km ?? 0} km
            </p>
          </div>

          <div className="rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] px-3.5 py-3">
            <p className="text-[11.5px] text-[#44474B]">Total biaya</p>
            <p className="mt-0.5 font-display font-bold text-[20px] leading-tight text-[#141A21] tabular-nums">
              {formatRupiah(selectedRec.metrics?.total_cost)}
            </p>
          </div>

          <div className="rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] px-3.5 py-3">
            <p className="text-[11.5px] text-[#44474B]">Biaya per kg</p>
            <p className="mt-0.5 font-display font-bold text-[20px] leading-tight text-[#141A21] tabular-nums">
              {formatRupiah(selectedRec.metrics?.cost_per_kg)}
            </p>
          </div>

          <div className="rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] px-3.5 py-3">
            <p className="text-[11.5px] text-[#44474B]">
              Utilisasi pergi / pulang
            </p>
            <p className="mt-0.5 font-display font-bold text-[20px] leading-tight text-[#141A21] tabular-nums">
              {selectedRec.metrics?.outbound_load_utilization_percent ?? 0}% /{' '}
              {selectedRec.metrics?.return_load_utilization_percent ?? 0}%
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-[#E0F4F8] border border-[#BAE6FD] px-3.5 py-2.5 flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-[#004E5E]">
            Hemat vs perjalanan terpisah
          </p>
          <p className="font-display font-bold text-[18px] leading-tight text-[#004E5E] tabular-nums shrink-0">
            {savingsDisplay}
          </p>
        </div>
      </div>

      {/* Grid 2x3 Tablet (md..lg) & 3x2 Desktop (>= lg): 6 Kotak KPI terpisah */}
      <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-3 gap-3">
        <div className="rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] px-4 py-3.5">
          <p className="text-xs text-[#44474B]">Total jarak</p>
          <p className="mt-1 font-display font-bold text-[22px] leading-tight text-[#141A21] tabular-nums">
            {selectedRec.metrics?.total_distance_km ?? 0} km
          </p>
        </div>

        <div className="rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] px-4 py-3.5">
          <p className="text-xs text-[#44474B]">Total biaya</p>
          <p className="mt-1 font-display font-bold text-[22px] leading-tight text-[#141A21] tabular-nums">
            {formatRupiah(selectedRec.metrics?.total_cost)}
          </p>
        </div>

        <div className="rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] px-4 py-3.5">
          <p className="text-xs text-[#44474B]">Biaya per kg</p>
          <p className="mt-1 font-display font-bold text-[22px] leading-tight text-[#141A21] tabular-nums">
            {formatRupiah(selectedRec.metrics?.cost_per_kg)}
          </p>
        </div>

        <div className="rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] px-4 py-3.5">
          <p className="text-xs text-[#44474B]">Utilisasi berangkat</p>
          <p className="mt-1 font-display font-bold text-[22px] leading-tight text-[#141A21] tabular-nums">
            {selectedRec.metrics?.outbound_load_utilization_percent ?? 0}%
          </p>
        </div>

        <div className="rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] px-4 py-3.5">
          <p className="text-xs text-[#44474B]">Utilisasi pulang</p>
          <p className="mt-1 font-display font-bold text-[22px] leading-tight text-[#141A21] tabular-nums">
            {selectedRec.metrics?.return_load_utilization_percent ?? 0}%
          </p>
        </div>

        {/* Kotak ke-6: Hemat vs perjalanan terpisah (Ice Cyan + Deep Teal) */}
        <div className="rounded-xl bg-[#E0F4F8] border border-[#BAE6FD] px-4 py-3.5">
          <p className="text-xs font-medium text-[#004E5E] leading-snug">
            Hemat vs perjalanan terpisah
          </p>
          <p className="mt-1 font-display font-bold text-[22px] leading-tight text-[#004E5E] tabular-nums">
            {savingsDisplay}
          </p>
        </div>
      </div>
    </section>
  ) : null

  const timelineCard = selectedRec ? (
    <section
      aria-label="Linimasa perjalanan dua arah"
      className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-6 space-y-4 md:space-y-5"
    >
      <h2 className="font-display font-semibold text-[18px] md:text-[20px] leading-snug text-[#141A21]">
        Linimasa perjalanan dua arah
      </h2>

      {/* Sub-bagian Berangkat (Outbound) */}
      <div className="space-y-2.5 md:space-y-3">
        <h3 className="text-xs font-semibold text-[#141A21]">
          Berangkat (Outbound)
        </h3>
        <div className="space-y-2.5 md:space-y-3">
          {outboundStops.map((stop) => renderStopCard(stop, 'OUTBOUND'))}
        </div>
      </div>

      {/* Sub-bagian Pulang (Return) */}
      <div className="space-y-2.5 md:space-y-3 pt-1">
        <h3 className="text-xs font-semibold text-[#141A21]">
          Pulang (Return)
        </h3>
        <div className="space-y-2.5 md:space-y-3">
          {returnStops.map((stop) => renderStopCard(stop, 'RETURN'))}
        </div>
      </div>
    </section>
  ) : null

  const vehicleCard = selectedRec ? (
    <VehicleOptionsCard
      options={displayedVehicleOptions}
      peakLoadKg={selectedRec.metrics?.peak_load_kg}
      isReadOnly={!canReplan}
      loading={isVehicleOptionsLoading}
      errorMessage={vehicleOptionsError}
      busy={Boolean(busyAction)}
      onOpenDetail={handleOpenVehicleDetail}
      onUseVehicle={handleRequestUseVehicle}
    />
  ) : null

  const aiReasonCard = selectedRec ? (
    <section
      aria-label="Alasan AI"
      className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-5 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display font-semibold text-[18px] leading-snug text-[#141A21]">
          Alasan AI
        </h2>
        <div className="flex items-center gap-1.5 shrink-0">
          {selectedRec.is_fallback_mode ? (
            <span className="text-[12px] leading-[14px] font-semibold bg-[#FFEDC2] text-[#001F27] px-2 py-0.5 rounded">
              Mode cadangan
            </span>
          ) : (
            <span className="text-xs font-semibold bg-[#E2E8F0] text-[#141A21] px-2.5 py-1 rounded-md">
              Ringkasan AI
            </span>
          )}
        </div>
      </div>
      <p className="text-xs leading-relaxed text-[#44474B]">
        {selectedRec.ai_explanation ||
          'Rute, biaya, dan kapasitas dihitung secara deterministik oleh sistem.'}
      </p>
    </section>
  ) : null

  const traceCard = selectedRec ? (
    <section
      aria-label={
        selectedRec.is_fallback_mode === false
          ? 'Jejak kerja agen AI'
          : 'Jejak perhitungan sistem'
      }
      className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-5 space-y-3.5"
    >
      <h2 className="font-display font-semibold text-[18px] leading-snug text-[#141A21]">
        {selectedRec.is_fallback_mode === false
          ? 'Jejak kerja agen AI'
          : 'Jejak perhitungan sistem'}
      </h2>

      {Array.isArray(selectedRec.tool_calls) &&
      selectedRec.tool_calls.length > 0 ? (
        <div className="space-y-2.5">
          <ol className="space-y-2.5">
            {selectedRec.tool_calls.map((tc, idx) => {
              const tcMeta = getToolCallStatusMeta(tc?.status)
              const hasDuration =
                tc?.duration_ms !== null &&
                tc?.duration_ms !== undefined &&
                Number.isFinite(Number(tc.duration_ms))
              return (
                <li
                  key={`${tc?.step ?? idx}-${tc?.tool_name ?? 'tool'}-${idx}`}
                  className="rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-[#141A21] break-all">
                      {tc?.step ?? idx + 1}. {tc?.tool_name || 'tool'}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#44474B] break-words">
                      {tc?.summary || '—'}
                    </p>
                  </div>
                  <span
                    className={[
                      'font-mono text-xs font-semibold px-2.5 py-1 rounded-md shrink-0 whitespace-nowrap',
                      tcMeta.className,
                    ].join(' ')}
                  >
                    {hasDuration
                      ? `${tcMeta.label} · ${tc.duration_ms} ms`
                      : tcMeta.label}
                  </span>
                </li>
              )
            })}
          </ol>
          {selectedRec.tool_calls.some(
            (tc) => String(tc?.status || '').toUpperCase() === 'ERROR'
          ) ? (
            <p className="rounded-xl bg-[#FDF2F4] border border-[#AE2D3F]/20 px-3 py-2 text-[11px] leading-relaxed text-[#44474B]">
              Sebagian langkah percobaan agen mengembalikan status ERROR dan
              dikoreksi otomatis; rencana akhir tetap valid berdasarkan
              verifikasi perencana deterministik.
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-[#44474B]">
          Belum ada catatan pemanggilan tool.
        </p>
      )}
    </section>
  ) : null

  const warningsCard = selectedRec ? (
    <section
      aria-label="Peringatan rencana"
      className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-5 space-y-2.5"
    >
      <h2 className="font-display font-semibold text-[18px] leading-snug text-[#141A21]">
        Peringatan rencana
      </h2>
      <div className="text-xs leading-relaxed text-[#44474B] space-y-2">
        {Array.isArray(selectedRec.warnings) &&
        selectedRec.warnings.length > 0 ? (
          <ul className="space-y-1.5 text-[#141A21]">
            {selectedRec.warnings.map((warning, idx) => (
              <li key={idx}>{warning}</li>
            ))}
          </ul>
        ) : !(
            Array.isArray(selectedRec.unassigned_items) &&
            selectedRec.unassigned_items.length > 0
          ) ? (
          <p>
            Tidak ada peringatan. Semua muatan masuk rencana. Muatan yang tidak
            terangkut akan tampil di sini beserta alasannya.
          </p>
        ) : null}

        {Array.isArray(selectedRec.unassigned_items) &&
        selectedRec.unassigned_items.length > 0 ? (
          <div
            className={[
              'space-y-2',
              Array.isArray(selectedRec.warnings) &&
              selectedRec.warnings.length > 0
                ? 'pt-2 border-t border-[#E2E8F0]'
                : '',
            ].join(' ')}
          >
            <p className="text-[13px] font-semibold text-[#141A21]">
              Tidak terangkut ({selectedRec.unassigned_items.length})
            </p>
            <div className="space-y-2">
              {selectedRec.unassigned_items.map((item, idx) => {
                const itemType = String(item.type || '').toUpperCase()
                const matchedBatch = batchMap.get(item.id)
                const matchedOrder = orderMap.get(item.id)

                let suffix = ''
                if (itemType === 'BATCH' || matchedBatch) {
                  const kgVal =
                    matchedBatch?.weight_kg ?? matchedBatch?.available_kg
                  if (kgVal !== null && kgVal !== undefined) {
                    suffix = formatWeight(kgVal)
                  }
                } else if (itemType === 'ORDER' || matchedOrder) {
                  if (matchedOrder?.order_type === 'PRE_ORDER') {
                    suffix = 'Pre-order'
                  } else if (matchedOrder?.order_type === 'REGULER') {
                    suffix = 'Reguler'
                  } else if (matchedOrder?.order_type) {
                    suffix = matchedOrder.order_type
                  }
                }

                return (
                  <div
                    key={`${item.type}-${item.id}-${idx}`}
                    className="rounded-lg bg-[#FFF5DB] px-3 py-2.5 space-y-1"
                  >
                    <p className="text-[12px] font-semibold text-[#141A21] break-words">
                      <span className="font-mono">{item.id}</span>
                      {suffix ? ` · ${suffix}` : ''}
                    </p>
                    <p className="text-[13px] leading-snug text-[#8C5705]">
                      {item.reason}
                    </p>
                  </div>
                )
              })}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  ) : null

  const historyCard = selectedRec ? (
    <section
      aria-label="Riwayat penyesuaian"
      className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-5 space-y-2.5"
    >
      <h2 className="font-display font-semibold text-[18px] leading-snug text-[#141A21]">
        Riwayat penyesuaian
      </h2>

      {displayedDiscussionHistory.length > 0 ? (
        <div className="space-y-2">
          {displayedDiscussionHistory.map((entry, idx) => {
            const isHub = entry.role === 'HUB'
            return (
              <div
                key={`${entry.role}-${entry.timestamp || idx}-${idx}`}
                className="text-xs leading-relaxed text-[#44474B]"
              >
                <p>
                  <span className="font-semibold text-[#141A21]">
                    {isHub ? 'Anda:' : 'AI:'}
                  </span>{' '}
                  {isHub ? `"${entry.message}"` : entry.message}
                </p>
                {entry.timestamp ? (
                  <p className="mt-0.5 font-mono text-[10px] text-[#64748B]">
                    {formatWitaDateTime(entry.timestamp)}
                  </p>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : (
        <p className="text-xs leading-relaxed text-[#44474B]">
          Belum ada penyesuaian. Setelah Anda menolak atau menyusun ulang,
          alasan Anda dan pembaruan rute tampil di sini.
        </p>
      )}
    </section>
  ) : null

  const approvedDecisionCard = isApprovedOnly ? (
    <section
      aria-label="Keputusan Anda"
      className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 md:gap-4"
    >
      <div className="space-y-1">
        <h2 className="font-display font-semibold text-[18px] leading-snug text-[#141A21]">
          Keputusan Anda
        </h2>
        <p className="text-xs leading-relaxed text-[#44474B] break-words">
          {hubDispatchCheck.notReadyOrderIds.length > 0
            ? `Belum berstatus Siap Dikirim (muatan hub): ${hubDispatchCheck.notReadyOrderIds.join(', ')}. Tandai siap di menu Operasional.`
            : 'Rencana disetujui. Berangkat bisa ditekan setelah semua pesanan muatan hub Siap Dikirim.'}
        </p>
      </div>
      <Button
        variant="primary"
        size="sm"
        loading={busyAction === 'dispatch'}
        disabled={!hubDispatchCheck.canDispatch || Boolean(busyAction)}
        onClick={handleDispatch}
        className="w-full md:w-auto md:self-end lg:self-auto rounded-xl px-5 py-2.5 text-xs font-semibold shrink-0"
      >
        Berangkat
      </Button>
    </section>
  ) : null

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Header Halaman + Pill AI & Filter Status (Mobile: Filter di atas; Tablet: Filter kiri & AI kanan; Desktop: AI kiri & Filter kanan) */}
      <FadeUp>
      <header className="space-y-3">
        <h1 className="font-display font-bold text-[26px] md:text-[30px] lg:text-[34px] leading-[1.15] md:leading-[1.1] tracking-[-0.01em] text-[#141A21]">
          Rencana Pengiriman
        </h1>

        <div className="flex flex-col-reverse md:flex-row-reverse lg:flex-row md:items-center justify-between gap-3">
          <div>
            <AiBadge
              text="AI merekomendasikan, Anda memutuskan"
              className="w-full justify-center md:w-auto"
            />
          </div>

          <div
            className={[
              'items-center gap-2',
              filterPills.length <= 3
                ? 'grid grid-cols-3 md:flex md:flex-wrap'
                : 'flex flex-nowrap overflow-x-auto no-scrollbar md:flex-wrap',
            ].join(' ')}
            role="tablist"
            aria-label="Filter status rencana pengiriman"
          >
            {filterPills.map((pill) => {
              const isActive = activeTab === pill.id
              return (
                <button
                  key={pill.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleSelectTab(pill.id)}
                  className={[
                    'rounded-lg border px-2.5 md:px-4 py-2 md:py-1.5 text-xs font-medium transition-colors whitespace-nowrap text-center shrink-0',
                    isActive
                      ? 'bg-[#004E5E] text-white border-[#004E5E]'
                      : 'bg-white text-[#44474B] border-[#E2E8F0] hover:bg-[#F1F5F9]',
                  ].join(' ')}
                >
                  {pill.label}
                </button>
              )
            })}
          </div>
        </div>
      </header>
      </FadeUp>

      {/* Pemilih ringkas jika terdapat > 1 rencana pada tab aktif */}
      {activeTabList.length > 1 ? (
        <div
          className="flex flex-wrap items-center gap-2"
          aria-label="Pilih rencana pengiriman"
        >
          <span className="text-xs font-medium text-[#44474B]">
            Pilih rencana:
          </span>
          {activeTabList.map((rec) => {
            const isSelected =
              selectedRec?.recommendation_id === rec.recommendation_id
            const meta = STATUS_BADGE_META[rec.status]
            return (
              <button
                key={rec.recommendation_id}
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  clearReplanParam()
                  setUserSelectedRecId(rec.recommendation_id)
                }}
                className={[
                  'rounded-lg border px-3 py-1.5 text-xs transition-colors disabled:opacity-50',
                  isSelected
                    ? 'border-[#004E5E] bg-[#E0F4F8] text-[#004E5E] font-semibold'
                    : 'border-[#E2E8F0] bg-white text-[#44474B] hover:bg-[#F1F5F9]',
                ].join(' ')}
              >
                <span className="font-mono">{rec.recommendation_id}</span> ·{' '}
                {formatWitaDate(rec.trip_date)} (
                {rec.status === 'DITOLAK' && rec.cargo_held
                  ? 'Muatan ditahan'
                  : meta?.label || rec.status}
                )
              </button>
            )
          })}
        </div>
      ) : null}

      {/* Konten Utama */}
      {isLoading ? (
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 text-sm text-[#44474B]">
          Memuat rencana pengiriman...
        </div>
      ) : !selectedRec ? (
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 space-y-2">
          <h2 className="font-display font-semibold text-lg text-[#141A21]">
            Belum ada rencana pada tab ini
          </h2>
          <p className="text-sm text-[#44474B] leading-relaxed">
            {activeTab === 'MENUNGGU'
              ? 'Semua rencana pengiriman sudah diproses atau belum ada draf baru dari sistem.'
              : activeTab === 'BERJALAN'
                ? 'Belum ada perjalanan truk yang sedang berlangsung. Setujui rencana dan tandai pesanan muatan hub Siap Dikirim untuk memberangkatkan armada.'
                : activeTab === 'SELESAI'
                  ? 'Belum ada perjalanan yang selesai. Majukan waktu simulasi di Kontrol Demo setelah truk berangkat.'
                  : 'Tidak ada rencana yang ditolak.'}
          </p>
        </div>
      ) : (
        <>
          {isTabletOrDesktopGrid ? (
            /* Grid Utama 2 Kolom Desktop (>= lg: 7 kiri, 5 kanan) & Urutan Vertikal Tablet (md..lg: Figma 2187:1280) */
            <FadeUp delay={60}>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
                <div className="lg:col-span-7 space-y-5 lg:space-y-6">
                  {heldCargoPanel}
                  {summaryCard}
                  {timelineCard}
                </div>

                <div className="lg:col-span-5 space-y-5">
                  {vehicleCard}
                  {aiReasonCard}
                  {traceCard}
                  {warningsCard}
                  {historyCard}
                  {approvedDecisionCard}
                </div>
              </div>
            </FadeUp>
          ) : (
            /* Urutan 9 Seksi Vertikal Mobile (< md) sesuai Figma High-Fi 2128:937 & 2404:2221 */
            <FadeUp delay={60}>
              <div className="space-y-4 md:space-y-5">
                {heldCargoPanel}
                {summaryCard}
                {vehicleCard}
                {aiReasonCard}
                {warningsCard}
                {historyCard}
                {timelineCard}
                {traceCard}
                {approvedDecisionCard}
              </div>
            </FadeUp>
          )}

          {/* Panel Bawah Penuh: Keputusan Anda (State Menunggu persetujuan / Direvisi AI / Muatan ditahan) */}
          {showFullDecisionPanel ? (
            <FadeUp delay={100}>
            <section
              aria-label="Keputusan Anda"
              className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display font-semibold text-[18px] leading-snug text-[#141A21]">
                  Keputusan Anda
                </h2>
                {isCargoHeld ? (
                  <span className="inline-flex items-center rounded-md bg-[#FEF3C7] text-[#92400E] border border-[#FCD34D] px-2.5 py-1 text-xs font-semibold">
                    Muatan ditahan
                  </span>
                ) : null}
              </div>

              {isCargoHeld ? (
                <div className="rounded-xl border border-[#FCD34D] bg-[#FEF3C7] px-4 py-3 text-xs leading-relaxed text-[#92400E]">
                  <span className="font-semibold">Muatan ditahan:</span> Rencana
                  ini berstatus ditolak tanpa alternatif otomatis sehingga
                  muatannya ditahan dari perencanaan otomatis. Tekan{' '}
                  <span className="font-semibold">Susun Ulang</span> (opsional
                  tambahkan instruksi) untuk membuat draf rencana baru dari
                  muatan ini.
                </div>
              ) : null}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="replan-instruction-input"
                    className="block text-xs font-medium text-[#44474B]"
                  >
                    Instruksi untuk &quot;Susun Ulang&quot; (opsional)
                  </label>
                  {instruction.length > 0 ? (
                    <span className="font-mono text-[11px] text-[#44474B]">
                      {instruction.length}/300
                    </span>
                  ) : null}
                </div>
                <input
                  ref={instructionInputRef}
                  id="replan-instruction-input"
                  type="text"
                  maxLength={300}
                  disabled={!canReplan || Boolean(busyAction)}
                  value={instruction}
                  onChange={(event) =>
                    setInstruction(String(event.target.value || '').slice(0, 300))
                  }
                  placeholder="Mis. utamakan pesanan hotel dan hindari tiba setelah pukul 12.00"
                  className="w-full h-11 rounded-xl border border-[#E2E8F0] bg-white px-3.5 text-sm text-[#141A21] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#004E5E] disabled:bg-[#F1F5F9] disabled:opacity-60"
                />
              </div>

              {/* Tombol Keputusan Mobile (< md): Grid 2x2 sejajar (Figma 2128:937) */}
              <div className="md:hidden grid grid-cols-2 gap-2.5 pt-1">
                <Button
                  variant="danger-outline"
                  size="sm"
                  fullWidth
                  disabled={!isEditableDraft || Boolean(busyAction)}
                  onClick={() => setIsRejectModalOpen(true)}
                  className="rounded-xl px-3 py-2.5 text-xs font-semibold border-[#AE2D3F]/35 text-center"
                >
                  Tolak (pilih alasan)
                </Button>
                <Button
                  variant={isCargoHeld ? 'primary' : 'secondary'}
                  size="sm"
                  fullWidth
                  loading={busyAction === 'replan'}
                  loadingText="Menyusun Ulang..."
                  disabled={!canReplan || Boolean(busyAction)}
                  onClick={handleReplan}
                  className={[
                    'rounded-xl px-3 py-2.5 text-xs font-semibold text-center',
                    isCargoHeld ? '' : 'border-[#E2E8F0]',
                  ].join(' ')}
                >
                  Susun Ulang
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth
                  loading={busyAction === 'dispatch'}
                  disabled={!hubDispatchCheck.canDispatch || Boolean(busyAction)}
                  onClick={handleDispatch}
                  className="rounded-xl px-3 py-2.5 text-xs font-semibold border-[#E2E8F0] bg-[#E6E9EE] text-[#44474B] text-center"
                >
                  Berangkat
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  fullWidth
                  loading={busyAction === 'approve'}
                  loadingText="Menyetujui..."
                  disabled={!canApprovePlan || Boolean(busyAction)}
                  onClick={handleApprove}
                  className="rounded-xl px-3 py-2.5 text-xs font-semibold text-center"
                >
                  Setujui Rencana
                </Button>
              </div>

              {/* Tombol Keputusan Tablet (md sampai < lg): 1 baris 4 tombol + catatan di bawah (Figma 2187:1280) */}
              <div className="hidden md:block lg:hidden space-y-3 pt-1">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Button
                      variant="danger-outline"
                      size="sm"
                      disabled={!isEditableDraft || Boolean(busyAction)}
                      onClick={() => setIsRejectModalOpen(true)}
                      className="rounded-xl px-4 py-2.5 text-xs font-semibold border-[#AE2D3F]/35 whitespace-nowrap"
                    >
                      Tolak (pilih alasan)
                    </Button>
                    <Button
                      variant={isCargoHeld ? 'primary' : 'secondary'}
                      size="sm"
                      loading={busyAction === 'replan'}
                      loadingText="Menyusun Ulang..."
                      disabled={!canReplan || Boolean(busyAction)}
                      onClick={handleReplan}
                      className={[
                        'rounded-xl px-4 py-2.5 text-xs font-semibold whitespace-nowrap',
                        isCargoHeld ? '' : 'border-[#E2E8F0]',
                      ].join(' ')}
                    >
                      Susun Ulang
                    </Button>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={busyAction === 'dispatch'}
                      disabled={
                        !hubDispatchCheck.canDispatch || Boolean(busyAction)
                      }
                      onClick={handleDispatch}
                      className="rounded-xl px-4 py-2.5 text-xs font-semibold border-[#E2E8F0] whitespace-nowrap"
                    >
                      Berangkat
                    </Button>

                    <Button
                      variant="primary"
                      size="sm"
                      loading={busyAction === 'approve'}
                      loadingText="Menyetujui..."
                      disabled={!canApprovePlan || Boolean(busyAction)}
                      onClick={handleApprove}
                      className="rounded-xl px-5 py-2.5 text-xs font-semibold whitespace-nowrap"
                    >
                      Setujui Rencana
                    </Button>
                  </div>
                </div>

                <p className="text-xs text-[#44474B] leading-relaxed">
                  {isCargoHeld
                    ? 'Susun ulang rencana terlebih dahulu sebelum dapat disetujui dan diberangkatkan.'
                    : 'Berangkat aktif setelah disetujui dan semua pesanan muatan hub berstatus Siap Dikirim.'}
                </p>
              </div>

              {/* Tombol Keputusan Desktop (>= lg) */}
              <div className="hidden lg:flex lg:flex-row lg:items-center justify-between gap-3 pt-1">
                {/* Tombol Kiri */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    variant="danger-outline"
                    size="sm"
                    disabled={!isEditableDraft || Boolean(busyAction)}
                    onClick={() => setIsRejectModalOpen(true)}
                    className="rounded-xl px-4 py-2.5 text-xs font-semibold border-[#AE2D3F]/35"
                  >
                    Tolak (pilih alasan)
                  </Button>
                  <Button
                    variant={isCargoHeld ? 'primary' : 'secondary'}
                    size="sm"
                    loading={busyAction === 'replan'}
                    loadingText="Menyusun Ulang..."
                    disabled={!canReplan || Boolean(busyAction)}
                    onClick={handleReplan}
                    className={[
                      'rounded-xl px-4 py-2.5 text-xs font-semibold',
                      isCargoHeld ? '' : 'border-[#E2E8F0]',
                    ].join(' ')}
                  >
                    Susun Ulang
                  </Button>
                </div>

                {/* Catatan + Tombol Kanan */}
                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <p className="text-xs text-[#44474B] leading-relaxed max-w-md lg:text-right">
                    {isCargoHeld
                      ? 'Susun ulang rencana terlebih dahulu sebelum dapat disetujui dan diberangkatkan.'
                      : 'Berangkat aktif setelah disetujui dan semua pesanan muatan hub berstatus Siap Dikirim.'}
                  </p>

                  <Button
                    variant="secondary"
                    size="sm"
                    loading={busyAction === 'dispatch'}
                    disabled={
                      !hubDispatchCheck.canDispatch || Boolean(busyAction)
                    }
                    onClick={handleDispatch}
                    className="rounded-xl px-4 py-2.5 text-xs font-semibold border-[#E2E8F0]"
                  >
                    Berangkat
                  </Button>

                  <Button
                    variant="primary"
                    size="sm"
                    loading={busyAction === 'approve'}
                    loadingText="Menyetujui..."
                    disabled={!canApprovePlan || Boolean(busyAction)}
                    onClick={handleApprove}
                    className="rounded-xl px-5 py-2.5 text-xs font-semibold"
                  >
                    Setujui Rencana
                  </Button>
                </div>
              </div>
            </section>
            </FadeUp>
          ) : null}

          {/* Panel Bawah Penuh: Rencana Ditolak tanpa cargo_held (sudah digantikan) */}
          {isFinalRejectedWithoutHold ? (
            <FadeUp delay={100}>
            <section
              aria-label="Status rencana ditolak"
              className="rounded-2xl border border-[#E2E8F0] bg-white p-6 space-y-1.5"
            >
              <h2 className="font-display font-semibold text-[18px] leading-snug text-[#141A21]">
                Rencana telah ditolak
              </h2>
              <p className="text-xs leading-relaxed text-[#44474B]">
                Rencana ini sudah ditolak atau digantikan oleh rencana baru dan
                tidak lagi menahan muatan.
              </p>
            </section>
            </FadeUp>
          ) : null}

          {/* Panel Bawah Penuh: Status perjalanan (State Berjalan / Selesai) */}
          {isRunningOrCompleted ? (
            <FadeUp delay={100}>
            <section
              aria-label="Status perjalanan"
              className="rounded-2xl border border-[#E2E8F0] bg-white p-6 space-y-1.5"
            >
              <h2 className="font-display font-semibold text-[18px] leading-snug text-[#141A21]">
                Status perjalanan
              </h2>
              <p className="text-xs leading-relaxed text-[#44474B]">
                {selectedRec.status === 'BERJALAN'
                  ? 'Truk dalam perjalanan. Status pemberhentian diperbarui saat jam simulasi maju.'
                  : 'Rencana selesai. Truk sudah kembali ke hub. Pesanan selesai setelah pembeli mengonfirmasi.'}
              </p>
            </section>
            </FadeUp>
          ) : null}
        </>
      )}

      {/* Overlay Loading Persetujuan Rencana di Tengah Layar */}
      {busyAction === 'approve' ? (
        <div
          className="tb-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-[var(--text-primary)]/55 backdrop-blur-[2px] p-4 select-none cursor-wait"
          role="alertdialog"
          aria-modal="true"
          aria-busy="true"
          aria-live="polite"
          aria-labelledby="approve-loading-title"
        >
          <div className="tb-modal-card w-full max-w-[380px] rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] p-6 sm:p-7 shadow-2xl text-center space-y-3">
            <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--info-bg)] text-[var(--teal)]">
              <Loader2
                aria-hidden="true"
                className="w-6 h-6 animate-spin"
              />
            </div>
            <h2
              id="approve-loading-title"
              className="font-display font-semibold text-[20px] leading-snug text-[var(--text-primary)]"
            >
              Menyetujui rencana pengiriman...
            </h2>
            <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
              Menyimpan persetujuan dan menyiapkan daftar operasional armada.
            </p>
          </div>
        </div>
      ) : null}

      {/* Kartu Konfirmasi Tengah Layar Setelah Persetujuan Berhasil */}
      {!isResettingDemo && approvedPlanModal ? (
        <PlanApprovedModal
          plan={approvedPlanModal}
          onClose={() => setApprovedPlanModal(null)}
        />
      ) : null}

      {/* Overlay Kartu Loading Susun Ulang / Ganti Armada (frame 2417:171) */}
      {busyAction === 'replan' || busyAction === 'change-vehicle' ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0F1729]/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-live="polite"
          aria-labelledby="replan-loading-title"
        >
          <div className="w-full max-w-[420px] rounded-[12px] bg-white p-6 shadow-2xl space-y-2.5">
            <div className="flex items-center gap-3">
              <Loader2
                aria-hidden="true"
                className="w-6 h-6 shrink-0 animate-spin text-[#004E5E]"
              />
              <h2
                id="replan-loading-title"
                className="text-[18px] font-semibold leading-snug text-[#0F1729]"
              >
                {busyAction === 'change-vehicle'
                  ? 'Menyusun rencana dengan armada pilihan Anda...'
                  : 'AI sedang menyusun ulang rencana...'}
              </h2>
            </div>
            <p className="text-[13px] font-medium leading-relaxed text-[#4D5461]">
              Memeriksa muatan, armada, dan rute. Bisa memakan waktu sampai
              sekitar 45 detik. Jangan tutup halaman ini.
            </p>
          </div>
        </div>
      ) : null}

      {/* Modal Detail Armada (z-50 di bawah ResetDemoOverlay z-[55]) */}
      {activeVehicleModal ? (
        <VehicleDetailModal
          key={`${activeVehicleModal.recId}-${activeVehicleModal.option?.vehicle?.vehicle_id}-${activeVehicleModal.confirmUnassigned ? 'confirm' : 'view'}`}
          option={activeVehicleModal.option}
          totalDemandKg={totalDemandKg}
          isReadOnly={!canReplan}
          busy={Boolean(busyAction)}
          initialConfirmUnassigned={activeVehicleModal.confirmUnassigned}
          onClose={() => setVehicleModalState(null)}
          onConfirmUse={executeUseVehicle}
        />
      ) : null}

      {/* Modal Tolak Rencana */}
      {isRejectModalOpen && selectedRec ? (
        <RejectRecommendationModal
          recommendation={selectedRec}
          onClose={() => setIsRejectModalOpen(false)}
          onRejected={handleRejected}
          showToast={showToast}
          handleApiError={handleApiError}
        />
      ) : null}
    </div>
  )
}
