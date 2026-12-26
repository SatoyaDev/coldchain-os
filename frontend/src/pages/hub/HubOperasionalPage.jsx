import { useEffect, useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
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
  formatWitaDateTime,
  formatWitaTime,
  getOrderAllocationSummary,
} from '../../utils/formatters'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import DispatchConfirmSheet from '../../components/hub/operasional/DispatchConfirmSheet'
import ReweighModal from '../../components/hub/operasional/ReweighModal'

const OPERATIONAL_TABS = [
  { id: 'SEDANG_DISIAPKAN', label: 'Produk yang Harus Disiapkan' },
  { id: 'SIAP_DIKIRIM', label: 'Menunggu Dikirim' },
  { id: 'SEDANG_DIKIRIM', label: 'Sedang Dikirim' },
  { id: 'SELESAI', label: 'Terselesaikan' },
]

const MOBILE_OPERATIONAL_TABS = [
  { id: 'SEDANG_DISIAPKAN', label: 'Harus Disiapkan' },
  { id: 'SIAP_DIKIRIM', label: 'Menunggu Dikirim' },
  { id: 'SEDANG_DIKIRIM', label: 'Sedang Dikirim' },
  { id: 'SELESAI', label: 'Terselesaikan' },
]

/**
 * Format jam WITA menjadi "HH.mm" sesuai wireframe.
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
 * Format tanggal panjang WITA (mis. "21 Desember 2026") sesuai header kartu wireframe.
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
 * Format tanggal ringkas WITA (mis. "21 Des") untuk subjudul mobile sesuai wireframe.
 */
function formatShortDayMonth(dateStr) {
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
    month: 'short',
    timeZone: 'Asia/Makassar',
  }).format(parsed)
}

/**
 * Format baris batch ringkas untuk kartu mobile:
 * - Tab 1 & 2: [batch_id] · [Hub / Cold Storage] · [kg] kg (+ penanda reweigh bila ada)
 * - Tab 3 & 4: [batch_id] · [kg] kg (+ penanda reweigh bila ada)
 */
function formatMobileBatchLine(item, includeSource) {
  const sourceLabel =
    item.current_location === 'COLD_STORAGE' ? 'Cold Storage' : 'Hub'
  const hasActual = item.actual_kg !== null && item.actual_kg !== undefined
  const displayKg = hasActual ? item.actual_kg : item.expected_kg
  const shrinkageDiff =
    item.is_reweighed && hasActual && item.actual_kg !== item.expected_kg
      ? Math.round((item.expected_kg - item.actual_kg) * 100) / 100
      : 0
  const reweighSuffix = item.is_reweighed
    ? shrinkageDiff > 0
      ? ` · aktual (susut ${formatWeight(shrinkageDiff)})`
      : ' · berat aktual'
    : ''

  if (includeSource) {
    return `${item.batch_id} · ${sourceLabel} · ${formatWeight(displayKg)}${reweighSuffix}`
  }
  return `${item.batch_id} · ${formatWeight(displayKg)}${reweighSuffix}`
}

/**
 * Mengembalikan label kategori/grade ringkas per batch item
 * (mis. "Premium A" untuk batch PREMIUM atau "Grade A" untuk lainnya).
 */
function getBatchGradeLabel(item, batchMap) {
  const batch = batchMap.get(item.batch_id)
  if (batch?.category === 'PREMIUM') {
    return `Premium ${item.grade}`
  }
  return `Grade ${item.grade}`
}

/**
 * Checkbox monokrom murni sesuai wireframe (kotak putih dengan centang gelap saat aktif).
 */
function MonochromeCheckbox({ id, checked, disabled, onChange, ariaLabel }) {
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
          'w-[18px] h-[18px] rounded-[4px] border flex items-center justify-center transition-colors',
          'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--text-primary)]',
          checked
            ? 'border-[var(--text-primary)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-transparent hover:border-[var(--border-dashed)]',
        ].join(' ')}
      >
        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
      </span>
    </label>
  )
}

