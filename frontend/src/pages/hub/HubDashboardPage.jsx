import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, CloudSun, Loader2, Package, Plus } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { useInbox } from '../../context/InboxContext'
import { useSuccessToast } from '../../context/SuccessToastContext'
import {
  generateRecommendation,
  getOperations,
  getOrders,
  submitRoutingDecisions,
  updateOrderStatus,
} from '../../services/api'
import {
  MATURITY_LABELS,
  formatHours,
  formatRupiah,
  formatTemp,
  formatWeight,
} from '../../utils/formatters'
import AiBadge from '../../components/ui/AiBadge'
import Button from '../../components/ui/Button'
import FadeUp from '../../components/ui/FadeUp'
import InfoTooltip from '../../components/ui/InfoTooltip'
import CapacityWarningBanner from '../../components/hub/CapacityWarningBanner'

const ROUTE_LABELS = {
  COLD_STORAGE: 'Cold Storage',
  LANGSUNG_JUAL: 'Jual Langsung',
  EKSPOR: 'Ekspor',
}

const TRIGGER_LABELS = {
  ALOKASI_BATCH: 'alokasi batch',
  PESANAN: 'pesanan',
  WAKTU: 'waktu',
  MANUAL: 'manual',
}

function formatPlanOriginMeta(plan) {
  const parts = []
  if (plan?.created_by === 'SISTEM') {
    parts.push('Sistem')
  } else if (plan?.created_by === 'PENGELOLA') {
    parts.push('Pengelola')
  }
  if (plan?.trigger) {
    parts.push(`pemicu ${TRIGGER_LABELS[plan.trigger] || plan.trigger}`)
  }
  return parts.join(' · ')
}

function hasExplainPlanTrace(plan) {
  return (
    Array.isArray(plan?.tool_calls) &&
    plan.tool_calls.some(
      (tc) => String(tc?.tool_name || '').toLowerCase() === 'explain_plan'
    )
  )
}

const FILTER_TABS = [
  { id: 'ALL', label: 'Semua' },
  { id: 'STOK', label: 'Stok & Simpan' },
  { id: 'PENGIRIMAN', label: 'Pengiriman' },
  { id: 'PESANAN', label: 'Pesanan' },
]

function formatTempWithSpace(celsius) {
  const formatted = formatTemp(celsius)
  if (formatted === '-') {
    return '-'
  }
  return formatted.replace('°C', ' °C')
}

