import { useEffect, useMemo, useState } from 'react'
import { useAppData } from '../../context/AppDataContext'
import {
  dispatchRecommendation,
  getAiRecommendations,
  getOperations,
  getOrders,
  updateOrderStatus,
} from '../../services/api'
import {
  formatWeight,
  formatWitaDate,
  formatWitaDateTime,
  formatWitaTime,
} from '../../utils/formatters'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import ReweighModal from '../../components/hub/operasional/ReweighModal'

const OPERATIONAL_TABS = [
  { id: 'SEDANG_DISIAPKAN', label: 'Produk yang Harus Disiapkan' },
  { id: 'SIAP_DIKIRIM', label: 'Menunggu Dikirim' },
  { id: 'SEDANG_DIKIRIM', label: 'Sedang Dikirim' },
  { id: 'SELESAI', label: 'Terselesaikan' },
]

/**
 * Format jam WITA menjadi "HH.mm" persis wireframe.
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
 * Mengambil seluruh order_id yang memiliki baris LOAD di stop HUB pada sebuah rencana (BR-15).
 */
function getHubLoadOrderIds(rec) {
  if (!rec || !Array.isArray(rec.stops)) {
    return []
  }
  const ids = new Set()
  rec.stops.forEach((stop) => {
    if (stop.stop_type !== 'HUB') {
      return
    }
    ;(stop.loads || []).forEach((cargo) => {
      if (cargo.order_id) {
        ids.add(cargo.order_id)
      }
    })
  })
  return Array.from(ids)
}

/**
 * Halaman Pengelola Hub – Pesanan & Operasional (`/hub/operasional`).
 * Mengikuti 4 sub-menu operasional §5.7 dan wireframe Operasional.
 */