/**
 * Halaman Pengelola Hub – Pesanan & Operasional (`/hub/operasional`).
 * Mengikuti 4 sub-menu operasional §5.7 dan 4 wireframe revisi Gelombang 3.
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
  const [selectedMobileTripId, setSelectedMobileTripId] = useState(null)
  const [dispatchConfirmGroup, setDispatchConfirmGroup] = useState(null)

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

  const activeMobileGroup = useMemo(() => {
    if (groupedTrips.length === 0) {
      return null
    }
    const matched = groupedTrips.find(
      (group) => group.trip_recommendation_id === selectedMobileTripId
    )
    return matched || groupedTrips[0]
  }, [groupedTrips, selectedMobileTripId])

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
      showToast(`${successCount} pesanan ditandai Siap Dikirim.`, 'success')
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
      await dispatchRecommendation(tripRecommendationId)
      setUnselectedDispatchIds((prev) => {
        const next = { ...prev }
        group.tasks.forEach((task) => {
          delete next[task.order_id]
        })
        return next
      })
      await triggerRefresh()
      setActiveTab('SEDANG_DIKIRIM')
      showToast(
        `Rencana ${tripRecommendationId} berhasil diberangkatkan.`,
        'success'
      )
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
      return 'DALAM PERJALANAN'
    }
    if (activeTab === 'SELESAI') {
      return 'SELESAI'
    }
    return `BERANGKAT ${formatClockDot(rec?.departure_time)}`
  }

  const isLoading = pageLoading && contextLoading && operations.length === 0

  const activeMobileRec = activeMobileGroup
    ? recMap.get(activeMobileGroup.trip_recommendation_id)
    : null
  const mobileCheckedReadyCount = activeMobileGroup
    ? activeMobileGroup.tasks.filter((task) =>
        Boolean(selectedReadyIds[task.order_id])
      ).length
    : 0
  const mobileCheckedDispatchCount = activeMobileGroup
    ? activeMobileGroup.tasks.filter(
        (task) => !unselectedDispatchIds[task.order_id]
      ).length
    : 0
  const isMobileGroupBusy = activeMobileGroup
    ? busyGroupId === `ready-${activeMobileGroup.trip_recommendation_id}` ||
      busyGroupId === `dispatch-${activeMobileGroup.trip_recommendation_id}`
    : false
  const hasMobileStickyCta =
    !isLoading &&
    Boolean(activeMobileGroup) &&
    (activeTab === 'SEDANG_DISIAPKAN' || activeTab === 'SIAP_DIKIRIM')

  const getMobileSectionHeading = (group) => {
    const count = group.tasks.length
    const dateLabel = formatShortDayMonth(group.trip_date)
    if (activeTab === 'SEDANG_DISIAPKAN') {
      return `Produk yang Harus Disiapkan (${count}) · Rencana ${group.trip_recommendation_id} · ${dateLabel}`
    }
    if (activeTab === 'SIAP_DIKIRIM') {
      return `Menunggu Dikirim (${count}) · Rencana ${group.trip_recommendation_id} · berangkat ${dateLabel} ${formatClockDot(activeMobileRec?.departure_time)}`
    }
    if (activeTab === 'SEDANG_DIKIRIM') {
      return `Sedang Dikirim (${count}) · Rencana ${group.trip_recommendation_id} · ${dateLabel}`
    }
    return `Terselesaikan (${count}) · Rencana ${group.trip_recommendation_id} · ${dateLabel}`
  }

  return (
    <>
      {/* ==================== TAMPILAN MOBILE (< md) ==================== */}
      <div
        className={[
          'md:hidden space-y-4',
          activeTab === 'SEDANG_DISIAPKAN' || activeTab === 'SIAP_DIKIRIM'
            ? 'pb-44'
            : 'pb-24',
        ].join(' ')}
      >
        {/* Header Halaman Ringkas Mobile */}
        <header className="space-y-0.5">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Pesanan &amp; Operasional
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Hub Stroberi Bedugul
          </p>
        </header>

        {/* 4 Tab Bersegmen Penuh (grid 4 kolom) */}
        <div
          role="tablist"
          aria-label="Sub-menu operasional pesanan mobile"
          className="grid grid-cols-4 gap-1.5"
        >
          {MOBILE_OPERATIONAL_TABS.map((tab) => {
            const isActive = activeTab === tab.id
            return (
              <button
                key={`mobile-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={[
                  'min-h-[52px] flex items-center justify-center rounded-xl border px-1.5 py-2 text-center text-xs leading-tight transition-colors',
                  isActive
                    ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)] font-bold text-[var(--text-primary)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] font-medium text-[var(--text-secondary)]',
                ].join(' ')}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        {/* Baris Pill Pemilih Rencana jika > 1 rencana pada tab aktif */}
        {!isLoading && groupedTrips.length > 1 ? (
          <div
            aria-label="Pilih rencana pengiriman"
            className="flex items-center gap-2 overflow-x-auto pb-1"
          >
            {groupedTrips.map((group) => {
              const isSelected =
                activeMobileGroup?.trip_recommendation_id ===
                group.trip_recommendation_id
              return (
                <button
                  key={`mobile-trip-pill-${group.trip_recommendation_id}`}
                  type="button"
                  onClick={() =>
                    setSelectedMobileTripId(group.trip_recommendation_id)
                  }
                  className={[
                    'shrink-0 whitespace-nowrap rounded-[var(--radius-pill)] border px-3 py-1.5 text-xs transition-colors',
                    isSelected
                      ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]',
                  ].join(' ')}
                >
                  {group.trip_recommendation_id} ·{' '}
                  {formatShortDayMonth(group.trip_date)} ({group.tasks.length})
                </button>
              )
            })}
          </div>
        ) : null}

        {/* Konten Tab Mobile */}
        {isLoading ? (
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-sm text-[var(--text-secondary)]">
            Memuat daftar operasional pesanan...
          </div>
        ) : !activeMobileGroup ? (
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                {operationalTasks.length === 0
                  ? 'Belum ada rencana pengiriman yang disetujui'
                  : 'Tidak ada pesanan pada tab ini'}
              </h2>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {operationalTasks.length === 0
                  ? 'Pesanan muncul di menu Operasional setelah rencana pengiriman disetujui. Buka halaman Rencana untuk meninjau draf AI.'
                  : activeTab === 'SEDANG_DISIAPKAN'
                    ? 'Semua pesanan pada rencana aktif sudah disiapkan atau sedang dikirim.'
                    : activeTab === 'SIAP_DIKIRIM'
                      ? 'Belum ada pesanan berstatus Siap Dikirim. Centang pesanan pada tab Harus Disiapkan terlebih dahulu.'
                      : activeTab === 'SEDANG_DIKIRIM'
                        ? 'Belum ada pesanan yang sedang dikirim. Berangkatkan rencana yang sudah disetujui untuk memulai pengiriman.'
                        : 'Belum ada pesanan yang selesai dikonfirmasi pembeli.'}
              </p>
            </div>
            {operationalTasks.length === 0 ? (
              <Button
                variant="primary"
                size="sm"
                to="/hub/rencana"
                className="rounded-xl"
              >
                Buka Rencana Pengiriman
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3">
            {/* Subjudul Bold Rencana */}
            <h2 className="text-sm font-bold leading-snug text-[var(--text-primary)]">
              {getMobileSectionHeading(activeMobileGroup)}
            </h2>

            {/* Daftar Kartu Pesanan Vertikal */}
            <div className="space-y-3">
              {activeMobileGroup.tasks.map((task) => {
                const orderType = orderTypeMap.get(task.order_id)
                const batchItems = Array.isArray(task.batch_items)
                  ? task.batch_items
                  : []
                const showCheckbox =
                  activeTab === 'SEDANG_DISIAPKAN' ||
                  activeTab === 'SIAP_DIKIRIM'
                const isChecked =
                  activeTab === 'SEDANG_DISIAPKAN'
                    ? Boolean(selectedReadyIds[task.order_id])
                    : !unselectedDispatchIds[task.order_id]
                const isArrived =
                  task.arrived_at !== null && task.arrived_at !== undefined
                const includeSource =
                  activeTab === 'SEDANG_DISIAPKAN' ||
                  activeTab === 'SIAP_DIKIRIM'

                return (
                  <article
                    key={`mobile-card-${activeTab}-${task.order_id}`}
                    className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
                  >
                    {/* Baris 1: Checkbox (Tab 1 & 2) + Order ID + Pill Order Type */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {showCheckbox ? (
                          <MonochromeCheckbox
                            id={`select-mobile-${activeTab}-${task.order_id}`}
                            checked={isChecked}
                            disabled={Boolean(busyGroupId)}
                            onChange={() =>
                              activeTab === 'SEDANG_DISIAPKAN'
                                ? toggleReadySelection(task.order_id)
                                : toggleDispatchSelection(task.order_id)
                            }
                            ariaLabel={`Pilih pesanan ${task.order_id}`}
                          />
                        ) : null}
                        <p className="text-base font-bold text-[var(--text-primary)] truncate">
                          {task.order_id}
                        </p>
                      </div>

                      {orderType ? (
                        <Badge
                          variant="outline"
                          uppercase
                          className="bg-[var(--badge-bg)] text-[11px] font-bold text-[var(--text-primary)] px-3 py-1 shrink-0"
                        >
                          {orderType}
                        </Badge>
                      ) : null}
                    </div>

                    {/* Baris 2: Info Batch + Sumber (Tab 1 & 2) + Berat */}
                    <div className="mt-1.5 space-y-0.5">
                      {batchItems.map((item) => (
                        <p
                          key={`mobile-batch-${task.order_id}-${item.trip_stop_cargo_id}-${item.batch_id}`}
                          className="text-xs text-[var(--text-secondary)]"
                        >
                          {formatMobileBatchLine(item, includeSource)}
                        </p>
                      ))}
                      {(() => {
                        const matchedOrder = orderMap.get(task.order_id)
                        const allocSummary = matchedOrder
                          ? getOrderAllocationSummary(matchedOrder)
                          : null
                        if (!allocSummary?.isPartialPreOrder) {
                          return null
                        }
                        return (
                          <p className="text-[11px] font-medium text-[var(--text-primary)]">
                            Alokasi pre-order:{' '}
                            {formatWeight(allocSummary.allocatedKg)} teralokasi
                            dari {formatWeight(allocSummary.billableKg)} (
                            {formatWeight(allocSummary.waitingBackfillKg)}{' '}
                            menunggu stok)
                          </p>
                        )
                      })()}
                    </div>

                    {/* Baris 3: Tujuan -> Penerima */}
                    <p className="mt-1 text-sm text-[var(--text-primary)]">
                      {task.destination_name} → {task.recipient_name}
                    </p>

                    {/* Baris 4: ETA / Tiba / Diterima */}
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      {activeTab === 'SEDANG_DIKIRIM'
                        ? isArrived
                          ? `Tiba ${formatClockDot(task.arrived_at)}`
                          : `ETA ${formatClockDot(task.eta)}`
                        : activeTab === 'SELESAI'
                          ? `Diterima ${
                              task.received_at
                                ? formatWitaDateTime(task.received_at)
                                : '—'
                            }`
                          : `ETA ${formatClockDot(task.eta)}`}
                    </p>

                    {/* Baris 5: Tombol Timbang Ulang (Tab 1) atau Pill Status (Tab 2–4) */}
                    {activeTab === 'SEDANG_DISIAPKAN' ? (
                      <div className="mt-3 flex justify-end">
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={
                            Boolean(busyGroupId) || batchItems.length === 0
                          }
                          onClick={() => setReweighTask(task)}
                          className="rounded-xl px-5 py-2 text-sm font-semibold"
                        >
                          Timbang Ulang
                        </Button>
                      </div>
                    ) : null}

                    {activeTab === 'SIAP_DIKIRIM' ? (
                      <div className="mt-2">
                        <Badge
                          variant="outline"
                          uppercase
                          className="bg-[var(--badge-bg)] text-[11px] font-bold text-[var(--text-primary)] px-3 py-1"
                        >
                          SIAP DIKIRIM
                        </Badge>
                      </div>
                    ) : null}

                    {activeTab === 'SEDANG_DIKIRIM' ? (
                      <div className="mt-2">
                        <Badge
                          variant="outline"
                          uppercase
                          className="bg-[var(--badge-bg)] text-[11px] font-bold text-[var(--text-primary)] px-3 py-1 whitespace-normal text-left"
                        >
                          {isArrived
                            ? 'TELAH TIBA · MENUNGGU KONFIRMASI PEMBELI'
                            : 'DALAM PERJALANAN'}
                        </Badge>
                      </div>
                    ) : null}

                    {activeTab === 'SELESAI' ? (
                      <div className="mt-2">
                        <Badge
                          variant="outline"
                          uppercase
                          className="bg-[var(--badge-bg)] text-[11px] font-bold text-[var(--text-primary)] px-3 py-1"
                        >
                          SELESAI
                        </Badge>
                      </div>
                    ) : null}
                  </article>
                )
              })}
            </div>

            {/* Banner INFO Monokrom Mobile (Tab 2 & Tab 3) */}
            {activeTab === 'SIAP_DIKIRIM' ? (
              <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5 flex items-start gap-3">
                <span className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-primary)] shrink-0 mt-0.5">
                  INFO
                </span>
                <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                  Semua pesanan sudah disiapkan. Tekan tombol di bawah setelah
                  truk benar-benar berangkat; pesanan pindah ke tab Sedang
                  Dikirim.
                </p>
              </div>
            ) : null}

            {activeTab === 'SEDANG_DIKIRIM' ? (
              <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5 flex items-start gap-3">
                <span className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-primary)] shrink-0 mt-0.5">
                  INFO
                </span>
                <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                  Pesanan selesai setelah pembeli menekan &quot;Konfirmasi
                  Diterima&quot;.
                </p>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Sticky Bottom CTA Bar Mobile (tepat di atas Bottom Nav h-[68px] HubNavbar) */}
      {hasMobileStickyCta ? (
        <div className="fixed inset-x-0 bottom-[68px] z-20 md:hidden border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3">
          {activeTab === 'SEDANG_DISIAPKAN' ? (
            <Button
              variant="primary"
              fullWidth
              loading={
                busyGroupId ===
                `ready-${activeMobileGroup.trip_recommendation_id}`
              }
              disabled={mobileCheckedReadyCount === 0 || isMobileGroupBusy}
              onClick={() => handleMarkGroupReady(activeMobileGroup)}
              className="rounded-xl py-3 text-sm font-semibold"
            >
              Pesanan Sudah Disiapkan ({mobileCheckedReadyCount})
            </Button>
          ) : (
            <Button
              variant="primary"
              fullWidth
              loading={
                busyGroupId ===
                `dispatch-${activeMobileGroup.trip_recommendation_id}`
              }
              disabled={
                mobileCheckedDispatchCount === 0 ||
                activeMobileGroup.trip_status !== 'DISETUJUI' ||
                isMobileGroupBusy
              }
              onClick={() => setDispatchConfirmGroup(activeMobileGroup)}
              className="rounded-xl py-3 text-sm font-semibold"
            >
              Pesanan Sudah Dikirim ({mobileCheckedDispatchCount})
            </Button>
          )}
        </div>
      ) : null}

      {/* ==================== TAMPILAN TABLET (md sampai < lg) ==================== */}
      <div className="hidden md:block lg:hidden space-y-5">
        {/* Header */}
        <header>
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            Operasional
          </p>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Pesanan &amp; Operasional
          </h1>
        </header>

        {/* 4 Tab Bersegmen 1 Baris (grid 4 kolom) */}
        <div
          role="tablist"
          aria-label="Sub-menu operasional pesanan tablet"
          className="grid grid-cols-4"
        >
          {OPERATIONAL_TABS.map((tab, idx) => {
            const isActive = activeTab === tab.id
            const count = countsByTab[tab.id] || 0
            return (
              <button
                key={`tablet-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={[
                  'relative flex items-center justify-center px-3 py-3 text-xs leading-snug text-center border transition-colors',
                  idx > 0 ? '-ml-px' : '',
                  isActive
                    ? 'z-10 bg-[var(--bg-subtle)] border-[var(--text-primary)] font-bold text-[var(--text-primary)]'
                    : 'z-0 bg-[var(--bg-surface)] border-[var(--border-default)] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/50',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {tab.label} ({count})
              </button>
            )
          })}
        </div>

        {/* Konten Tab Tablet */}
        {isLoading ? (
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-sm text-[var(--text-secondary)]">
            Memuat daftar operasional pesanan...
          </div>
        ) : groupedTrips.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                {operationalTasks.length === 0
                  ? 'Belum ada rencana pengiriman yang disetujui'
                  : 'Tidak ada pesanan pada tab ini'}
              </h2>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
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
                <Button variant="primary" size="sm" to="/hub/rencana">
                  Buka Rencana Pengiriman
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4">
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
              const showCheckbox =
                activeTab === 'SEDANG_DISIAPKAN' || activeTab === 'SIAP_DIKIRIM'

              return (
                <section
                  key={`tablet-group-${group.trip_recommendation_id}`}
                  aria-label={`Rencana ${group.trip_recommendation_id}`}
                  className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4"
                >
                  {/* Header Kartu Grup */}
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-base font-bold text-[var(--text-primary)]">
                      Rencana {group.trip_recommendation_id} ·{' '}
                      {formatLongWitaDate(group.trip_date)}
                    </h2>
                    <Badge uppercase className="shrink-0">
                      {getGroupHeaderBadge(group)}
                    </Badge>
                  </div>

                  {/* Daftar Baris Pesanan Horizontal */}
                  <div className="space-y-4">
                    {group.tasks.map((task) => {
                      const orderType = orderTypeMap.get(task.order_id)
                      const batchItems = Array.isArray(task.batch_items)
                        ? task.batch_items
                        : []
                      const isChecked =
                        activeTab === 'SEDANG_DISIAPKAN'
                          ? Boolean(selectedReadyIds[task.order_id])
                          : !unselectedDispatchIds[task.order_id]
                      const isArrived =
                        task.arrived_at !== null &&
                        task.arrived_at !== undefined

                      return (
                        <div
                          key={`tablet-row-${activeTab}-${task.order_id}`}
                          className="flex items-center gap-3"
                        >
                          {/* Checkbox Kiri (Tab 1 & Tab 2) */}
                          {showCheckbox ? (
                            <div className="shrink-0">
                              <MonochromeCheckbox
                                id={`select-tablet-${activeTab}-${task.order_id}`}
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

                          {/* 4 Kolom Horizontal Rapi di 834px */}
                          <div className="flex-1 min-w-0 grid grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)_minmax(0,1.25fr)_auto] gap-3 items-center">
                            {/* Kolom 1: Order ID · Order Type + Batch & sumber */}
                            <div className="space-y-0.5 min-w-0">
                              <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                                {task.order_id}
                                {orderType ? ` · ${orderType}` : ''}
                              </p>
                              <div className="space-y-0.5">
                                {batchItems.map((item) => {
                                  const sourceLabel =
                                    item.current_location === 'COLD_STORAGE'
                                      ? 'Cold Storage'
                                      : 'Hub'
                                  const showSource =
                                    activeTab === 'SEDANG_DISIAPKAN' ||
                                    activeTab === 'SIAP_DIKIRIM'
                                  return (
                                    <p
                                      key={`tablet-batch-${task.order_id}-${item.trip_stop_cargo_id}-${item.batch_id}`}
                                      className="text-[11px] text-[var(--text-secondary)] truncate"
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
                                    <p className="text-[11px] font-medium text-[var(--text-primary)]">
                                      Teralokasi{' '}
                                      {formatWeight(allocSummary.allocatedKg)} /{' '}
                                      {formatWeight(allocSummary.billableKg)} (
                                      {formatWeight(
                                        allocSummary.waitingBackfillKg
                                      )}{' '}
                                      menunggu)
                                    </p>
                                  )
                                })()}
                              </div>
                            </div>

                            {/* Kolom 2: Lokasi asal & berat + kategori/grade */}
                            <div className="space-y-1 min-w-0">
                              {batchItems.map((item) => {
                                const hasActual =
                                  item.actual_kg !== null &&
                                  item.actual_kg !== undefined
                                const displayKg = hasActual
                                  ? item.actual_kg
                                  : item.expected_kg
                                const shrinkageDiff =
                                  item.is_reweighed &&
                                  hasActual &&
                                  item.actual_kg !== item.expected_kg
                                    ? Math.round(
                                        (item.expected_kg - item.actual_kg) *
                                          100
                                      ) / 100
                                    : 0
                                const gradeLabel = getBatchGradeLabel(
                                  item,
                                  batchMap
                                )

                                return (
                                  <div
                                    key={`tablet-loc-${task.order_id}-${item.trip_stop_cargo_id}-${item.batch_id}`}
                                    className="space-y-0.5"
                                  >
                                    <p className="text-xs text-[var(--text-primary)] leading-snug">
                                      {item.location_detail}
                                    </p>
                                    <p className="text-[11px] text-[var(--text-secondary)]">
                                      {formatWeight(displayKg)} {gradeLabel}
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

                            {/* Kolom 3: Tujuan -> Penerima & ETA / Tiba / Diterima */}
                            <div className="space-y-0.5 min-w-0">
                              <p className="text-xs text-[var(--text-primary)] leading-snug">
                                {task.destination_name} → {task.recipient_name}
                              </p>
                              <p className="text-[11px] text-[var(--text-secondary)]">
                                {activeTab === 'SEDANG_DIKIRIM'
                                  ? isArrived
                                    ? `Tiba ${formatClockDot(task.arrived_at)}`
                                    : `ETA ${formatClockDot(task.eta)}`
                                  : activeTab === 'SELESAI'
                                    ? `Diterima ${
                                        task.received_at
                                          ? formatWitaDateTime(task.received_at)
                                          : '—'
                                      }`
                                    : `ETA ${formatClockDot(task.eta)}`}
                              </p>
                            </div>

                            {/* Kolom 4 (rata kanan): Aksi / Pill Status */}
                            <div className="flex items-center justify-end shrink-0">
                              {activeTab === 'SEDANG_DISIAPKAN' ? (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  disabled={
                                    Boolean(busyGroupId) ||
                                    batchItems.length === 0
                                  }
                                  onClick={() => setReweighTask(task)}
                                  className="rounded-xl whitespace-nowrap"
                                >
                                  Timbang Ulang
                                </Button>
                              ) : null}

                              {activeTab === 'SIAP_DIKIRIM' ? (
                                <Badge uppercase className="text-[10px]">
                                  SIAP DIKIRIM
                                </Badge>
                              ) : null}

                              {activeTab === 'SEDANG_DIKIRIM' ? (
                                <Badge
                                  uppercase
                                  className="text-[10px] px-2.5 py-1"
                                >
                                  {isArrived
                                    ? 'TELAH TIBA · MENUNGGU KONFIRMASI'
                                    : 'DALAM PERJALANAN'}
                                </Badge>
                              ) : null}

                              {activeTab === 'SELESAI' ? (
                                <Badge uppercase className="text-[10px]">
                                  SELESAI
                                </Badge>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  {/* Footer Kartu Tablet sesuai Tab */}
                  {activeTab === 'SEDANG_DISIAPKAN' ? (
                    <div className="pt-1 flex items-center justify-between gap-4">
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        Tandai siap hanya jika seluruh alokasi pesanan sudah
                        terpenuhi. Siap dikirim wajib sebelum tombol Berangkat
                        aktif.
                      </p>
                      <Button
                        variant="primary"
                        size="md"
                        loading={
                          busyGroupId ===
                          `ready-${group.trip_recommendation_id}`
                        }
                        disabled={checkedReadyCount === 0 || isGroupBusy}
                        onClick={() => handleMarkGroupReady(group)}
                        className="shrink-0 rounded-xl"
                      >
                        Pesanan Sudah Disiapkan ({checkedReadyCount})
                      </Button>
                    </div>
                  ) : null}

                  {activeTab === 'SIAP_DIKIRIM' ? (
                    <div className="pt-1 flex items-center justify-between gap-4">
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        Semua pesanan sudah disiapkan. Tekan setelah truk
                        benar-benar berangkat; pesanan pindah ke Sedang Dikirim.
                      </p>
                      <Button
                        variant="primary"
                        size="md"
                        loading={
                          busyGroupId ===
                          `dispatch-${group.trip_recommendation_id}`
                        }
                        disabled={
                          checkedDispatchCount === 0 ||
                          group.trip_status !== 'DISETUJUI' ||
                          isGroupBusy
                        }
                        onClick={() => handleDispatchGroup(group)}
                        className="shrink-0 rounded-xl"
                      >
                        Berangkatkan Truk
                      </Button>
                    </div>
                  ) : null}

                  {activeTab === 'SEDANG_DIKIRIM' ? (
                    <div className="rounded-xl bg-[var(--bg-subtle)] p-3 flex items-center gap-3">
                      <Badge
                        variant="outline"
                        uppercase
                        className="shrink-0 bg-[var(--bg-surface)] text-[var(--text-primary)]"
                      >
                        INFO
                      </Badge>
                      <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                        Pesanan menjadi Terselesaikan hanya setelah pembeli
                        menekan konfirmasi diterima. Pengelola tidak dapat
                        menyelesaikannya atas nama pembeli.
                      </p>
                    </div>
                  ) : null}
                </section>
              )
            })}
          </div>
        )}
      </div>

      {/* ==================== TAMPILAN DESKTOP (>= lg) — IDENTIK ==================== */}
      <div className="hidden lg:block space-y-6">
        {/* Header */}
        <header>
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            Operasional
          </p>
          <h1 className="mt-0.5 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Pesanan &amp; Operasional
          </h1>
        </header>

      {/* 4 Tab Bersegmen Penuh Melebar 4 Kolom Sama Rata */}
      <div
        role="tablist"
        aria-label="Sub-menu operasional pesanan"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
      >
        {OPERATIONAL_TABS.map((tab, idx) => {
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
                'relative px-4 py-3 text-xs sm:text-sm text-center border transition-colors',
                idx > 0 ? '-mt-px sm:mt-0 lg:-ml-px' : '',
                idx === 1 || idx === 3 ? 'sm:-ml-px' : '',
                idx >= 2 ? 'sm:-mt-px lg:mt-0' : '',
                isActive
                  ? 'z-10 bg-[var(--bg-subtle)] border-[var(--text-primary)] font-bold text-[var(--text-primary)]'
                  : 'z-0 bg-[var(--bg-surface)] border-[var(--border-default)] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/50',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {tab.label} ({count})
            </button>
          )
        })}
      </div>

      {/* Konten Tab */}
      {isLoading ? (
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
          Memuat daftar operasional pesanan...
        </div>
      ) : groupedTrips.length === 0 ? (
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 space-y-3">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {operationalTasks.length === 0
                ? 'Belum ada rencana pengiriman yang disetujui'
                : 'Tidak ada pesanan pada tab ini'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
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
              <Button variant="primary" size="sm" to="/hub/rencana">
                Buka Rencana Pengiriman
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-5">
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
            const showCheckbox =
              activeTab === 'SEDANG_DISIAPKAN' || activeTab === 'SIAP_DIKIRIM'

            return (
              <section
                key={group.trip_recommendation_id}
                aria-label={`Rencana ${group.trip_recommendation_id}`}
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-5"
              >
                {/* Header Kartu Grup */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
                    Rencana {group.trip_recommendation_id} ·{' '}
                    {formatLongWitaDate(group.trip_date)}
                  </h2>
                  <Badge uppercase>{getGroupHeaderBadge(group)}</Badge>
                </div>

                {/* Daftar Baris Pesanan */}
                <div className="space-y-5">
                  {group.tasks.map((task) => {
                    const orderType = orderTypeMap.get(task.order_id)
                    const batchItems = Array.isArray(task.batch_items)
                      ? task.batch_items
                      : []
                    const isChecked =
                      activeTab === 'SEDANG_DISIAPKAN'
                        ? Boolean(selectedReadyIds[task.order_id])
                        : !unselectedDispatchIds[task.order_id]
                    const isArrived =
                      task.arrived_at !== null && task.arrived_at !== undefined

                    return (
                      <div
                        key={task.order_id}
                        className="flex items-start lg:items-center gap-3.5"
                      >
                        {/* Checkbox Kiri (Tab 1 & Tab 2) */}
                        {showCheckbox ? (
                          <div className="pt-0.5 lg:pt-0 shrink-0">
                            <MonochromeCheckbox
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

                        {/* 4 Kolom Horizontal Sejajar */}
                        <div className="flex-1 min-w-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,1.5fr)_minmax(140px,auto)] gap-3 lg:gap-5 items-start lg:items-center">
                          {/* Kolom 1: Order ID · Order Type + Batch & sumber */}
                          <div className="space-y-0.5 min-w-0">
                            <p className="text-sm font-bold text-[var(--text-primary)]">
                              {task.order_id}
                              {orderType ? ` · ${orderType}` : ''}
                            </p>
                            <div className="space-y-0.5">
                              {batchItems.map((item) => {
                                const sourceLabel =
                                  item.current_location === 'COLD_STORAGE'
                                    ? 'Cold Storage'
                                    : 'Hub'
                                const showSource =
                                  activeTab === 'SEDANG_DISIAPKAN' ||
                                  activeTab === 'SIAP_DIKIRIM'
                                return (
                                  <p
                                    key={`${task.order_id}-${item.trip_stop_cargo_id}-${item.batch_id}`}
                                    className="text-xs text-[var(--text-secondary)]"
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
                                  <p className="text-[11px] font-medium text-[var(--text-primary)]">
                                    Alokasi pre-order:{' '}
                                    {formatWeight(allocSummary.allocatedKg)}{' '}
                                    teralokasi dari{' '}
                                    {formatWeight(allocSummary.billableKg)} (
                                    {formatWeight(
                                      allocSummary.waitingBackfillKg
                                    )}{' '}
                                    menunggu stok)
                                  </p>
                                )
                              })()}
                            </div>
                          </div>

                          {/* Kolom 2: Lokasi detail & berat + kategori/grade */}
                          <div className="space-y-1.5 min-w-0">
                            {batchItems.map((item) => {
                              const hasActual =
                                item.actual_kg !== null &&
                                item.actual_kg !== undefined
                              const displayKg = hasActual
                                ? item.actual_kg
                                : item.expected_kg
                              const shrinkageDiff =
                                item.is_reweighed &&
                                hasActual &&
                                item.actual_kg !== item.expected_kg
                                  ? Math.round(
                                      (item.expected_kg - item.actual_kg) * 100
                                    ) / 100
                                  : 0
                              const gradeLabel = getBatchGradeLabel(
                                item,
                                batchMap
                              )

                              return (
                                <div
                                  key={`loc-${task.order_id}-${item.trip_stop_cargo_id}-${item.batch_id}`}
                                  className="space-y-0.5"
                                >
                                  <p className="text-sm text-[var(--text-primary)]">
                                    {item.location_detail}
                                  </p>
                                  <p className="text-xs text-[var(--text-secondary)]">
                                    {formatWeight(displayKg)} {gradeLabel}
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

                          {/* Kolom 3: Tujuan -> Penerima & ETA / Tiba / Diterima */}
                          <div className="space-y-0.5 min-w-0">
                            <p className="text-sm text-[var(--text-primary)]">
                              {task.destination_name} → {task.recipient_name}
                            </p>
                            <p className="text-xs text-[var(--text-secondary)]">
                              {activeTab === 'SEDANG_DIKIRIM'
                                ? isArrived
                                  ? `Tiba ${formatClockDot(task.arrived_at)}`
                                  : `ETA ${formatClockDot(task.eta)}`
                                : activeTab === 'SELESAI'
                                  ? `Diterima ${
                                      task.received_at
                                        ? formatWitaDateTime(task.received_at)
                                        : '—'
                                    }`
                                  : `ETA ${formatClockDot(task.eta)}`}
                            </p>
                          </div>

                          {/* Kolom 4 (rata kanan): Aksi / Pill Status */}
                          <div className="flex items-center justify-start lg:justify-end">
                            {activeTab === 'SEDANG_DISIAPKAN' ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={
                                  Boolean(busyGroupId) ||
                                  batchItems.length === 0
                                }
                                onClick={() => setReweighTask(task)}
                              >
                                Timbang Ulang
                              </Button>
                            ) : null}

                            {activeTab === 'SIAP_DIKIRIM' ? (
                              <Badge uppercase>SIAP DIKIRIM</Badge>
                            ) : null}

                            {activeTab === 'SEDANG_DIKIRIM' ? (
                              <Badge uppercase>
                                {isArrived
                                  ? 'TELAH TIBA · MENUNGGU KONFIRMASI PEMBELI'
                                  : 'DALAM PERJALANAN'}
                              </Badge>
                            ) : null}

                            {activeTab === 'SELESAI' ? (
                              <Badge uppercase>SELESAI</Badge>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>

                {/* Footer Kartu sesuai Tab */}
                {activeTab === 'SEDANG_DISIAPKAN' ? (
                  <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      Tandai siap hanya jika seluruh alokasi pesanan sudah
                      terpenuhi. Siap dikirim wajib sebelum tombol Berangkat
                      aktif.
                    </p>
                    <Button
                      variant="primary"
                      size="md"
                      loading={
                        busyGroupId === `ready-${group.trip_recommendation_id}`
                      }
                      disabled={checkedReadyCount === 0 || isGroupBusy}
                      onClick={() => handleMarkGroupReady(group)}
                      className="shrink-0"
                    >
                      Pesanan Sudah Disiapkan ({checkedReadyCount})
                    </Button>
                  </div>
                ) : null}

                {activeTab === 'SIAP_DIKIRIM' ? (
                  <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      Semua pesanan sudah disiapkan. Tekan setelah truk
                      benar-benar berangkat; pesanan pindah ke Sedang Dikirim.
                    </p>
                    <Button
                      variant="primary"
                      size="md"
                      loading={
                        busyGroupId ===
                        `dispatch-${group.trip_recommendation_id}`
                      }
                      disabled={
                        checkedDispatchCount === 0 ||
                        group.trip_status !== 'DISETUJUI' ||
                        isGroupBusy
                      }
                      onClick={() => handleDispatchGroup(group)}
                      className="shrink-0"
                    >
                      Pesanan Sudah Dikirim ({checkedDispatchCount})
                    </Button>
                  </div>
                ) : null}

                {activeTab === 'SEDANG_DIKIRIM' ? (
                  <div className="rounded-lg bg-[var(--bg-subtle)] px-4 py-3 flex items-start sm:items-center gap-2.5">
                    <Badge variant="outline" uppercase className="shrink-0">
                      INFO
                    </Badge>
                    <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                      Pesanan menjadi{' '}
                      <span className="font-semibold">Terselesaikan</span> hanya
                      setelah pembeli menekan &quot;Konfirmasi Diterima&quot;.
                      Pengelola tidak dapat menyelesaikannya atas nama pembeli.
                    </p>
                  </div>
                ) : null}
              </section>
            )
          })}
        </div>
      )}

      {/* Akhir Tampilan Desktop */}
      </div>

      {/* Bottom Sheet Konfirmasi Pesanan Sudah Dikirim (khusus mobile) */}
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

      {/* Modal / Bottom Sheet Timbang Ulang */}
      {reweighTask ? (
        <ReweighModal
          task={reweighTask}
          batchMap={batchMap}
          onClose={() => setReweighTask(null)}
          onSaved={triggerRefresh}
          showToast={showToast}
          handleApiError={handleApiError}
        />
      ) : null}
    </>
  )
}