function formatShortWitaDate(dateOrIso) {
  if (!dateOrIso) {
    return '-'
  }
  const raw = String(dateOrIso).trim()
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00+08:00`)
    : new Date(raw)
  if (Number.isNaN(parsed.getTime())) {
    return '-'
  }
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Makassar',
  }).format(parsed)
}

function getColdStorageStatus(csSim) {
  const temp = Number(csSim?.current_temp_c)
  const minSafe = csSim?.safe_min_temp_c ?? 0
  const maxSafe = csSim?.safe_max_temp_c ?? 4

  if (!Number.isFinite(temp)) {
    return {
      isSafe: true,
      kpiBadge: 'Aman',
      roomLabel: 'Optimal',
      minSafe,
      maxSafe,
    }
  }
  if (temp > 10) {
    return {
      isSafe: false,
      kpiBadge: 'Kritis',
      roomLabel: 'Kritis',
      minSafe,
      maxSafe,
    }
  }
  if (temp > maxSafe || temp < minSafe) {
    return {
      isSafe: false,
      kpiBadge: 'Waspada',
      roomLabel: 'Waspada',
      minSafe,
      maxSafe,
    }
  }
  return {
    isSafe: true,
    kpiBadge: 'Aman',
    roomLabel: 'Optimal',
    minSafe,
    maxSafe,
  }
}

function extractPlanRouteLabel(plan) {
  const stops = Array.isArray(plan?.stops) ? plan.stops : []
  const buyerStop = stops.find(
    (stop) => stop?.stop_type === 'PEMBELI' && stop?.location_name
  )
  if (buyerStop?.location_name) {
    const name = String(buyerStop.location_name)
    if (name.toLowerCase().includes('denpasar')) {
      return 'Rute Denpasar'
    }
    if (name.toLowerCase().includes('ubud')) {
      return 'Rute Ubud'
    }
    if (name.toLowerCase().includes('kuta') || name.toLowerCase().includes('badung')) {
      return 'Rute Badung'
    }
    return `Rute ${name}`
  }
  return 'Rute Pengiriman'
}

function formatOrderIdsSummary(orderIds) {
  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    return ''
  }
  const fullCodes = orderIds
    .map((id) => String(id ?? '').trim())
    .filter(Boolean)
  if (fullCodes.length === 0) {
    return ''
  }
  if (fullCodes.length === 1) {
    return fullCodes[0]
  }
  if (fullCodes.length === 2) {
    return `${fullCodes[0]} & ${fullCodes[1]}`
  }
  return `${fullCodes[0]} +${fullCodes.length - 1}`
}

/**
 * Halaman Pengelola Hub – Beranda (`/hub`) bertema Berry Slate.
 * - KPI Strip 4 kolom penuh di pita putih tepat di bawah header
 * - Banner `capacity_warning` bila ada
 * - Workspace asimetris 8/4: antrean Keputusan menunggu + sidebar Aksi cepat hub
 */
export default function HubDashboardPage() {
  const {
    environment,
    batches,
    recommendations,
    loading,
    refreshTrigger,
    triggerRefresh,
    syncRecommendationsSilently,
    showToast,
    handleApiError,
  } = useAppData()
  const { showSuccessToast } = useSuccessToast()
  const { pushActivity } = useInbox()

  const [pendingPreOrders, setPendingPreOrders] = useState([])
  const [preparingOperations, setPreparingOperations] = useState([])
  const [busyCardId, setBusyCardId] = useState(null)
  const [activeFilter, setActiveFilter] = useState('ALL')

  useEffect(() => {
    let cancelled = false

    async function loadFilteredQueues() {
      try {
        const [negotiationOrders, preparingOps] = await Promise.all([
          getOrders({ delivery_status: 'MENUNGGU_NEGOSIASI' }),
          getOperations({ delivery_status: 'SEDANG_DISIAPKAN' }),
        ])
        if (cancelled) {
          return
        }
        setPendingPreOrders(
          Array.isArray(negotiationOrders)
            ? negotiationOrders.filter(
                (order) => order?.delivery_status === 'MENUNGGU_NEGOSIASI'
              )
            : []
        )
        setPreparingOperations(
          Array.isArray(preparingOps)
            ? preparingOps.filter(
                (op) => op?.delivery_status === 'SEDANG_DISIAPKAN'
              )
            : []
        )
      } catch (error) {
        if (!cancelled) {
          handleApiError(error, 'Gagal memuat antrean keputusan Beranda.')
        }
      }
    }

    loadFilteredQueues()
    return () => {
      cancelled = true
    }
  }, [handleApiError, refreshTrigger])

  // KPI 1 & 2 dihitung dari daftar batch aktif
  const stockMetrics = useMemo(() => {
    let totalKg = 0
    let hubCount = 0
    let coldStorageCount = 0
    let exportCount = 0
    let criticalCount = 0

    batches.forEach((batch) => {
      const isInactive =
        batch.status === 'HABIS_TERJUAL' ||
        batch.status === 'DISERAHKAN_KE_ARMADA_EKSPOR'
      if (isInactive) {
        return
      }

      if (batch.storage_route === 'EKSPOR') {
        const remainingExport = Math.max(
          0,
          Number(batch.weight_kg || 0) -
            Number(batch.total_shrinkage_kg || 0) -
            Number(batch.total_offline_sold_kg || 0)
        )
        totalKg += remainingExport
        exportCount += 1
        return
      }

      const availableKg = Number(batch.available_kg || 0)
      totalKg += availableKg

      if (batch.current_location === 'COLD_STORAGE') {
        coldStorageCount += 1
      } else if (batch.current_location === 'HUB') {
        hubCount += 1
      }

      if (
        batch.remaining_shelf_life_hours !== null &&
        batch.remaining_shelf_life_hours !== undefined &&
        Number(batch.remaining_shelf_life_hours) < 48
      ) {
        criticalCount += 1
      }
    })

    return {
      totalKg,
      hubCount,
      coldStorageCount,
      exportCount,
      criticalCount,
    }
  }, [batches])

  const weather = environment?.weather_bmkg
  const csSim = environment?.cold_storage_simulator
  const csStatus = useMemo(() => getColdStorageStatus(csSim), [csSim])

  const csRemainingCapacityKg = useMemo(() => {
    if (!csSim) {
      return null
    }
    const availableRaw = csSim.capacity_available_kg
    if (
      availableRaw !== null &&
      availableRaw !== undefined &&
      Number.isFinite(Number(availableRaw))
    ) {
      return Math.max(0, Number(availableRaw))
    }
    const totalRaw = csSim.capacity_total_kg
    const usedRaw = csSim.capacity_used_kg
    if (
      totalRaw !== null &&
      totalRaw !== undefined &&
      usedRaw !== null &&
      usedRaw !== undefined &&
      Number.isFinite(Number(totalRaw)) &&
      Number.isFinite(Number(usedRaw))
    ) {
      const reserved = Number(csSim.capacity_reserved_kg || 0)
      return Math.max(
        0,
        Number(totalRaw) -
          Number(usedRaw) -
          (Number.isFinite(reserved) ? reserved : 0)
      )
    }
    return null
  }, [csSim])

  const weatherMeta = useMemo(() => {
    if (!weather) {
      return {
        conditionLine: 'Memuat cuaca...',
        mobileConditionLine: 'Memuat cuaca...',
        sourceLine: null,
      }
    }
    const conditionLine = [
      weather.condition,
      weather.humidity_percent !== null && weather.humidity_percent !== undefined
        ? `Lembap ${weather.humidity_percent}%`
        : null,
    ]
      .filter(Boolean)
      .join(' · ')

    const mobileConditionLine = [
      weather.condition,
      weather.humidity_percent !== null && weather.humidity_percent !== undefined
        ? `${weather.humidity_percent}%`
        : null,
    ]
      .filter(Boolean)
      .join(' · ')

    let sourceLine = null
    const attrText =
      weather.attribution !== null && weather.attribution !== undefined
        ? String(weather.attribution).trim()
        : ''
    if (attrText) {
      sourceLine = weather.is_fallback_static
        ? `Sumber: ${attrText} (cadangan)`
        : `Sumber: ${attrText}`
    } else if (weather.is_fallback_static) {
      sourceLine = 'Data statis (cadangan)'
    }

    return {
      conditionLine,
      mobileConditionLine,
      sourceLine,
    }
  }, [weather])

  // Antrean 1: Rencana pengiriman menunggu persetujuan / direvisi AI
  const pendingPlans = useMemo(
    () =>
      recommendations.filter(
        (rec) =>
          rec.status === 'MENUNGGU_PERSETUJUAN' || rec.status === 'DIREVISI_AI'
      ),
    [recommendations]
  )

  // Antrean 1b: Rencana ditolak dengan cargo_held: true ("Muatan ditahan")
  const heldPlans = useMemo(
    () =>
      recommendations.filter(
        (rec) => rec.status === 'DITOLAK' && Boolean(rec.cargo_held)
      ),
    [recommendations]
  )

  // Re-fetch ringan ke GET /api/ai/recommendations untuk menangkap narasi latar belakang `explain_plan` (Poin E)
  const pendingSystemPlanKey = useMemo(
    () =>
      pendingPlans
        .filter(
          (plan) => plan.created_by === 'SISTEM' && !hasExplainPlanTrace(plan)
        )
        .map((plan) => plan.recommendation_id)
        .join(','),
    [pendingPlans]
  )

  useEffect(() => {
    if (!pendingSystemPlanKey) {
      return undefined
    }

    let cancelled = false
    let attempt = 0
    const maxAttempts = 3
    let timerId = null

    const scheduleNext = () => {
      if (cancelled || attempt >= maxAttempts) {
        return
      }
      timerId = window.setTimeout(async () => {
        attempt += 1
        const latest = await syncRecommendationsSilently()
        if (cancelled) {
          return
        }
        const ids = pendingSystemPlanKey.split(',')
        const allExplained =
          Array.isArray(latest) &&
          ids.every((id) => {
            const matched = latest.find((r) => r.recommendation_id === id)
            return !matched || hasExplainPlanTrace(matched)
          })
        if (!allExplained) {
          scheduleNext()
        }
      }, 4000)
    }

    scheduleNext()
    return () => {
      cancelled = true
      if (timerId !== null) {
        window.clearTimeout(timerId)
      }
    }
  }, [pendingSystemPlanKey, syncRecommendationsSilently])

  // Antrean 3: Batch menunggu keputusan alokasi
  const pendingAllocationBatches = useMemo(
    () =>
      batches.filter(
        (batch) => batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI'
      ),
    [batches]
  )

  // Antrean 4: Advisory stok batas simpan di hub
  const advisoryBatches = useMemo(
    () =>
      batches.filter(
        (batch) => batch.hub_advisory === 'SEGERA_PINDAH_COLD_STORAGE'
      ),
    [batches]
  )

  // Antrean 5: Pesanan SEDANG_DISIAPKAN pada rencana DISETUJUI/BERJALAN, dikelompokkan per trip
  const preparingGroups = useMemo(() => {
    const recById = new Map(
      recommendations.map((rec) => [rec.recommendation_id, rec])
    )

    const grouped = new Map()
    preparingOperations.forEach((op) => {
      if (op.delivery_status !== 'SEDANG_DISIAPKAN') {
        return
      }
      const rec = recById.get(op.trip_recommendation_id)
      const tripStatus = op.trip_status || rec?.status
      if (!['DISETUJUI', 'BERJALAN'].includes(tripStatus)) {
        return
      }

      const tripId = op.trip_recommendation_id || 'TRIP'
      if (!grouped.has(tripId)) {
        grouped.set(tripId, {
          trip_recommendation_id: tripId,
          trip_date: op.trip_date,
          departure_time: rec?.departure_time || null,
          orders: [],
        })
      }
      grouped.get(tripId).orders.push({
        order_id: op.order_id,
        destination_name: op.destination_name,
      })
    })

    return Array.from(grouped.values())
  }, [preparingOperations, recommendations])

  // Batch paling mendesak untuk sidebar "Prioritas kesegaran"
  const urgentBatch = useMemo(() => {
    if (advisoryBatches.length > 0) {
      return {
        batch: advisoryBatches[0],
        isHubAdvisory: true,
      }
    }

    const activeCandidates = batches
      .filter((batch) => {
        const isInactive =
          batch.status === 'HABIS_TERJUAL' ||
          batch.status === 'DISERAHKAN_KE_ARMADA_EKSPOR'
        return (
          !isInactive &&
          Number(batch.available_kg || 0) > 0 &&
          batch.remaining_shelf_life_hours !== null &&
          batch.remaining_shelf_life_hours !== undefined &&
          Number.isFinite(Number(batch.remaining_shelf_life_hours))
        )
      })
      .sort(
        (a, b) =>
          Number(a.remaining_shelf_life_hours) -
          Number(b.remaining_shelf_life_hours)
      )

    if (activeCandidates.length === 0) {
      return null
    }

    return {
      batch: activeCandidates[0],
      isHubAdvisory: false,
    }
  }, [advisoryBatches, batches])

  // Aksi langsung pada kartu keputusan (handler API dipertahankan penuh)
  const handleApproveAllocation = useCallback(
    async (batch) => {
      const recommendedRoute = batch?.routing_recommendation?.recommended_route
      if (!recommendedRoute) {
        showToast('Rekomendasi rute belum tersedia untuk batch ini.', 'error')
        return
      }

      setBusyCardId(`alloc-${batch.batch_id}`)
      try {
        await submitRoutingDecisions({
          decisions: [
            {
              batch_id: batch.batch_id,
              route: recommendedRoute,
              reason: null,
            },
          ],
        })
        await triggerRefresh()
        showSuccessToast({
          title: 'Alokasi Batch Disetujui',
          description:
            'Rute alokasi batch telah disimpan mengikuti saran sistem.',
          details: [
            { label: 'Kode batch', value: batch.batch_id, mono: true },
            {
              label: 'Rute alokasi',
              value: ROUTE_LABELS[recommendedRoute] || recommendedRoute,
              accent: true,
              divider: true,
            },
          ],
        })
        pushActivity({
          role: 'hub',
          type: 'success',
          categoryLabel: 'Alokasi Batch',
          title: `Alokasi ${batch.batch_id} disetujui`,
          message: `Dialokasikan ke ${ROUTE_LABELS[recommendedRoute] || recommendedRoute}.`,
          route: '/hub/stok',
        })
      } catch (error) {
        handleApiError(error)
      } finally {
        setBusyCardId(null)
      }
    },
    [triggerRefresh, showToast, showSuccessToast, pushActivity, handleApiError]
  )

  const handleMoveToColdStorage = useCallback(
    async (batch) => {
      setBusyCardId(`adv-${batch.batch_id}`)
      try {
        await submitRoutingDecisions({
          decisions: [
            {
              batch_id: batch.batch_id,
              route: 'COLD_STORAGE',
              reason:
                'Dipindahkan ke Cold Storage sesuai advisory batas simpan hub.',
            },
          ],
        })
        await triggerRefresh()
        showSuccessToast({
          title: 'Pemindahan ke Cold Storage Dijadwalkan',
          description:
            'Batch telah dijadwalkan untuk dipindahkan ke Cold Storage agar kesegaran tetap terjaga.',
          details: [
            { label: 'Kode batch', value: batch.batch_id, mono: true },
            {
              label: 'Tujuan',
              value: 'Cold Storage',
              accent: true,
              divider: true,
            },
          ],
        })
        pushActivity({
          role: 'hub',
          type: 'stock',
          categoryLabel: 'Pindah Cold Storage',
          title: `${batch.batch_id} dijadwalkan ke Cold Storage`,
          message: 'Menindaklanjuti advisory batas simpan di hub.',
          route: '/hub/stok',
        })
      } catch (error) {
        handleApiError(error)
      } finally {
        setBusyCardId(null)
      }
    },
    [triggerRefresh, showSuccessToast, pushActivity, handleApiError]
  )

  const handleReplanHeldPlan = useCallback(
    async (plan) => {
      if (!plan?.recommendation_id) {
        return
      }
      setBusyCardId(`held-${plan.recommendation_id}`)
      try {
        const generated = await generateRecommendation({
          trip_date: plan.trip_date,
          replace_recommendation_id: plan.recommendation_id,
        })
        await triggerRefresh()
        showSuccessToast({
          title: 'Rencana Berhasil Disusun Ulang',
          description:
            'Draf rencana baru telah disusun dari muatan yang ditahan dan siap ditinjau.',
          details: [
            {
              label: 'Kode rencana baru',
              value: generated.recommendation_id,
              mono: true,
            },
          ],
          action: {
            label: 'Tinjau Rencana',
            to: `/hub/rencana?plan=${encodeURIComponent(generated.recommendation_id)}`,
            showArrow: true,
          },
        })
        pushActivity({
          role: 'hub',
          type: 'plan',
          categoryLabel: 'Susun Ulang',
          title: `Rencana ${generated.recommendation_id} disusun ulang`,
          message: 'Draf baru disusun dari muatan yang ditahan dan siap ditinjau.',
          route: `/hub/rencana?plan=${encodeURIComponent(generated.recommendation_id)}`,
        })
      } catch (error) {
        handleApiError(error)
      } finally {
        setBusyCardId(null)
      }
    },
    [triggerRefresh, showSuccessToast, pushActivity, handleApiError]
  )

  const handleMarkGroupReadyToShip = useCallback(
    async (group) => {
      const orderIds = (group?.orders || [])
        .map((item) => item.order_id)
        .filter(Boolean)
      if (orderIds.length === 0) {
        return
      }

      setBusyCardId(`ready-${group.trip_recommendation_id}`)
      try {
        for (const orderId of orderIds) {
          await updateOrderStatus(orderId, 'SIAP_DIKIRIM')
        }
        await triggerRefresh()
        showSuccessToast({
          title: 'Status Pesanan Diperbarui',
          description:
            orderIds.length === 1
              ? `Pesanan ${orderIds[0]} telah ditandai siap dikirim.`
              : `${orderIds.length} pesanan telah ditandai siap dikirim.`,
          details: [
            {
              label: 'Rencana',
              value: group.trip_recommendation_id,
              mono: true,
            },
            {
              label: 'Pesanan siap dikirim',
              value: formatOrderIdsSummary(orderIds),
              mono: true,
              divider: true,
            },
          ],
        })
        pushActivity({
          role: 'hub',
          type: 'order',
          categoryLabel: 'Siap Dikirim',
          title:
            orderIds.length === 1
              ? `Pesanan ${orderIds[0]} ditandai siap dikirim`
              : `${orderIds.length} pesanan ditandai siap dikirim`,
          message: `Rencana ${group.trip_recommendation_id} siap diberangkatkan.`,
          route: '/hub/operasional',
        })
      } catch (error) {
        handleApiError(error)
      } finally {
        setBusyCardId(null)
      }
    },
    [triggerRefresh, showSuccessToast, pushActivity, handleApiError]
  )

  // Susun daftar kartu keputusan aktif secara dinamis dari data API (tanpa kartu kosong)
  const activeDecisionCards = useMemo(() => {
    const cards = []

    // 1. Rencana pengiriman menunggu persetujuan / direvisi AI
    pendingPlans.forEach((plan) => {
      const stopsCount = Array.isArray(plan.stops) ? plan.stops.length : 0
      const originMeta = formatPlanOriginMeta(plan)
      const summaryParts = [
        formatShortWitaDate(plan.trip_date),
        `Truk ${plan.vehicle?.vehicle_id || '-'}`,
        `${stopsCount} pemberhentian`,
        `${formatRupiah(plan.metrics?.total_cost)} (${formatRupiah(plan.metrics?.cost_per_kg)}/kg)`,
      ]
      if (originMeta) {
        summaryParts.push(originMeta)
      }
      cards.push({
        id: `plan-${plan.recommendation_id}`,
        filterKey: 'PENGIRIMAN',
        code: plan.recommendation_id,
        tagLabel:
          plan.status === 'DIREVISI_AI' ? 'Direvisi AI' : 'Pengiriman',
        tagTone: plan.status === 'DIREVISI_AI' ? 'amber' : 'neutral',
        contextText: extractPlanRouteLabel(plan),
        contextTone: 'neutral',
        title: 'Rencana pengiriman menunggu persetujuan',
        summary: summaryParts.join(' · '),
        secondaryButton: {
          label: 'Susun Ulang',
          disabled: Boolean(busyCardId),
          to: `/hub/rencana?replan=${encodeURIComponent(plan.recommendation_id)}`,
        },
        primaryButton: {
          label: 'Tinjau Rencana',
          disabled: Boolean(busyCardId),
          to: `/hub/rencana?plan=${encodeURIComponent(plan.recommendation_id)}`,
        },
      })
    })

    // 1b. Rencana DITOLAK dengan cargo_held: true ("Muatan ditahan")
    heldPlans.forEach((plan) => {
      const batchCount = Array.isArray(plan.batch_ids)
        ? plan.batch_ids.length
        : 0
      const orderCount = Array.isArray(plan.order_ids)
        ? plan.order_ids.length
        : 0
      const originMeta = formatPlanOriginMeta(plan)
      const summaryParts = [
        formatShortWitaDate(plan.trip_date),
        `${batchCount} batch · ${orderCount} pesanan ditahan`,
        plan.metrics?.total_cost !== undefined && plan.metrics?.total_cost !== null
          ? `estimasi terakhir ${formatRupiah(plan.metrics.total_cost)}`
          : null,
        originMeta || null,
      ].filter(Boolean)

      const isReplanning = busyCardId === `held-${plan.recommendation_id}`
      cards.push({
        id: `held-${plan.recommendation_id}`,
        filterKey: 'PENGIRIMAN',
        code: plan.recommendation_id,
        tagLabel: 'Muatan ditahan',
        tagTone: 'amber',
        contextText: 'Ditolak · Perlu disusun ulang',
        contextTone: 'alert',
        title: 'Muatan ditahan dari perencanaan otomatis',
        summary: summaryParts.join(' · '),
        loadingNote: isReplanning
          ? 'Agen AI sedang menyusun ulang rencana pengiriman (dapat memakan waktu hingga ~45 detik)...'
          : null,
        secondaryButton: {
          label: 'Tinjau Rencana',
          disabled: Boolean(busyCardId),
          to: `/hub/rencana?replan=${encodeURIComponent(plan.recommendation_id)}`,
        },
        primaryButton: {
          label: 'Susun Ulang',
          loading: isReplanning,
          loadingText: 'Menyusun Ulang...',
          disabled: Boolean(busyCardId),
          onClick: () => handleReplanHeldPlan(plan),
        },
      })
    })

    // 2. Pre-order menunggu negosiasi
    pendingPreOrders.forEach((order) => {
      const itemsText = (order.items || [])
        .map((item) => `${formatWeight(item.qty_kg)} ${item.title}`)
        .join(', ')

      cards.push({
        id: `preorder-${order.order_id}`,
        filterKey: 'PESANAN',
        code: order.order_id,
        tagLabel: 'Pre-Order',
        tagTone: 'neutral',
        contextText: `Kirim ${formatShortWitaDate(order.requested_delivery_date)}`,
        contextTone: 'neutral',
        title: `Pre-order ${order.buyer_name} menunggu negosiasi`,
        summary: `${itemsText || '-'} · Hubungi pembeli via WhatsApp sebelum konfirmasi harga`,
        secondaryButton: {
          label: 'Buka WhatsApp',
          href: order.whatsapp_url || undefined,
          target: '_blank',
          disabled: !order.whatsapp_url,
        },
        primaryButton: {
          label: 'Catat Kesepakatan',
          to: '/hub/negosiasi',
        },
      })
    })

    // 3. Batch menunggu keputusan alokasi
    pendingAllocationBatches.forEach((batch) => {
      const rec = batch.routing_recommendation
      const recRoute = rec?.recommended_route || null
      const isAnalyzing = rec?.analysis_status === 'MENUNGGU'
      const options = Array.isArray(rec?.options) ? rec.options : []
      const recOption = options.find((opt) => opt.route === recRoute)
      const csOption = options.find((opt) => opt.route === 'COLD_STORAGE')
      const maturityLabel =
        MATURITY_LABELS[batch.maturity_level] || batch.maturity_level
      const routeLabel = ROUTE_LABELS[recRoute] || recRoute || '-'

      const isRecommendedInfeasible =
        !isAnalyzing &&
        Boolean(recRoute) &&
        recOption?.feasible === false
      const isNoFeasibleBecauseCsCapacity =
        !isAnalyzing &&
        !recRoute &&
        csOption?.feasible === false &&
        csRemainingCapacityKg !== null &&
        Number(batch.weight_kg || 0) > csRemainingCapacityKg
      const isCapacityBlocked =
        isNoFeasibleBecauseCsCapacity ||
        (isRecommendedInfeasible &&
          recRoute === 'COLD_STORAGE' &&
          csRemainingCapacityKg !== null &&
          Number(batch.weight_kg || 0) > csRemainingCapacityKg)

      const allocPrimaryLabel = isCapacityBlocked
        ? csRemainingCapacityKg <= 0
          ? 'Cold Storage Penuh'
          : 'Kapasitas Kurang'
        : 'Setujui Saran'

      const detailParts = []
      if (
        recOption?.projected_remaining_hours_at_sale !== undefined &&
        recOption?.projected_remaining_hours_at_sale !== null
      ) {
        detailParts.push(
          `sisa umur ${formatHours(recOption.projected_remaining_hours_at_sale)}`
        )
      }
      if (
        recOption?.estimated_net_margin_per_kg !== undefined &&
        recOption?.estimated_net_margin_per_kg !== null
      ) {
        detailParts.push(
          `margin ${formatRupiah(recOption.estimated_net_margin_per_kg)}/kg`
        )
      }

      const saranText = isAnalyzing
        ? 'AI sedang menganalisis pilihan alokasi...'
        : isCapacityBlocked
          ? csRemainingCapacityKg <= 0
            ? 'Cold storage penuh, menunggu kapasitas tersedia'
            : `Sisa cold storage ${formatWeight(csRemainingCapacityKg)}, tidak cukup`
          : `Saran: ${routeLabel}${detailParts.length > 0 ? ` (${detailParts.join(', ')})` : ''}`

      cards.push({
        id: `alloc-${batch.batch_id}`,
        filterKey: 'STOK',
        code: batch.batch_id,
        tagLabel: 'Setoran Baru',
        tagTone: 'neutral',
        contextText:
          batch.current_location === 'COLD_STORAGE' ? 'Di Cold Storage' : 'Di Hub',
        contextTone: 'neutral',
        title: 'Batch menunggu keputusan alokasi',
        summary: `${formatWeight(batch.weight_kg)} Grade ${batch.grade} · ${maturityLabel} · ${saranText}`,
        secondaryButton: {
          label: 'Tinjau Alokasi',
          to: '/hub/input-setoran?step=3',
        },
        primaryButton: {
          label: allocPrimaryLabel,
          loading: busyCardId === `alloc-${batch.batch_id}`,
          loadingText: 'Menyetujui...',
          disabled:
            Boolean(busyCardId) ||
            !recRoute ||
            isAnalyzing ||
            isRecommendedInfeasible ||
            isCapacityBlocked,
          onClick: () => handleApproveAllocation(batch),
        },
      })
    })

    // 4. Advisory stok di hub mencapai batas simpan 4 jam
    advisoryBatches.forEach((batch) => {
      const maturityLabel =
        MATURITY_LABELS[batch.maturity_level] || batch.maturity_level
      const batchMoveKg = Number(batch.available_kg ?? batch.weight_kg ?? 0)
      const isAdvCsBlocked =
        csRemainingCapacityKg !== null && batchMoveKg > csRemainingCapacityKg
      const isAdvCsFull = isAdvCsBlocked && csRemainingCapacityKg <= 0

      cards.push({
        id: `adv-${batch.batch_id}`,
        filterKey: 'STOK',
        code: batch.batch_id,
        tagLabel: 'Batas Simpan Terlewati',
        tagTone: 'alert',
        contextText: isAdvCsFull ? 'Jual Cepat di Hub' : 'Segera Pindahkan',
        contextTone: 'alert',
        title: 'Stok di hub mencapai batas simpan',
        summary: isAdvCsFull
          ? `${formatWeight(batch.available_kg)} · ${maturityLabel} · Cold storage penuh, disarankan Flash Sale / jual cepat di hub`
          : `${formatWeight(batch.available_kg)} · ${maturityLabel} · Disarankan segera dipindah ke Cold Storage`,
        secondaryButton: {
          label: 'Lihat Pilihan',
          to: '/hub/stok',
        },
        primaryButton: {
          label: isAdvCsBlocked
            ? isAdvCsFull
              ? 'Cold Storage Penuh'
              : 'Kapasitas Kurang'
            : 'Pindahkan ke Cold Storage',
          loading: busyCardId === `adv-${batch.batch_id}`,
          disabled: Boolean(busyCardId) || isAdvCsBlocked,
          onClick: () => handleMoveToColdStorage(batch),
        },
      })
    })

    // 5. Pesanan menunggu ditandai siap dikirim (pada rencana DISETUJUI/BERJALAN)
    preparingGroups.forEach((group) => {
      const orderIds = group.orders.map((item) => item.order_id)
      cards.push({
        id: `ready-${group.trip_recommendation_id}`,
        filterKey: 'PESANAN',
        code: group.trip_recommendation_id,
        tagLabel: 'Siap Dikirim',
        tagTone: 'alert',
        contextText: formatOrderIdsSummary(orderIds),
        contextTone: 'alert',
        title: 'Pesanan menunggu ditandai siap dikirim',
        summary: `${group.orders.length} pesanan · wajib untuk muatan hub sebelum truk berangkat`,
        secondaryButton: {
          label: 'Lihat Rencana',
          to: '/hub/rencana',
        },
        primaryButton: {
          label: 'Siapkan Pesanan',
          loading: busyCardId === `ready-${group.trip_recommendation_id}`,
          loadingText: 'Memperbarui...',
          disabled: Boolean(busyCardId),
          onClick: () => handleMarkGroupReadyToShip(group),
        },
      })
    })

    return cards
  }, [
    pendingPlans,
    heldPlans,
    pendingPreOrders,
    pendingAllocationBatches,
    advisoryBatches,
    preparingGroups,
    busyCardId,
    csRemainingCapacityKg,
    handleApproveAllocation,
    handleMoveToColdStorage,
    handleReplanHeldPlan,
    handleMarkGroupReadyToShip,
  ])

  const filteredDecisionCards = useMemo(() => {
    if (activeFilter === 'ALL') {
      return activeDecisionCards
    }
    return activeDecisionCards.filter((card) => card.filterKey === activeFilter)
  }, [activeDecisionCards, activeFilter])

  const stockSubtext = `${stockMetrics.hubCount} hub · ${stockMetrics.coldStorageCount} cold storage · ${stockMetrics.exportCount} ekspor`
  const mobileStockSubtext = `${stockMetrics.hubCount} hub · ${stockMetrics.coldStorageCount} CS · ${stockMetrics.exportCount} ekspor`

  return (
    <div>
      {/* Banner capacity_warning di paling atas pada Mobile (< md) sesuai Figma 2296:5214 & 2296:5442 */}
      {environment?.capacity_warning ? (
        <div className="md:hidden px-4 pt-4">
          <CapacityWarningBanner message={environment?.capacity_warning} />
        </div>
      ) : null}

      {/* Grid KPI 2x2 Kartu Terpisah pada Mobile (< md) sesuai Figma 2128:120 */}
      <section
        aria-label="Ringkasan Stok dan Lingkungan Mobile"
        className="md:hidden px-4 pt-4"
      >
        <FadeUp>
        <div className="grid grid-cols-2 gap-3">
          {/* KPI 1 Mobile: Total Stok */}
          <div className="rounded-xl border border-[#D8DCE2] bg-white p-4 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[12px] font-medium text-[#44474B] truncate">
                Total Stok
              </span>
              <Package
                aria-hidden="true"
                className="w-4 h-4 text-[#44474B] shrink-0"
                strokeWidth={1.7}
              />
            </div>
            <p className="font-display font-semibold text-[30px] leading-[36px] tracking-[-0.5px] text-[#141A21] tabular-nums">
              {loading ? '...' : formatWeight(stockMetrics.totalKg)}
            </p>
            <p className="text-[12px] leading-[16px] text-[#44474B]">
              {loading ? 'Memuat...' : mobileStockSubtext}
            </p>
          </div>

          {/* KPI 2 Mobile: Batch Kritis */}
          <div className="rounded-xl border border-[#D8DCE2] bg-white p-4 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-[12px] font-medium text-[#44474B] truncate">
                  Batch Kritis
                </span>
                <InfoTooltip
                  title="Batch Kritis"
                  content="Batch dengan sisa umur simpan di bawah 48 jam. Prioritaskan penyaluran atau flash sale lebih dulu sesuai prinsip FEFO agar tidak susut."
                  className="p-0"
                  iconClassName="w-[14px] h-[14px]"
                />
              </div>
              {!loading && stockMetrics.criticalCount > 0 ? (
                <span className="inline-flex items-center rounded bg-[#FFEDEC] px-1.5 py-0.5 text-[10.5px] leading-[13px] font-medium text-[#680018] shrink-0 whitespace-nowrap">
                  Perlu Aksi
                </span>
              ) : null}
            </div>
            <p
              className={[
                'font-display font-semibold text-[30px] leading-[36px] tracking-[-0.5px] tabular-nums',
                !loading && stockMetrics.criticalCount > 0
                  ? 'text-[#AE2D3F]'
                  : 'text-[#141A21]',
              ].join(' ')}
            >
              {loading ? '...' : `${stockMetrics.criticalCount} batch`}
            </p>
            <p className="text-[12px] leading-[16px] text-[#44474B]">
              Umur &lt; 48 jam
            </p>
          </div>

          {/* KPI 3 Mobile: Cuaca Bedugul */}
          <div className="rounded-xl border border-[#D8DCE2] bg-white p-4 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[12px] font-medium text-[#44474B] truncate">
                Cuaca Bedugul
              </span>
              <CloudSun
                aria-hidden="true"
                className="w-4 h-4 text-[#44474B] shrink-0"
                strokeWidth={1.7}
              />
            </div>
            <p className="font-display font-semibold text-[30px] leading-[36px] tracking-[-0.5px] text-[#141A21] tabular-nums">
              {loading || !weather
                ? '...'
                : formatTempWithSpace(weather.temperature_c)}
            </p>
            <div className="text-[12px] leading-[16px] text-[#44474B] space-y-0.5">
              <p className="truncate">
                {loading || !weather
                  ? 'Memuat cuaca...'
                  : weatherMeta.mobileConditionLine}
              </p>
              {!loading && weatherMeta.sourceLine ? (
                <p className="text-[11px] leading-[15px] text-[#44474B] truncate">
                  {weatherMeta.sourceLine}
                </p>
              ) : null}
            </div>
          </div>

          {/* KPI 4 Mobile: Cold Storage */}
          <div className="rounded-xl border border-[#D8DCE2] bg-white p-4 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[12px] font-medium text-[#44474B] truncate">
                Cold Storage
              </span>
              {!loading && csSim ? (
                <span
                  className={[
                    'inline-flex items-center rounded px-1.5 py-0.5 text-[11px] leading-[13px] font-medium shrink-0',
                    csStatus.isSafe
                      ? 'bg-[#DBF5FF] text-[#001F27]'
                      : 'bg-[#FFEDEC] text-[#680018]',
                  ].join(' ')}
                >
                  {csStatus.kpiBadge}
                </span>
              ) : null}
            </div>
            <p
              className={[
                'font-display font-semibold text-[30px] leading-[36px] tracking-[-0.5px] tabular-nums',
                !loading && csSim && !csStatus.isSafe
                  ? 'text-[#AE2D3F]'
                  : 'text-[#004E5E]',
              ].join(' ')}
            >
              {loading || !csSim
                ? '...'
                : formatTempWithSpace(csSim.current_temp_c)}
            </p>
            <p className="text-[12px] leading-[16px] text-[#44474B]">
              Target {csStatus.minSafe}–{csStatus.maxSafe} °C
            </p>
          </div>
        </div>
        </FadeUp>
      </section>

      {/* Pita KPI 4 Kolom Penuh tepat di bawah Header untuk Tablet & Desktop (>= md) */}
      <section
        aria-label="Ringkasan Stok dan Lingkungan"
        className="hidden md:block w-full bg-white border-b border-[#D8DCE2]"
      >
        <FadeUp>
        <div className="mx-auto max-w-[1240px] grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 divide-y sm:divide-y-0 divide-[#D8DCE2]">
          {/* KPI 1: Total Stok */}
          <div className="min-w-0 px-5 py-5 sm:px-6 md:px-4 md:py-5 lg:px-6 lg:py-6 flex flex-col justify-between">
            <div className="flex items-start lg:items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-[#44474B] leading-snug">
                Total Stok
              </span>
              <Package
                aria-hidden="true"
                className="w-[17px] h-[17px] text-[#44474B] shrink-0"
                strokeWidth={1.7}
              />
            </div>
            <p className="mt-2 font-display font-semibold text-[40px] md:text-[32px] lg:text-[40px] leading-[1.06] tracking-[-0.01em] text-[#141A21] tabular-nums">
              {loading ? '...' : formatWeight(stockMetrics.totalKg)}
            </p>
            <p className="mt-2 text-[12px] text-[#44474B] break-words">
              {loading ? 'Memuat data stok...' : stockSubtext}
            </p>
          </div>

          {/* KPI 2: Batch Kritis */}
          <div className="min-w-0 px-5 py-5 sm:px-6 md:px-4 md:py-5 lg:px-6 lg:py-6 sm:border-l border-[#D8DCE2] flex flex-col justify-between">
            <div className="flex items-start lg:items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[13px] font-medium text-[#44474B] leading-snug">
                  Batch Kritis
                </span>
                <InfoTooltip
                  title="Batch Kritis"
                  content="Batch dengan sisa umur simpan di bawah 48 jam. Prioritaskan penyaluran atau flash sale lebih dulu sesuai prinsip FEFO agar tidak susut."
                  iconClassName="w-[14px] h-[14px]"
                />
              </div>
              {!loading && stockMetrics.criticalCount > 0 ? (
                <span className="inline-flex items-center rounded-[5px] bg-[#FFEDEC] px-2 py-0.5 text-[12px] leading-[14px] font-medium tracking-[0.2px] text-[#680018] shrink-0 whitespace-nowrap">
                  Perlu Aksi
                </span>
              ) : null}
            </div>
            <p
              className={[
                'mt-2 font-display font-semibold text-[40px] md:text-[32px] lg:text-[40px] leading-[1.06] tracking-[-0.01em] tabular-nums',
                !loading && stockMetrics.criticalCount > 0
                  ? 'text-[#AE2D3F]'
                  : 'text-[#141A21]',
              ].join(' ')}
            >
              {loading ? '...' : `${stockMetrics.criticalCount} batch`}
            </p>
            <p className="mt-2 text-[12px] text-[#44474B] break-words">
              Sisa umur simpan &lt; 48 jam
            </p>
          </div>

          {/* KPI 3: Cuaca Bedugul */}
          <div className="min-w-0 px-5 py-5 sm:px-6 md:px-4 md:py-5 lg:px-6 lg:py-6 sm:border-t md:border-t-0 md:border-l border-[#D8DCE2] flex flex-col justify-between">
            <div className="flex items-start lg:items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-[#44474B] leading-snug">
                Cuaca Bedugul
              </span>
              <CloudSun
                aria-hidden="true"
                className="w-[18px] h-[18px] text-[#44474B] shrink-0"
                strokeWidth={1.7}
              />
            </div>
            <p className="mt-2 font-display font-semibold text-[40px] md:text-[32px] lg:text-[40px] leading-[1.06] tracking-[-0.01em] text-[#141A21] tabular-nums">
              {loading || !weather
                ? '...'
                : formatTempWithSpace(weather.temperature_c)}
            </p>
            <div className="mt-2 text-[12px] text-[#44474B] space-y-0.5 break-words">
              <p>{loading || !weather ? 'Memuat cuaca...' : weatherMeta.conditionLine}</p>
              {!loading && weatherMeta.sourceLine ? (
                <p className="text-[11px] text-[#44474B]">
                  {weatherMeta.sourceLine}
                </p>
              ) : null}
            </div>
          </div>

          {/* KPI 4: Suhu Cold Storage */}
          <div className="min-w-0 px-5 py-5 sm:px-6 md:px-4 md:py-5 lg:px-6 lg:py-6 sm:border-t sm:border-l md:border-t-0 border-[#D8DCE2] flex flex-col justify-between">
            <div className="flex items-start lg:items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-[#44474B] leading-snug">
                Suhu Cold Storage
              </span>
              {!loading && csSim ? (
                <span
                  className={[
                    'inline-flex items-center rounded px-2 py-0.5 text-[12px] leading-[14px] font-medium tracking-[0.2px] shrink-0 whitespace-nowrap',
                    csStatus.isSafe
                      ? 'bg-[#DBF5FF] text-[#001F27]'
                      : 'bg-[#FFEDEC] text-[#680018]',
                  ].join(' ')}
                >
                  {csStatus.kpiBadge}
                </span>
              ) : null}
            </div>
            <p
              className={[
                'mt-2 font-display font-semibold text-[40px] md:text-[32px] lg:text-[40px] leading-[1.06] tracking-[-0.01em] tabular-nums',
                !loading && csSim && !csStatus.isSafe
                  ? 'text-[#AE2D3F]'
                  : 'text-[#004E5E]',
              ].join(' ')}
            >
              {loading || !csSim
                ? '...'
                : formatTempWithSpace(csSim.current_temp_c)}
            </p>
            <p className="mt-2 text-[12px] text-[#44474B] break-words">
              Rentang target {csStatus.minSafe}–{csStatus.maxSafe} °C
            </p>
          </div>
        </div>
        </FadeUp>
      </section>

      {/* Container Utama Workspace Asimetris 8/4 di atas kanvas #EFF1F4 */}
      <div className="mx-auto md:max-w-[754px] lg:max-w-[1240px] px-4 sm:px-6 md:px-8 lg:px-6 pt-5 md:pt-8 space-y-5 md:space-y-6">
        {/* Banner capacity_warning dari server (§5.8) — Tablet & Desktop (>= md) */}
        <div className="hidden md:block">
          <CapacityWarningBanner message={environment?.capacity_warning} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 md:gap-6 lg:gap-7 items-start">
          {/* Kolom Kiri (8 kolom / ~66%): Keputusan menunggu (urutan 2 di mobile/tablet, kiri di desktop) */}
          <FadeUp delay={60} className="order-2 lg:order-1 lg:col-span-8 min-w-0">
          <section aria-label="Keputusan menunggu">
            {/* Header Section + Lencana Jumlah Dinamis */}
            <div className="flex items-center gap-2.5">
              <h1 className="font-display font-semibold text-[28px] sm:text-[34px] leading-[1.1] tracking-[-0.01em] text-[#141A21]">
                Keputusan menunggu
              </h1>
              <span
                aria-label={`${activeDecisionCards.length} keputusan menunggu`}
                className="inline-flex items-center justify-center min-w-[26px] h-[26px] px-1.5 rounded-full bg-[#AE2D3F] text-white font-mono text-[12px] font-medium md:-mt-2"
              >
                {loading ? '·' : activeDecisionCards.length}
              </span>
              <InfoTooltip
                title="Keputusan Menunggu"
                content="Alur AI merekomendasikan, Anda memutuskan. Semua antrean rencana pengiriman, negosiasi pre-order, dan alokasi batch hanya berlaku setelah Anda setujui."
                className="md:-mt-2"
              />
            </div>

            {/* Sub-header: Pill AI + Tab Filter */}
            <div className="mt-3 md:mt-4 flex flex-col md:flex-row md:flex-wrap md:items-center justify-between gap-3">
              <AiBadge className="w-full justify-center md:w-auto" />

              {/* Filter Pil Horizontal Scrollable Mobile (< md) */}
              <div
                role="tablist"
                aria-label="Filter keputusan menunggu mobile"
                className="md:hidden flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
              >
                {FILTER_TABS.map((tab) => {
                  const isActive = activeFilter === tab.id
                  return (
                    <button
                      key={`mob-${tab.id}`}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveFilter(tab.id)}
                      className={[
                        'rounded-lg border px-3.5 py-2 text-[12.5px] whitespace-nowrap shrink-0 transition-colors',
                        isActive
                          ? 'border-[#AE2D3F] bg-[#FFEDEC] font-semibold text-[#AE2D3F]'
                          : 'border-[#D8DCE2] bg-white font-medium text-[#44474B] hover:bg-[#EFF1F4]',
                      ].join(' ')}
                    >
                      {tab.label}
                    </button>
                  )
                })}
              </div>

              {/* Filter Underline Tab Tablet & Desktop (>= md) */}
              <div
                role="tablist"
                aria-label="Filter keputusan menunggu"
                className="hidden md:flex items-center gap-5 overflow-x-auto"
              >
                {FILTER_TABS.map((tab) => {
                  const isActive = activeFilter === tab.id
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveFilter(tab.id)}
                      className={[
                        'pb-1.5 text-[13px] whitespace-nowrap transition-colors border-b-2',
                        isActive
                          ? 'border-[#AE2D3F] font-semibold text-[#141A21]'
                          : 'border-transparent font-normal text-[#44474B] hover:text-[#141A21]',
                      ].join(' ')}
                    >
                      {tab.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Daftar Kartu Keputusan Horizontal */}
            <div className="mt-4 space-y-3">
              {loading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((item) => (
                    <div
                      key={item}
                      className="rounded-xl border border-[#D8DCE2]/80 bg-white px-4 py-4 md:px-5 animate-pulse"
                    >
                      <div className="h-3.5 w-44 rounded bg-[#EFF1F4]" />
                      <div className="mt-2.5 h-4 w-72 max-w-full rounded bg-[#EFF1F4]" />
                      <div className="mt-2 h-3.5 w-96 max-w-full rounded bg-[#EFF1F4]" />
                    </div>
                  ))}
                </div>
              ) : filteredDecisionCards.length === 0 ? (
                <div className="rounded-xl border border-[#D8DCE2] bg-white px-6 py-10 text-center">
                  <div className="mx-auto w-10 h-10 rounded-full bg-[#DBF5FF] flex items-center justify-center text-[#004E5E]">
                    <CheckCircle2 aria-hidden="true" className="w-5 h-5" />
                  </div>
                  <h2 className="mt-3 text-[15px] font-semibold text-[#141A21]">
                    Tidak ada keputusan menunggu
                  </h2>
                  <p className="mt-1 text-[13px] text-[#44474B] max-w-md mx-auto">
                    {activeFilter === 'ALL'
                      ? 'Seluruh rencana pengiriman, negosiasi, alokasi batch, dan pesanan saat ini sudah ditangani.'
                      : 'Tidak ada antrean yang memerlukan keputusan pada kategori filter ini.'}
                  </p>
                </div>
              ) : (
                filteredDecisionCards.map((card) => {
                  const { label: secLabel, ...secRest } = card.secondaryButton
                  const { label: priLabel, ...priRest } = card.primaryButton

                  return (
                    <article
                      key={card.id}
                      className="rounded-xl border border-[#D8DCE2]/80 bg-white px-4 py-4 md:px-5 flex flex-col md:flex-row md:items-center justify-between gap-3.5 md:gap-4 transition-colors hover:border-[#C5CBD4]"
                    >
                      {/* Kiri: Metadata + Judul + Ringkasan */}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-mono text-[12px] text-[#44474B] break-all">
                            {card.code}
                          </span>
                          <span
                            className={[
                              'inline-flex items-center rounded px-2 py-0.5 text-[12px] leading-[14px] tracking-[0.2px] font-semibold',
                              card.tagTone === 'alert'
                                ? 'bg-white border border-[#AE2D3F] text-[#AE2D3F]'
                                : card.tagTone === 'amber'
                                  ? 'bg-[#FEF3C7] border border-[#FCD34D] text-[#92400E]'
                                  : 'bg-white border border-[#D8DCE2] text-[#44474B]',
                            ].join(' ')}
                          >
                            {card.tagLabel}
                          </span>
                          {card.contextText ? (
                            <span
                              className={[
                                'text-[12px] leading-[15px] font-medium tracking-[0.2px] break-words',
                                card.contextTone === 'alert'
                                  ? 'text-[#AE2D3F]'
                                  : 'text-[#44474B]',
                              ].join(' ')}
                            >
                              {card.contextText}
                            </span>
                          ) : null}
                        </div>

                        <h2 className="mt-1.5 text-[15px] leading-[22px] font-semibold text-[#141A21]">
                          {card.title}
                        </h2>
                        <p className="mt-0.5 text-[12.5px] leading-[1.48] text-[#44474B] break-words">
                          {card.summary}
                        </p>
                        {card.loadingNote ? (
                          <p
                            role="status"
                            aria-live="polite"
                            className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#F0F9FF] border border-[#BAE6FD] px-2.5 py-1 text-[11.5px] font-medium text-[#004E5E]"
                          >
                            <Loader2
                              aria-hidden="true"
                              className="w-3.5 h-3.5 animate-spin shrink-0"
                            />
                            <span>{card.loadingNote}</span>
                          </p>
                        ) : null}
                      </div>

                      {/* Kanan: Tombol Sekunder & Primer (2 kolom sejajar di mobile, flex inline di >= md) */}
                      <div className="grid grid-cols-2 gap-2.5 w-full md:w-auto md:flex md:flex-nowrap md:items-center shrink-0">
                        <Button
                          variant="secondary"
                          size="sm"
                          className="w-full md:w-auto rounded-lg px-3 md:px-3.5 py-2.5 md:py-2 text-[12.5px] font-medium text-center leading-tight"
                          {...secRest}
                        >
                          {secLabel}
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          className="w-full md:w-auto rounded-lg px-3 md:px-4 py-2.5 md:py-2 text-[12.5px] font-medium text-center leading-tight"
                          {...priRest}
                        >
                          {priLabel}
                        </Button>
                      </div>
                    </article>
                  )
                })
              )}
            </div>
          </section>
          </FadeUp>

          {/* Kolom Kanan (4 kolom / ~34%): Sidebar Aksi cepat hub (urutan 1 di mobile, kanan di desktop) */}
          <FadeUp delay={90} className="order-1 lg:order-2 lg:col-span-4">
          <aside
            aria-label="Aksi cepat hub"
            className="rounded-xl border border-[#D8DCE2] bg-white p-4 md:p-5"
          >
            <div>
              <h2 className="text-[18px] md:text-[16px] font-semibold text-[#141A21]">
                Aksi cepat hub
              </h2>
              <p className="mt-1 md:mt-1.5 text-[12.5px] leading-relaxed text-[#44474B]">
                Catat setoran petani yang baru tiba atau periksa status ruang
                dingin.
              </p>

              <Link
                to="/hub/input-setoran"
                className="mt-3.5 md:mt-4 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#004E5E] hover:bg-[#003A46] px-4 py-2.5 text-[13px] font-medium text-white transition-colors"
              >
                <Plus aria-hidden="true" className="w-4 h-4" />
                <span>Catat Setoran Baru</span>
              </Link>
            </div>

            {/* Prioritas kesegaran */}
            <div className="mt-4 md:mt-5 md:pt-4 md:border-t md:border-[#D8DCE2]">
              <div className="hidden md:flex items-center gap-1.5">
                <h3 className="text-[12px] leading-[16px] font-semibold tracking-[0.1px] text-[#141A21]">
                  Prioritas kesegaran
                </h3>
                <InfoTooltip
                  title="Prioritas Kesegaran"
                  content="Menampilkan stok aktif dengan sisa umur simpan terpendek atau yang melewati batas simpan hub agar segera ditindaklanjuti."
                  iconClassName="w-[14px] h-[14px]"
                />
              </div>

              <div className="md:mt-3 rounded-lg bg-[#EFF1F4] p-3.5 md:p-4">
                {loading ? (
                  <p className="text-[12px] text-[#44474B]">
                    Memeriksa prioritas kesegaran...
                  </p>
                ) : urgentBatch ? (
                  <>
                    {/* Mobile compact 2-col layout (2128:120) */}
                    <div className="flex md:hidden items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-[12px] font-semibold text-[#141A21] truncate">
                          {urgentBatch.batch.batch_id}
                        </p>
                        <p className="mt-0.5 text-[12.5px] text-[#44474B] truncate">
                          {formatWeight(urgentBatch.batch.available_kg)} ·{' '}
                          {MATURITY_LABELS[urgentBatch.batch.maturity_level] ||
                            urgentBatch.batch.maturity_level}
                        </p>
                      </div>
                      <span className="text-[12px] font-medium text-[#AE2D3F] shrink-0">
                        {urgentBatch.isHubAdvisory
                          ? 'Batas terlewati'
                          : `Sisa ${formatHours(urgentBatch.batch.remaining_shelf_life_hours)}`}
                      </span>
                    </div>

                    {/* Tablet & Desktop layout (>= md) */}
                    <div className="hidden md:block">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[12px] font-medium text-[#141A21] truncate">
                          {urgentBatch.batch.batch_id}
                        </span>
                        <span className="text-[12px] font-medium text-[#AE2D3F] shrink-0">
                          {urgentBatch.isHubAdvisory
                            ? 'Batas terlewati'
                            : `Sisa ${formatHours(urgentBatch.batch.remaining_shelf_life_hours)}`}
                        </span>
                      </div>
                      <p className="mt-1 text-[13px] text-[#141A21]">
                        {formatWeight(urgentBatch.batch.available_kg)} ·{' '}
                        {MATURITY_LABELS[urgentBatch.batch.maturity_level] ||
                          urgentBatch.batch.maturity_level}
                      </p>
                    </div>
                  </>
                ) : (
                  <p className="text-[12px] text-[#44474B]">
                    Seluruh stok aktif dalam batas kesegaran aman.
                  </p>
                )}
              </div>
            </div>

            {/* Pantauan ruang */}
            <div className="mt-4 pt-3.5 md:mt-5 md:pt-4 border-t border-[#D8DCE2]">
              <div className="flex items-center gap-1.5">
                <h3 className="text-[12px] leading-[16px] font-medium tracking-[0.1px] text-[#44474B]">
                  Pantauan ruang
                </h3>
                <InfoTooltip
                  title="Pantauan Ruang"
                  content="Memantau suhu aktual cold storage mitra dan cuaca Bedugul secara berkala karena suhu menentukan kecepatan penurunan umur simpan stroberi."
                  iconClassName="w-[14px] h-[14px]"
                />
              </div>

              <div className="mt-2 md:mt-2.5 space-y-2 text-[13px]">
                <div className="flex items-center justify-between gap-2 md:gap-3">
                  <span className="font-mono md:font-sans text-[12px] md:text-[13px] font-medium md:font-normal text-[#004E5E] md:text-[#141A21] truncate">
                    {csSim?.partner_name || 'Cold Storage Mitra Tabanan'}
                  </span>
                  <span
                    className={[
                      'font-mono text-[12px] shrink-0',
                      csStatus.isSafe ? 'text-[#004E5E]' : 'text-[#AE2D3F]',
                    ].join(' ')}
                  >
                    {loading || !csSim
                      ? '...'
                      : `${formatTempWithSpace(csSim.current_temp_c)} · ${csStatus.roomLabel}`}
                  </span>
                </div>
                <div className="hidden md:flex items-center justify-between gap-3">
                  <span className="text-[#141A21]">Cuaca Bedugul</span>
                  <span className="font-mono text-[12px] text-[#44474B] shrink-0">
                    {loading || !weather
                      ? '...'
                      : `${formatTempWithSpace(weather.temperature_c)} · ${weather.humidity_percent}% RH`}
                  </span>
                </div>
              </div>
            </div>

            {/* Catatan kaki khusus Tablet (md sampai < lg) sesuai Figma 2187:75 */}
            <p className="hidden md:block lg:hidden mt-4 pt-3.5 border-t border-[#D8DCE2] text-[12px] text-[#44474B]">
              Data simulasi operasional
            </p>
          </aside>
          </FadeUp>
        </div>
      </div>
    </div>
  )
}