export default function HubOperasionalPage() {
  const {
    operations: contextOperations,
    recommendations: contextRecommendations,
    orders: contextOrders,
    loading: contextLoading,
    refreshTrigger,
    refreshAllData,
    showToast,
    handleApiError,
  } = useAppData()

  const [operations, setOperations] = useState(contextOperations || [])
  const [recommendations, setRecommendations] = useState(
    contextRecommendations || []
  )
  const [orders, setOrders] = useState(contextOrders || [])
  const [pageLoading, setPageLoading] = useState(true)

  const [activeTab, setActiveTab] = useState('SEDANG_DISIAPKAN')
  const [selectedOrderIds, setSelectedOrderIds] = useState({})
  const [busyGroupId, setBusyGroupId] = useState(null)
  const [reweighTarget, setReweighTarget] = useState(null)

  useEffect(() => {
    let cancelled = false

    async function loadOperationsData() {
      try {
        const [opsData, recData, orderData] = await Promise.all([
          getOperations(),
          getAiRecommendations(),
          getOrders(),
        ])
        if (cancelled) {
          return
        }
        setOperations(Array.isArray(opsData) ? opsData : [])
        setRecommendations(Array.isArray(recData) ? recData : [])
        setOrders(Array.isArray(orderData) ? orderData : [])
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

  // Peta opsional hanya untuk melengkapi order_type (REGULER/PRE_ORDER) dan cek status dispatch BR-15
  const orderTypeMap = useMemo(() => {
    const map = new Map()
    orders.forEach((order) => {
      map.set(order.order_id, order.order_type)
    })
    return map
  }, [orders])

  const recMap = useMemo(() => {
    const map = new Map()
    recommendations.forEach((rec) => {
      map.set(rec.recommendation_id, rec)
    })
    return map
  }, [recommendations])

  // Peta delivery_status dari OperationTask untuk pengecekan kesiapan muatan HUB (BR-15)
  const taskStatusMap = useMemo(() => {
    const map = new Map()
    operations.forEach((task) => {
      map.set(task.order_id, task.delivery_status)
    })
    return map
  }, [operations])

  const countsByTab = useMemo(() => {
    const counts = {
      SEDANG_DISIAPKAN: 0,
      SIAP_DIKIRIM: 0,
      SEDANG_DIKIRIM: 0,
      SELESAI: 0,
    }
    operations.forEach((task) => {
      if (Object.prototype.hasOwnProperty.call(counts, task.delivery_status)) {
        counts[task.delivery_status] += 1
      }
    })
    return counts
  }, [operations])

  const activeTasks = useMemo(
    () => operations.filter((task) => task.delivery_status === activeTab),
    [operations, activeTab]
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

  const toggleOrderSelection = (orderId) => {
    setSelectedOrderIds((prev) => ({
      ...prev,
      [orderId]: !prev[orderId],
    }))
  }

  const handleMarkGroupReady = async (group) => {
    const targetOrderIds = group.tasks
      .map((t) => t.order_id)
      .filter((id) => Boolean(selectedOrderIds[id]))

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

      setSelectedOrderIds((prev) => {
        const next = { ...prev }
        targetOrderIds.forEach((id) => {
          delete next[id]
        })
        return next
      })

      await refreshAllData()
      showToast(
        `${successCount} pesanan ditandai Siap Dikirim.`,
        'success'
      )
    } catch (error) {
      if (successCount > 0) {
        await refreshAllData()
      }
      handleApiError(error)
    } finally {
      setBusyGroupId(null)
    }
  }

  const handleDispatchGroup = async (tripRecommendationId) => {
    setBusyGroupId(`dispatch-${tripRecommendationId}`)
    try {
      await dispatchRecommendation(tripRecommendationId)
      await refreshAllData()
      setActiveTab('SEDANG_DIKIRIM')
      showToast(
        `Rencana ${tripRecommendationId} berhasil diberangkatkan.`,
        'success'
      )
    } catch (error) {
      handleApiError(error)
    } finally {
      setBusyGroupId(null)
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
    const departureIso = rec?.dispatched_at || rec?.departure_time
    return `BERANGKAT ${formatClockDot(departureIso)}`
  }

  const getGroupHubReadiness = (tripRecommendationId) => {
    const rec = recMap.get(tripRecommendationId)
    const hubOrderIds = getHubLoadOrderIds(rec)
    const notReadyHubOrders = hubOrderIds.filter(
      (orderId) => taskStatusMap.get(orderId) !== 'SIAP_DIKIRIM'
    )
    return {
      hubOrderIds,
      notReadyHubOrders,
      canDispatch:
        rec?.status === 'DISETUJUI' && notReadyHubOrders.length === 0,
    }
  }

  const isLoading = pageLoading && contextLoading && operations.length === 0

  return (
    <div className="space-y-6">
      {/* Header */}
      <header>
        <p className="text-xs font-medium text-[var(--text-secondary)]">
          Operasional
        </p>
        <h1 className="mt-0.5 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
          Pesanan &amp; Operasional
        </h1>
      </header>

      {/* 4 Tab Segmen Sejajar Lebar Penuh */}
      <div
        role="tablist"
        aria-label="Sub-menu operasional pesanan"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-[var(--border-default)] rounded-[var(--radius-sm)] overflow-hidden"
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
                'px-4 py-3 text-xs sm:text-sm text-center transition-colors',
                idx > 0 ? 'border-t sm:border-t-0 lg:border-l border-[var(--border-default)]' : '',
                idx === 1 || idx === 3 ? 'sm:border-l border-[var(--border-default)]' : '',
                idx >= 2 ? 'sm:border-t lg:border-t-0 border-[var(--border-default)]' : '',
                isActive
                  ? 'bg-[var(--bg-subtle)] font-bold text-[var(--text-primary)] ring-1 ring-inset ring-[var(--text-primary)]'
                  : 'bg-[var(--bg-surface)] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/50',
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
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
          Memuat daftar operasional pesanan...
        </div>
      ) : groupedTrips.length === 0 ? (
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 space-y-3">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {operations.length === 0
                ? 'Belum ada rencana pengiriman yang disetujui'
                : 'Tidak ada pesanan pada tab ini'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {operations.length === 0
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
          {operations.length === 0 ? (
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
            const checkedInGroup = group.tasks.filter((task) =>
              Boolean(selectedOrderIds[task.order_id])
            ).length
            const hubReadiness = getGroupHubReadiness(
              group.trip_recommendation_id
            )
            const isGroupBusy =
              busyGroupId === `ready-${group.trip_recommendation_id}` ||
              busyGroupId === `dispatch-${group.trip_recommendation_id}`

            return (
              <section
                key={group.trip_recommendation_id}
                aria-label={`Rencana ${group.trip_recommendation_id}`}
                className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-5"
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
                <div className="divide-y divide-[var(--border-default)]">
                  {group.tasks.map((task) => {
                    const orderType = orderTypeMap.get(task.order_id)
                    const batchItems = Array.isArray(task.batch_items)
                      ? task.batch_items
                      : []
                    const isChecked = Boolean(selectedOrderIds[task.order_id])
                    const isArrived =
                      task.arrived_at !== null && task.arrived_at !== undefined
                    const canReweighInTab =
                      activeTab === 'SEDANG_DISIAPKAN' ||
                      (activeTab === 'SIAP_DIKIRIM' &&
                        task.trip_status === 'DISETUJUI')

                    return (
                      <div
                        key={task.order_id}
                        className="py-4 first:pt-0 last:pb-0 flex flex-col lg:flex-row lg:items-center gap-4"
                      >
                        {/* Checkbox (khusus Tab 1) */}
                        {activeTab === 'SEDANG_DISIAPKAN' ? (
                          <div className="flex items-center shrink-0">
                            <input
                              id={`select-order-${task.order_id}`}
                              type="checkbox"
                              checked={isChecked}
                              disabled={Boolean(busyGroupId)}
                              onChange={() =>
                                toggleOrderSelection(task.order_id)
                              }
                              aria-label={`Pilih pesanan ${task.order_id}`}
                              className="w-4 h-4 rounded-[var(--radius-sm)] border border-[var(--border-default)] accent-[var(--btn-primary-bg)] cursor-pointer"
                            />
                          </div>
                        ) : null}

                        {/* 3 Kolom Informasi Sejajar */}
                        <div className="flex-1 min-w-0 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-4 items-start">
                          {/* Area 1: Order ID + Batch & sumber */}
                          <div className="md:col-span-4 space-y-1">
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
                                return (
                                  <p
                                    key={`${task.order_id}-${item.trip_stop_cargo_id}-${item.batch_id}`}
                                    className="text-xs text-[var(--text-secondary)]"
                                  >
                                    {item.batch_id}
                                    {activeTab === 'SEDANG_DISIAPKAN' ||
                                    activeTab === 'SIAP_DIKIRIM' ||
                                    batchItems.length > 1
                                      ? ` · ${sourceLabel}`
                                      : ''}
                                  </p>
                                )
                              })}
                            </div>
                          </div>

                          {/* Area 2: Lokasi muat & berat per batch_item */}
                          <div className="md:col-span-4 space-y-1.5">
                            {batchItems.map((item) => {
                              const displayKg =
                                item.actual_kg !== null &&
                                item.actual_kg !== undefined
                                  ? item.actual_kg
                                  : item.expected_kg
                              const shrinkageDiff =
                                item.is_reweighed &&
                                item.actual_kg !== null &&
                                item.actual_kg !== undefined &&
                                item.actual_kg !== item.expected_kg
                                  ? Math.round(
                                      (item.expected_kg - item.actual_kg) * 100
                                    ) / 100
                                  : 0

                              return (
                                <div
                                  key={`loc-${task.order_id}-${item.trip_stop_cargo_id}-${item.batch_id}`}
                                  className="space-y-0.5"
                                >
                                  <p className="text-sm font-medium text-[var(--text-primary)]">
                                    {item.location_detail}
                                  </p>
                                  <p className="text-xs text-[var(--text-secondary)]">
                                    {formatWeight(displayKg)} Grade {item.grade}
                                    {shrinkageDiff > 0
                                      ? ` · susut ${formatWeight(shrinkageDiff)}`
                                      : item.is_reweighed
                                        ? ' · sudah ditimbang ulang'
                                        : ''}
                                  </p>
                                </div>
                              )
                            })}
                          </div>

                          {/* Area 3: Tujuan -> Penerima & waktu */}
                          <div className="md:col-span-4 space-y-0.5">
                            <p className="text-sm font-medium text-[var(--text-primary)]">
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
                        </div>

                        {/* Area 4: Aksi / Pill Status Kanan */}
                        <div className="flex flex-wrap items-center justify-start lg:justify-end gap-2 shrink-0">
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

                          {canReweighInTab
                            ? batchItems.map((item) => (
                                <Button
                                  key={`reweigh-${task.order_id}-${item.trip_stop_cargo_id}`}
                                  variant="secondary"
                                  size="sm"
                                  disabled={Boolean(busyGroupId)}
                                  onClick={() =>
                                    setReweighTarget({ task, batchItem: item })
                                  }
                                >
                                  {batchItems.length > 1
                                    ? `Timbang Ulang (${item.batch_id})`
                                    : 'Timbang Ulang'}
                                </Button>
                              ))
                            : null}
                        </div>
                      </div>
                    )
                  })}
                </div>

                {/* Footer Kartu sesuai Tab */}
                {activeTab === 'SEDANG_DISIAPKAN' ? (
                  <div className="pt-3 border-t border-[var(--border-default)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      Tandai siap hanya jika seluruh alokasi pesanan sudah
                      terpenuhi. Siap dikirim wajib sebelum tombol Berangkat
                      aktif.
                    </p>
                    <Button
                      variant="primary"
                      size="sm"
                      loading={
                        busyGroupId === `ready-${group.trip_recommendation_id}`
                      }
                      disabled={checkedInGroup === 0 || isGroupBusy}
                      onClick={() => handleMarkGroupReady(group)}
                      className="shrink-0"
                    >
                      Pesanan Sudah Disiapkan ({checkedInGroup})
                    </Button>
                  </div>
                ) : null}

                {activeTab === 'SIAP_DIKIRIM' &&
                group.trip_status === 'DISETUJUI' ? (
                  <div className="pt-3 border-t border-[var(--border-default)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {hubReadiness.canDispatch
                        ? 'Seluruh pesanan muatan hub pada rencana ini sudah Siap Dikirim. Truk dapat segera diberangkatkan.'
                        : `Belum semua pesanan muatan hub berstatus Siap Dikirim: ${hubReadiness.notReadyHubOrders.join(', ')}.`}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button variant="secondary" size="sm" to="/hub/rencana">
                        Lihat Rencana
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        loading={
                          busyGroupId ===
                          `dispatch-${group.trip_recommendation_id}`
                        }
                        disabled={!hubReadiness.canDispatch || isGroupBusy}
                        onClick={() =>
                          handleDispatchGroup(group.trip_recommendation_id)
                        }
                      >
                        Berangkatkan Rencana
                      </Button>
                    </div>
                  </div>
                ) : null}

                {activeTab === 'SEDANG_DIKIRIM' ? (
                  <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-3.5 py-2.5 flex items-start sm:items-center gap-2.5">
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

      {/* Modal Timbang Ulang */}
      {reweighTarget ? (
        <ReweighModal
          task={reweighTarget.task}
          batchItem={reweighTarget.batchItem}
          onClose={() => setReweighTarget(null)}
          onSaved={refreshAllData}
          showToast={showToast}
          handleApiError={handleApiError}
        />
      ) : null}
    </div>
  )
}
