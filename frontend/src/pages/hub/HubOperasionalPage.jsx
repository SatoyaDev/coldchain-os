import { useEffect, useMemo, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { useInbox } from '../../context/InboxContext'
import { useSuccessToast } from '../../context/SuccessToastContext'
import {
  dispatchRecommendation,
  getAiRecommendations,
  getBatches,
  getOperations,
  getOrders,
  updateOrderStatus,
} from '../../services/api'
import {
  formatWeight,
  formatWitaDate,
  formatWitaTime,
  getOrderAllocationSummary,
} from '../../utils/formatters'
import Button from '../../components/ui/Button'
import FadeUp from '../../components/ui/FadeUp'
import InfoTooltip from '../../components/ui/InfoTooltip'
import DispatchConfirmSheet from '../../components/hub/operasional/DispatchConfirmSheet'
import ReweighModal from '../../components/hub/operasional/ReweighModal'

const OPERATIONAL_TABS = [
  {
    id: 'SEDANG_DISIAPKAN',
    label: 'Produk yang Harus Disiapkan',
    mobileLabel: 'Harus Disiapkan',
  },
  {
    id: 'SIAP_DIKIRIM',
    label: 'Menunggu Dikirim',
    mobileLabel: 'Menunggu Dikirim',
  },
  {
    id: 'SEDANG_DIKIRIM',
    label: 'Sedang Dikirim',
    mobileLabel: 'Sedang Dikirim',
  },
  {
    id: 'SELESAI',
    label: 'Terselesaikan',
    mobileLabel: 'Terselesaikan',
  },
]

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
 * Format tanggal panjang WITA (mis. "21 Desember 2026").
 */
function formatLongWitaDate(dateStr) {
  if (!dateStr) {
    return '-'
  }
  const raw = String(dateStr).trim()
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00+08:00`)
    : new Date(raw)
  if (Number.isNaN(parsed.getTime())) {
    return formatWitaDate(dateStr)
  }
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Makassar',
  }).format(parsed)
}

/**
 * Mengembalikan label kategori/grade ringkas per batch item
 * (mis. "Premium A" untuk batch PREMIUM, "Flash Sale A" untuk FLASH_SALE, atau "Grade A").
 */
function getBatchGradeLabel(item, batchMap) {
  const batch = batchMap.get(item.batch_id)
  if (batch?.category === 'PREMIUM') {
    return `Premium ${item.grade}`
  }
  if (batch?.category === 'FLASH_SALE') {
    return `Flash Sale ${item.grade}`
  }
  return `Grade ${item.grade}`
}

/**
 * Checkbox bulat gelap (#0F172A) dengan ikon centang putih saat aktif (Berry Slate).
 */
function CircleCheckbox({ id, checked, disabled, onChange, ariaLabel }) {
  return (
    <label
      htmlFor={id}
      className={[
        'relative inline-flex items-center justify-center shrink-0',
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
      ].join(' ')}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        aria-label={ariaLabel}
        className="peer sr-only"
      />
      <span
        className={[
          'w-5 h-5 rounded-full border flex items-center justify-center transition-colors',
          'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#004E5E]',
          checked
            ? 'border-[#0F172A] bg-[#0F172A] text-white'
            : 'border-[#CBD5E1] bg-white text-transparent hover:border-[#94A3B8]',
        ].join(' ')}
      >
        <Check className="w-3 h-3 stroke-[3]" />
      </span>
    </label>
  )
}

/**
 * Halaman Pengelola Hub – Pesanan & Operasional (`/hub/operasional`, Berry Slate).
 */
export default function HubOperasionalPage() {
  const {
    operations: contextOperations,
    recommendations: contextRecommendations,
    orders: contextOrders,
    batches: contextBatches,
    loading: contextLoading,
    refreshTrigger,
    triggerRefresh,
    showToast,
    handleApiError,
  } = useAppData()
  const { showSuccessToast } = useSuccessToast()
  const { pushActivity } = useInbox()

  const [operations, setOperations] = useState(contextOperations || [])
  const [recommendations, setRecommendations] = useState(
    contextRecommendations || []
  )
  const [orders, setOrders] = useState(contextOrders || [])
  const [batches, setBatches] = useState(contextBatches || [])
  const [pageLoading, setPageLoading] = useState(true)

  const [activeTab, setActiveTab] = useState('SEDANG_DISIAPKAN')
  // Seleksi Tab 1 (default tidak tercentang)
  const [selectedReadyIds, setSelectedReadyIds] = useState({})
  // Override seleksi Tab 2 (default tercentang semua; key bernilai true berarti batal centang)
  const [unselectedDispatchIds, setUnselectedDispatchIds] = useState({})
  const [busyGroupId, setBusyGroupId] = useState(null)
  const [reweighTask, setReweighTask] = useState(null)
  const [dispatchConfirmGroup, setDispatchConfirmGroup] = useState(null)
  const [highlightedOrderId, setHighlightedOrderId] = useState(null)
  const highlightTimerRef = useRef(null)

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current)
      }
    }
  }, [])

  const handleReweighSaved = async (savedMeta) => {
    await triggerRefresh()
    if (savedMeta?.orderId) {
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current)
      }
      setHighlightedOrderId(savedMeta.orderId)
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedOrderId(null)
      }, 2200)
    }
  }

  useEffect(() => {
    let cancelled = false

    async function loadOperationsData() {
      try {
        const [opsData, recData, orderData, batchData] = await Promise.all([
          getOperations(),
          getAiRecommendations(),
          getOrders(),
          getBatches(),
        ])
        if (cancelled) {
          return
        }
        setOperations(Array.isArray(opsData) ? opsData : [])
        setRecommendations(Array.isArray(recData) ? recData : [])
        setOrders(Array.isArray(orderData) ? orderData : [])
        setBatches(Array.isArray(batchData) ? batchData : [])
      } catch (error) {
        if (!cancelled) {
          handleApiError(error, 'Gagal memuat data operasional pesanan.')
        }
      } finally {
        if (!cancelled) {
          setPageLoading(false)
        }
      }
    }

    loadOperationsData()
    return () => {
      cancelled = true
    }
  }, [handleApiError, refreshTrigger])

  const orderMap = useMemo(() => {
    const map = new Map()
    orders.forEach((order) => {
      map.set(order.order_id, order)
    })
    return map
  }, [orders])

  const orderTypeMap = useMemo(() => {
    const map = new Map()
    orders.forEach((order) => {
      map.set(order.order_id, order.order_type)
    })
    return map
  }, [orders])

  // Kecualikan pesanan DIBATALKAN dan MENUNGGU_NEGOSIASI dari seluruh sub-menu Operasional
  const operationalTasks = useMemo(
    () =>
      operations.filter((task) => {
        if (
          ![
            'SEDANG_DISIAPKAN',
            'SIAP_DIKIRIM',
            'SEDANG_DIKIRIM',
            'SELESAI',
          ].includes(task?.delivery_status)
        ) {
          return false
        }
        const matchedOrder = orderMap.get(task.order_id)
        if (matchedOrder?.delivery_status === 'DIBATALKAN') {
          return false
        }
        return true
      }),
    [operations, orderMap]
  )

  const batchMap = useMemo(() => {
    const map = new Map()
    batches.forEach((batch) => {
      map.set(batch.batch_id, batch)
    })
    return map
  }, [batches])

  const recMap = useMemo(() => {
    const map = new Map()
    recommendations.forEach((rec) => {
      map.set(rec.recommendation_id, rec)
    })
    return map
  }, [recommendations])

  const countsByTab = useMemo(() => {
    const counts = {
      SEDANG_DISIAPKAN: 0,
      SIAP_DIKIRIM: 0,
      SEDANG_DIKIRIM: 0,
      SELESAI: 0,
    }
    operationalTasks.forEach((task) => {
      if (Object.prototype.hasOwnProperty.call(counts, task.delivery_status)) {
        counts[task.delivery_status] += 1
      }
    })
    return counts
  }, [operationalTasks])

  const activeTasks = useMemo(
    () => operationalTasks.filter((task) => task.delivery_status === activeTab),
    [operationalTasks, activeTab]
  )

  // Kelompokkan tugas berdasarkan trip_recommendation_id
  const groupedTrips = useMemo(() => {
    const groupMap = new Map()
    activeTasks.forEach((task) => {
      const tripId = task.trip_recommendation_id
      if (!groupMap.has(tripId)) {
        groupMap.set(tripId, {
          trip_recommendation_id: tripId,
          trip_status: task.trip_status,
          trip_date: task.trip_date,
          tasks: [],
        })
      }
      groupMap.get(tripId).tasks.push(task)
    })
    return Array.from(groupMap.values())
  }, [activeTasks])

  const toggleReadySelection = (orderId) => {
    setSelectedReadyIds((prev) => ({
      ...prev,
      [orderId]: !prev[orderId],
    }))
  }

  const toggleDispatchSelection = (orderId) => {
    setUnselectedDispatchIds((prev) => ({
      ...prev,
      [orderId]: !prev[orderId],
    }))
  }

  const handleMarkGroupReady = async (group) => {
    const targetOrderIds = group.tasks
      .map((t) => t.order_id)
      .filter((id) => Boolean(selectedReadyIds[id]))

    if (targetOrderIds.length === 0) {
      return
    }

    setBusyGroupId(`ready-${group.trip_recommendation_id}`)
    let successCount = 0
    try {
      for (const orderId of targetOrderIds) {
        await updateOrderStatus(orderId, 'SIAP_DIKIRIM')
        successCount += 1
      }

      setSelectedReadyIds((prev) => {
        const next = { ...prev }
        targetOrderIds.forEach((id) => {
          delete next[id]
        })
        return next
      })
      setUnselectedDispatchIds((prev) => {
        const next = { ...prev }
        targetOrderIds.forEach((id) => {
          delete next[id]
        })
        return next
      })

      await triggerRefresh()
      showSuccessToast({
        title: 'Status Pesanan Diperbarui',
        description:
          successCount === 1
            ? `Pesanan ${targetOrderIds[0]} telah ditandai siap dikirim.`
            : `${successCount} pesanan telah ditandai siap dikirim.`,
        details: [
          {
            label: 'Rencana',
            value: group.trip_recommendation_id,
            mono: true,
          },
          {
            label: 'Pesanan siap dikirim',
            value:
              successCount === 1
                ? targetOrderIds[0]
                : `${successCount} pesanan`,
            mono: successCount === 1,
            accent: successCount > 1,
            divider: true,
          },
        ],
      })
      pushActivity({
        role: 'hub',
        type: 'order',
        categoryLabel: 'Siap Dikirim',
        title:
          successCount === 1
            ? `Pesanan ${targetOrderIds[0]} ditandai siap dikirim`
            : `${successCount} pesanan ditandai siap dikirim`,
        message: `Rencana ${group.trip_recommendation_id} siap diberangkatkan setelah seluruh muatan hub siap.`,
        route: '/hub/operasional',
      })
    } catch (error) {
      if (successCount > 0) {
        await triggerRefresh()
      }
      handleApiError(error)
    } finally {
      setBusyGroupId(null)
    }
  }

  const handleDispatchGroup = async (group) => {
    const tripRecommendationId = group.trip_recommendation_id
    setBusyGroupId(`dispatch-${tripRecommendationId}`)
    try {
      const dispatchedRec = await dispatchRecommendation(tripRecommendationId)
      if (dispatchedRec?.recommendation_id) {
        setRecommendations((prev) =>
          prev.map((rec) =>
            rec.recommendation_id === dispatchedRec.recommendation_id
              ? dispatchedRec
              : rec
          )
        )
      }
      setUnselectedDispatchIds((prev) => {
        const next = { ...prev }
        group.tasks.forEach((task) => {
          delete next[task.order_id]
        })
        return next
      })
      await triggerRefresh()
      setDispatchConfirmGroup(null)
      setActiveTab('SEDANG_DIKIRIM')
      const returnEtaClock = dispatchedRec?.estimated_return_time
        ? `${formatClockDot(dispatchedRec.estimated_return_time)} WITA`
        : null
      const dispatchDetails = [
        { label: 'Kode rencana', value: tripRecommendationId, mono: true },
        {
          label: 'Status pesanan',
          value: 'Sedang Dikirim',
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
          'Armada mulai berjalan dan status pesanan sudah diperbarui menjadi Sedang Dikirim.',
        details: dispatchDetails,
      })
      pushActivity({
        role: 'hub',
        type: 'plan',
        categoryLabel: 'Keberangkatan',
        title: `Armada ${tripRecommendationId} diberangkatkan`,
        message: returnEtaClock
          ? `Pengiriman berjalan. Perkiraan kembali pukul ${returnEtaClock}.`
          : 'Armada mulai berjalan dan pesanan berstatus Sedang Dikirim.',
        route: '/hub/operasional',
      })
      return true
    } catch (error) {
      handleApiError(error)
      return false
    } finally {
      setBusyGroupId(null)
    }
  }

  const handleConfirmDispatchSheet = async () => {
    if (!dispatchConfirmGroup) {
      return
    }
    const succeeded = await handleDispatchGroup(dispatchConfirmGroup)
    if (succeeded) {
      setDispatchConfirmGroup(null)
    }
  }

  const getGroupHeaderBadge = (group) => {
    const rec = recMap.get(group.trip_recommendation_id)
    if (activeTab === 'SEDANG_DIKIRIM') {
      const effectiveTripStatus = group.trip_status || rec?.status
      if (effectiveTripStatus === 'SELESAI') {
        return 'Truk kembali'
      }
      return 'Dalam Perjalanan'
    }
    if (activeTab === 'SELESAI') {
      return null
    }
    const departLabel = formatClockDot(rec?.dispatched_at || rec?.departure_time)
    return `Berangkat ${departLabel}`
  }

  const isLoading = pageLoading && contextLoading && operations.length === 0

  const renderOrderRow = (task) => {
    const orderType = orderTypeMap.get(task.order_id)
    const batchItems = Array.isArray(task.batch_items) ? task.batch_items : []
    const showCheckbox =
      activeTab === 'SEDANG_DISIAPKAN' || activeTab === 'SIAP_DIKIRIM'
    const isChecked =
      activeTab === 'SEDANG_DISIAPKAN'
        ? Boolean(selectedReadyIds[task.order_id])
        : !unselectedDispatchIds[task.order_id]
    const isArrived =
      task.arrived_at !== null && task.arrived_at !== undefined
    const uniqueLocations = new Set(
      batchItems.map((item) => item.current_location).filter(Boolean)
    )
    const isMixedLocationOrder = uniqueLocations.size > 1
    const showSource =
      isMixedLocationOrder ||
      activeTab === 'SEDANG_DISIAPKAN' ||
      activeTab === 'SIAP_DIKIRIM'

    const isHighlighted = highlightedOrderId === task.order_id

    return (
      <div
        key={`${activeTab}-${task.order_id}`}
        className={[
          'py-4 first:pt-1 last:pb-1 flex items-start md:items-center gap-3.5 transition-colors rounded-lg',
          isHighlighted ? 'tb-row-highlight px-2 -mx-2' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {/* Checkbox bulat gelap (Tab 1 & Tab 2) */}
        {showCheckbox ? (
          <div className="pt-0.5 md:pt-0 shrink-0">
            <CircleCheckbox
              id={`select-${activeTab}-${task.order_id}`}
              checked={isChecked}
              disabled={Boolean(busyGroupId)}
              onChange={() =>
                activeTab === 'SEDANG_DISIAPKAN'
                  ? toggleReadySelection(task.order_id)
                  : toggleDispatchSelection(task.order_id)
              }
              ariaLabel={`Pilih pesanan ${task.order_id}`}
            />
          </div>
        ) : null}

        {/* 4 Kolom Horizontal (Tablet & Desktop, Figma 2187:1588) */}
        <div className="flex-1 min-w-0 grid grid-cols-1 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1.25fr)_auto] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(150px,auto)] gap-3 md:gap-4 lg:gap-5 items-start md:items-center">
          {/* Kolom 1: Order ID · Tipe Pesanan + Batch & sumber */}
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-sm font-bold text-[#141A21] break-words">
                <span className="font-mono break-all">{task.order_id}</span>
                {orderType ? ` · ${orderType}` : ''}
              </p>
              {isMixedLocationOrder ? (
                <span className="inline-flex items-center rounded-md bg-[#E0F4F8] px-2 py-0.5 text-[10.5px] font-semibold text-[#004E5E] whitespace-nowrap">
                  Campuran{task.delivery_leg === 'RETURN' ? ' · Leg Pulang' : ''}
                </span>
              ) : null}
            </div>
            <div className="space-y-0.5">
              {batchItems.map((item) => {
                const sourceLabel =
                  item.current_location === 'COLD_STORAGE'
                    ? 'Cold Storage'
                    : item.current_location === 'HUB'
                      ? 'Hub'
                      : item.current_location || 'Hub'
                return (
                  <p
                    key={`${task.order_id}-${item.trip_stop_cargo_id}-${item.batch_id}`}
                    className="font-mono text-xs text-[#44474B] break-words"
                  >
                    {item.batch_id}
                    {showSource ? ` · ${sourceLabel}` : ''}
                  </p>
                )
              })}
              {(() => {
                const matchedOrder = orderMap.get(task.order_id)
                const allocSummary = matchedOrder
                  ? getOrderAllocationSummary(matchedOrder)
                  : null
                if (!allocSummary?.isPartialPreOrder) {
                  return null
                }
                return (
                  <p className="text-[11px] font-medium text-[#004E5E]">
                    Alokasi pre-order:{' '}
                    <span className="font-mono">
                      {formatWeight(allocSummary.allocatedKg)}
                    </span>{' '}
                    teralokasi dari{' '}
                    <span className="font-mono">
                      {formatWeight(allocSummary.billableKg)}
                    </span>{' '}
                    (
                    <span className="font-mono">
                      {formatWeight(allocSummary.waitingBackfillKg)}
                    </span>{' '}
                    menunggu stok)
                  </p>
                )
              })()}
            </div>
          </div>

          {/* Kolom 2: Asal lokasi & bobot/grade */}
          <div className="space-y-1.5 min-w-0">
            {batchItems.map((item) => {
              const hasActual =
                item.actual_kg !== null && item.actual_kg !== undefined
              const displayKg = hasActual ? item.actual_kg : item.expected_kg
              const shrinkageDiff =
                item.is_reweighed &&
                hasActual &&
                item.actual_kg !== item.expected_kg
                  ? Math.round((item.expected_kg - item.actual_kg) * 100) / 100
                  : 0
              const gradeLabel = getBatchGradeLabel(item, batchMap)

              return (
                <div
                  key={`loc-${task.order_id}-${item.trip_stop_cargo_id}-${item.batch_id}`}
                  className="space-y-0.5"
                >
                  <p className="text-sm text-[#141A21]">
                    {item.location_detail}
                  </p>
                  <p className="text-xs text-[#44474B]">
                    <span className="font-mono">{formatWeight(displayKg)}</span>{' '}
                    {gradeLabel}
                    {item.is_reweighed
                      ? shrinkageDiff > 0
                        ? ` · aktual (susut ${formatWeight(shrinkageDiff)})`
                        : ' · berat aktual'
                      : ''}
                  </p>
                </div>
              )
            })}
          </div>

          {/* Kolom 3: Tujuan pembeli & waktu */}
          <div className="space-y-0.5 min-w-0">
            <p className="text-sm text-[#141A21]">
              {task.destination_name} → {task.recipient_name}
            </p>
            <p className="font-mono text-xs text-[#44474B]">
              {activeTab === 'SEDANG_DIKIRIM'
                ? isArrived
                  ? `Tiba ${formatClockDot(task.arrived_at)}`
                  : `ETA ${formatClockDot(task.eta)}`
                : activeTab === 'SELESAI'
                  ? `Diterima ${
                      task.received_at ? formatClockDot(task.received_at) : '—'
                    }`
                  : `ETA ${formatClockDot(task.eta)}`}
            </p>
          </div>

          {/* Kolom 4: Aksi Timbang Ulang (Tab 1) / Teks Status Deep Teal (Tab 2–4) */}
          <div className="flex items-center justify-start md:justify-end">
            {activeTab === 'SEDANG_DISIAPKAN' ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={Boolean(busyGroupId) || batchItems.length === 0}
                onClick={() => setReweighTask(task)}
                className="rounded-xl px-4 py-2 text-xs font-semibold border-[#CBD5E1] text-[#141A21] whitespace-nowrap"
              >
                Timbang Ulang
              </Button>
            ) : null}

            {activeTab === 'SIAP_DIKIRIM' ? (
              <span className="text-xs font-semibold text-[#004E5E] whitespace-nowrap">
                Siap dikirim
              </span>
            ) : null}

            {activeTab === 'SEDANG_DIKIRIM' ? (
              <span className="text-xs font-semibold text-[#004E5E] md:text-right">
                {isArrived
                  ? 'Telah tiba, menunggu konfirmasi pembeli'
                  : 'Dalam perjalanan'}
              </span>
            ) : null}

            {activeTab === 'SELESAI' ? (
              <span className="text-xs font-semibold text-[#004E5E] whitespace-nowrap">
                Selesai
              </span>
            ) : null}
          </div>
        </div>
      </div>
    )
  }

  const renderMobileOrderCard = (task) => {
    const orderType = orderTypeMap.get(task.order_id)
    const batchItems = Array.isArray(task.batch_items) ? task.batch_items : []
    const showCheckbox =
      activeTab === 'SEDANG_DISIAPKAN' || activeTab === 'SIAP_DIKIRIM'
    const isChecked =
      activeTab === 'SEDANG_DISIAPKAN'
        ? Boolean(selectedReadyIds[task.order_id])
        : !unselectedDispatchIds[task.order_id]
    const isArrived =
      task.arrived_at !== null && task.arrived_at !== undefined
    const uniqueLocations = new Set(
      batchItems.map((item) => item.current_location).filter(Boolean)
    )
    const isMixedLocationOrder = uniqueLocations.size > 1
    const showSource =
      isMixedLocationOrder ||
      activeTab === 'SEDANG_DISIAPKAN' ||
      activeTab === 'SIAP_DIKIRIM'
    const matchedOrder = orderMap.get(task.order_id)
    const allocSummary = matchedOrder
      ? getOrderAllocationSummary(matchedOrder)
      : null

    const destinationTimeText =
      activeTab === 'SEDANG_DIKIRIM'
        ? isArrived
          ? `Tiba ${formatClockDot(task.arrived_at)}`
          : `ETA ${formatClockDot(task.eta)}`
        : activeTab === 'SELESAI'
          ? task.received_at
            ? formatClockDot(task.received_at)
            : '—'
          : activeTab === 'SIAP_DIKIRIM'
            ? `ETA ${formatClockDot(task.eta)}`
            : null

    const isHighlighted = highlightedOrderId === task.order_id

    return (
      <article
        key={`mob-${activeTab}-${task.order_id}`}
        className={[
          'rounded-xl border border-[#D8DCE2] bg-white p-3.5 space-y-2.5 transition-colors',
          isHighlighted ? 'tb-row-highlight border-[var(--teal)]/45' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {/* Baris 1: Checkbox (Tab 1-2) + ID Pesanan Lengkap & Tipe | Status / ETA kanan */}
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            {showCheckbox ? (
              <div className="pt-0.5 shrink-0">
                <CircleCheckbox
                  id={`mob-select-${activeTab}-${task.order_id}`}
                  checked={isChecked}
                  disabled={Boolean(busyGroupId)}
                  onChange={() =>
                    activeTab === 'SEDANG_DISIAPKAN'
                      ? toggleReadySelection(task.order_id)
                      : toggleDispatchSelection(task.order_id)
                  }
                  ariaLabel={`Pilih pesanan ${task.order_id}`}
                />
              </div>
            ) : null}

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="text-[13.5px] font-bold text-[#141A21] leading-snug break-words">
                  <span className="font-mono break-all">{task.order_id}</span>
                  {orderType ? ` · ${orderType}` : ''}
                </p>
                {isMixedLocationOrder ? (
                  <span className="inline-flex items-center rounded-md bg-[#E0F4F8] px-2 py-0.5 text-[10.5px] font-semibold text-[#004E5E] whitespace-nowrap">
                    Campuran
                    {task.delivery_leg === 'RETURN' ? ' · Leg Pulang' : ''}
                  </span>
                ) : null}
              </div>

              {activeTab === 'SEDANG_DIKIRIM' ? (
                <p className="text-xs font-semibold text-[#004E5E]">
                  {isArrived
                    ? 'Telah tiba, menunggu konfirmasi pembeli'
                    : 'Dalam perjalanan'}
                </p>
              ) : null}
            </div>
          </div>

          {activeTab === 'SEDANG_DISIAPKAN' ? (
            <span className="font-mono text-xs text-[#44474B] shrink-0 whitespace-nowrap pt-0.5">
              ETA {formatClockDot(task.eta)}
            </span>
          ) : null}

          {activeTab === 'SIAP_DIKIRIM' ? (
            <span className="text-xs font-semibold text-[#004E5E] shrink-0 whitespace-nowrap pt-0.5">
              Siap dikirim
            </span>
          ) : null}

          {activeTab === 'SELESAI' ? (
            <span className="text-xs font-semibold text-[#004E5E] shrink-0 whitespace-nowrap pt-0.5">
              Selesai
            </span>
          ) : null}
        </div>

        {/* Rincian Batch, Lokasi Asal, Berat & Tujuan */}
        <div
          className={[
            'space-y-1.5',
            showCheckbox ? 'pl-7' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {batchItems.map((item) => {
            const sourceLabel =
              item.current_location === 'COLD_STORAGE'
                ? 'Cold Storage'
                : item.current_location === 'HUB'
                  ? 'Hub'
                  : item.current_location || 'Hub'
            const hasActual =
              item.actual_kg !== null && item.actual_kg !== undefined
            const displayKg = hasActual ? item.actual_kg : item.expected_kg
            const shrinkageDiff =
              item.is_reweighed &&
              hasActual &&
              item.actual_kg !== item.expected_kg
                ? Math.round((item.expected_kg - item.actual_kg) * 100) / 100
                : 0
            const gradeLabel = getBatchGradeLabel(item, batchMap)

            return (
              <div
                key={`mob-item-${task.order_id}-${item.trip_stop_cargo_id}-${item.batch_id}`}
                className="space-y-0.5"
              >
                <p className="font-mono text-[11.5px] font-semibold text-[#44474B]">
                  {item.batch_id}
                  {showSource ? ` · ${sourceLabel}` : ''}
                </p>
                <p className="text-xs text-[#141A21] leading-snug">
                  {item.location_detail} ·{' '}
                  <span className="font-mono">{formatWeight(displayKg)}</span>{' '}
                  {gradeLabel}
                  {item.is_reweighed
                    ? shrinkageDiff > 0
                      ? ` · aktual (susut ${formatWeight(shrinkageDiff)})`
                      : ' · berat aktual'
                    : ''}
                </p>
              </div>
            )
          })}

          {allocSummary?.isPartialPreOrder ? (
            <p className="text-[11px] font-medium text-[#004E5E]">
              Alokasi pre-order:{' '}
              <span className="font-mono">
                {formatWeight(allocSummary.allocatedKg)}
              </span>{' '}
              teralokasi dari{' '}
              <span className="font-mono">
                {formatWeight(allocSummary.billableKg)}
              </span>{' '}
              (
              <span className="font-mono">
                {formatWeight(allocSummary.waitingBackfillKg)}
              </span>{' '}
              menunggu stok)
            </p>
          ) : null}

          <p className="text-xs text-[#44474B] leading-snug">
            {task.destination_name} → {task.recipient_name}
            {destinationTimeText ? (
              <>
                {' '}
                · <span className="font-mono">{destinationTimeText}</span>
              </>
            ) : null}
          </p>
        </div>

        {/* Tombol Timbang Ulang Lebar Penuh khusus Tab 1 Mobile (Figma 2128:1876) */}
        {activeTab === 'SEDANG_DISIAPKAN' ? (
          <Button
            variant="secondary"
            size="sm"
            fullWidth
            disabled={Boolean(busyGroupId) || batchItems.length === 0}
            onClick={() => setReweighTask(task)}
            className="rounded-xl py-2.5 text-xs font-semibold border-[#CBD5E1] text-[#141A21]"
          >
            Timbang Ulang
          </Button>
        ) : null}
      </article>
    )
  }

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Header Halaman */}
      <FadeUp>
        <header className="flex items-center gap-2">
          <h1 className="font-display font-bold text-[26px] md:text-[30px] lg:text-[34px] leading-[1.15] md:leading-[1.1] tracking-[-0.01em] text-[#141A21]">
            Pesanan &amp; Operasional
          </h1>
          <InfoTooltip
            title="Alur Operasional Pesanan"
            content="Siapkan pesanan dan lakukan timbang ulang (koreksi susut tanpa top-up), tandai Siap Dikirim, lalu berangkatkan truk. Status Terselesaikan hanya berubah setelah pembeli menekan Konfirmasi Diterima."
          />
        </header>
      </FadeUp>

      {/* Bar 4 Tab Pil Horizontal Scrollable khusus Mobile (< md) sesuai Figma 2128:1876 */}
      <FadeUp delay={40}>
      <div
        role="tablist"
        aria-label="Sub-menu operasional pesanan mobile"
        className="md:hidden flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
      >
        {OPERATIONAL_TABS.map((tab) => {
          const isActive = activeTab === tab.id
          const count = countsByTab[tab.id] || 0
          return (
            <button
              key={`mob-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={[
                'rounded-xl border px-3.5 py-2.5 text-xs whitespace-nowrap shrink-0 transition-colors',
                isActive
                  ? 'bg-[#FDF2F4] border-[#AE2D3F]/45 text-[#680018] font-semibold'
                  : 'bg-white border-[#D8DCE2] text-[#44474B] font-medium hover:bg-[#F8FAFC]',
              ].join(' ')}
            >
              {tab.mobileLabel} ({count})
            </button>
          )
        })}
      </div>

      {/* Bar 4 Tab Menyatu untuk Tablet & Desktop (>= md) */}
      <div
        role="tablist"
        aria-label="Sub-menu operasional pesanan"
        className="hidden md:grid bg-white rounded-xl border border-[#E2E8F0] overflow-hidden md:grid-cols-4 divide-x divide-y-0 divide-[#E2E8F0]"
      >
        {OPERATIONAL_TABS.map((tab) => {
          const isActive = activeTab === tab.id
          const count = countsByTab[tab.id] || 0
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={[
                'px-3 sm:px-4 py-3.5 text-xs sm:text-sm text-center transition-colors border-b-2',
                isActive
                  ? 'bg-[#FDF2F4] text-[#0F172A] font-semibold border-b-[#AE2D3F]'
                  : 'bg-white text-[#44474B] font-medium hover:bg-[#F8FAFC] border-b-transparent',
              ].join(' ')}
            >
              {tab.label} ({count})
            </button>
          )
        })}
      </div>
      </FadeUp>

      {/* Konten Tab */}
      <FadeUp delay={80}>
      {isLoading ? (
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 text-sm text-[#44474B]">
          Memuat daftar operasional pesanan...
        </div>
      ) : groupedTrips.length === 0 ? (
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 md:p-6 space-y-3">
          <div className="space-y-1">
            <h2 className="font-display font-semibold text-lg text-[#141A21]">
              {operationalTasks.length === 0
                ? 'Belum ada rencana pengiriman yang disetujui'
                : 'Tidak ada pesanan pada tab ini'}
            </h2>
            <p className="text-sm text-[#44474B] leading-relaxed">
              {operationalTasks.length === 0
                ? 'Pesanan baru muncul di menu Operasional setelah rencana pengiriman disetujui. Buka halaman Rencana untuk meninjau dan menyetujui draf rencana dari AI.'
                : activeTab === 'SEDANG_DISIAPKAN'
                  ? 'Semua pesanan pada rencana aktif sudah disiapkan atau sedang dikirim.'
                  : activeTab === 'SIAP_DIKIRIM'
                    ? 'Belum ada pesanan berstatus Siap Dikirim. Centang pesanan pada tab Produk yang Harus Disiapkan terlebih dahulu.'
                    : activeTab === 'SEDANG_DIKIRIM'
                      ? 'Belum ada pesanan yang sedang dikirim. Berangkatkan rencana yang sudah disetujui untuk memulai pengiriman.'
                      : 'Belum ada pesanan yang selesai dikonfirmasi pembeli.'}
            </p>
          </div>
          {operationalTasks.length === 0 ? (
            <div>
              <Button
                variant="primary"
                size="sm"
                to="/hub/rencana"
                className="rounded-xl px-4 py-2.5 text-xs font-semibold"
              >
                Buka Rencana Pengiriman
              </Button>
            </div>
          ) : null}
        </div>
      ) : activeTab === 'SELESAI' ? (
        /* Tab 4: Terselesaikan — satu kartu bersih "Pesanan Selesai" */
        <section
          aria-label="Pesanan Selesai"
          className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-6 space-y-4"
        >
          <div className="pb-3 border-b border-[#E2E8F0]">
            <h2 className="font-display font-semibold text-[18px] md:text-[20px] leading-snug text-[#141A21]">
              Pesanan Selesai
            </h2>
          </div>

          {/* Kartu Pesanan Inner Mobile (< md) */}
          <div className="md:hidden space-y-3">
            {activeTasks.map((task) => renderMobileOrderCard(task))}
          </div>

          {/* Baris Pesanan Tablet & Desktop (>= md) */}
          <div className="hidden md:block divide-y divide-[#E2E8F0]">
            {activeTasks.map((task) => renderOrderRow(task))}
          </div>

          <div className="rounded-xl bg-[#F0F9FF] border border-[#BAE6FD] px-4 py-3 text-xs sm:text-sm text-[#334155]">
            <span className="font-semibold text-[#141A21]">Info:</span> Pesanan
            selesai setelah pembeli menekan &quot;Konfirmasi Diterima&quot;.
          </div>
        </section>
      ) : (
        /* Tab 1–3: Daftar Kartu per Rencana Pengiriman */
        <div className="space-y-4 md:space-y-5">
          {groupedTrips.map((group) => {
            const checkedReadyCount = group.tasks.filter((task) =>
              Boolean(selectedReadyIds[task.order_id])
            ).length
            const checkedDispatchCount = group.tasks.filter(
              (task) => !unselectedDispatchIds[task.order_id]
            ).length
            const isGroupBusy =
              busyGroupId === `ready-${group.trip_recommendation_id}` ||
              busyGroupId === `dispatch-${group.trip_recommendation_id}`
            const headerBadge = getGroupHeaderBadge(group)

            return (
              <section
                key={group.trip_recommendation_id}
                aria-label={`Rencana ${group.trip_recommendation_id}`}
                className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-6 space-y-4"
              >
                {/* Header Kartu Grup */}
                <div className="flex items-start md:items-center justify-between gap-2.5 md:gap-3 pb-3 border-b border-[#E2E8F0]">
                  <h2 className="font-display font-semibold text-[18px] md:text-[20px] leading-snug text-[#141A21] min-w-0">
                    Rencana{' '}
                    <span className="font-mono text-[15.5px] md:text-[17px]">
                      {group.trip_recommendation_id}
                    </span>{' '}
                    · {formatLongWitaDate(group.trip_date)}
                  </h2>
                  {headerBadge ? (
                    <span className="inline-flex items-center rounded-lg border border-[#CBD5E1] bg-white px-2.5 md:px-3 py-1 text-[11.5px] md:text-xs font-medium text-[#141A21] shrink-0 whitespace-nowrap">
                      {headerBadge}
                    </span>
                  ) : null}
                </div>

                {/* Daftar Kartu Pesanan Inner Mobile (< md) */}
                <div className="md:hidden space-y-3">
                  {group.tasks.map((task) => renderMobileOrderCard(task))}
                </div>

                {/* Daftar Baris Pesanan Tablet & Desktop (>= md) */}
                <div className="hidden md:block divide-y divide-[#E2E8F0]">
                  {group.tasks.map((task) => renderOrderRow(task))}
                </div>

                {/* Footer Kartu sesuai Tab */}
                {activeTab === 'SEDANG_DISIAPKAN' ? (
                  <div className="pt-4 border-t border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-[#44474B] leading-relaxed">
                      Tandai siap hanya jika seluruh alokasi terpenuhi. Pesanan
                      bermuatan hub wajib Siap Dikirim sebelum tombol Berangkat
                      aktif.
                    </p>
                    <Button
                      variant="primary"
                      size="sm"
                      loading={
                        busyGroupId === `ready-${group.trip_recommendation_id}`
                      }
                      loadingText="Memperbarui..."
                      disabled={checkedReadyCount === 0 || isGroupBusy}
                      onClick={() => handleMarkGroupReady(group)}
                      className="w-full sm:w-auto shrink-0 rounded-xl px-5 py-2.5 text-xs font-semibold"
                    >
                      Pesanan Sudah Disiapkan ({checkedReadyCount})
                    </Button>
                  </div>
                ) : null}

                {activeTab === 'SIAP_DIKIRIM' ? (
                  <div className="pt-4 border-t border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-[#44474B] leading-relaxed">
                      Tekan setelah truk berangkat. Pesanan bermuatan hub pindah
                      ke Sedang Dikirim; pesanan dari cold storage menyusul saat
                      dimuat.
                    </p>
                    <Button
                      variant="primary"
                      size="sm"
                      loading={
                        busyGroupId ===
                        `dispatch-${group.trip_recommendation_id}`
                      }
                      loadingText="Memproses..."
                      disabled={
                        checkedDispatchCount === 0 ||
                        group.trip_status !== 'DISETUJUI' ||
                        isGroupBusy
                      }
                      onClick={() => {
                        if (window.innerWidth < 768) {
                          setDispatchConfirmGroup(group)
                        } else {
                          handleDispatchGroup(group)
                        }
                      }}
                      className="w-full sm:w-auto shrink-0 rounded-xl px-5 py-2.5 text-xs font-semibold"
                    >
                      Berangkatkan Truk
                    </Button>
                  </div>
                ) : null}

                {activeTab === 'SEDANG_DIKIRIM' ? (
                  <div className="rounded-xl bg-[#F0F9FF] border border-[#BAE6FD] px-4 py-3 text-xs sm:text-sm text-[#334155]">
                    <span className="font-semibold text-[#141A21]">Info:</span>{' '}
                    Pesanan menjadi Terselesaikan hanya setelah pembeli menekan
                    &quot;Konfirmasi Diterima&quot;. Pengelola tidak dapat
                    menyelesaikannya atas nama pembeli.
                  </div>
                ) : null}
              </section>
            )
          })}
        </div>
      )}
      </FadeUp>

      {/* Sheet/Modal Konfirmasi Keberangkatan Truk */}
      {dispatchConfirmGroup ? (
        <DispatchConfirmSheet
          group={dispatchConfirmGroup}
          loading={
            busyGroupId ===
            `dispatch-${dispatchConfirmGroup.trip_recommendation_id}`
          }
          onConfirm={handleConfirmDispatchSheet}
          onClose={() => setDispatchConfirmGroup(null)}
        />
      ) : null}

      {/* Modal Timbang Ulang */}
      {reweighTask ? (
        <ReweighModal
          task={reweighTask}
          batchMap={batchMap}
          onClose={() => setReweighTask(null)}
          onSaved={handleReweighSaved}
          showToast={showToast}
          handleApiError={handleApiError}
        />
      ) : null}
    </div>
  )
}
