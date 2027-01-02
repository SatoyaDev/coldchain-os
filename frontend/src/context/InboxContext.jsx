import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useAppData } from './AppDataContext'
import {
  formatHours,
  formatRupiah,
  formatWeight,
} from '../utils/formatters'

const ACTIVITIES_STORAGE_KEY = 'taniberi_inbox_activities_v1'
const READ_IDS_STORAGE_KEY = 'taniberi_inbox_read_ids_v1'
const MAX_LOCAL_ACTIVITIES = 60

const InboxContext = createContext(null)

function readStoredActivities() {
  try {
    const raw = window.localStorage.getItem(ACTIVITIES_STORAGE_KEY)
    if (!raw) {
      return []
    }
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed.filter(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        (item.role === 'hub' || item.role === 'buyer') &&
        typeof item.title === 'string'
    )
  } catch {
    return []
  }
}

function readStoredReadIds() {
  try {
    const raw = window.localStorage.getItem(READ_IDS_STORAGE_KEY)
    if (!raw) {
      return []
    }
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed.filter((id) => typeof id === 'string')
  } catch {
    return []
  }
}

function persistJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Abaikan kegagalan localStorage pada mode privat/kuota penuh
  }
}

function removeStoredKey(key) {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Abaikan kegagalan localStorage
  }
}

function parseTimestampMs(isoOrDate) {
  if (!isoOrDate) {
    return 0
  }
  const raw = String(isoOrDate).trim()
  if (!raw) {
    return 0
  }
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? `${raw}T00:00:00+08:00`
    : raw
  const ms = new Date(normalized).getTime()
  return Number.isFinite(ms) ? ms : 0
}

function summarizeOrderItems(order) {
  const items = Array.isArray(order?.items) ? order.items : []
  if (items.length === 0) {
    return ''
  }
  const totalKg = items.reduce(
    (sum, item) =>
      sum +
      Number(
        item?.actual_qty_kg !== null && item?.actual_qty_kg !== undefined
          ? item.actual_qty_kg
          : item?.qty_kg || 0
      ),
    0
  )
  const firstTitle = items[0]?.title || 'Stroberi'
  if (items.length === 1) {
    return `${formatWeight(totalKg)} ${firstTitle}`
  }
  return `${formatWeight(totalKg)} (${items.length} item)`
}

/**
 * Provider Inbox Notifikasi Frontend-Only untuk Pengelola Hub & Pembeli.
 * Menggabungkan:
 * 1) Ringkasan otomatis deterministik dari data API di AppDataContext
 * 2) Log aktivitas real-time lokal (tersimpan di localStorage)
 */
export function InboxProvider({ children }) {
  const {
    environment,
    batches,
    recommendations,
    orders,
    demoResetTrigger,
  } = useAppData()

  const [storageState, setStorageState] = useState(() => ({
    resetEpoch: demoResetTrigger,
    activities: readStoredActivities(),
    readIds: readStoredReadIds(),
  }))

  const lastClearedResetRef = useRef(demoResetTrigger)
  const activitySeqRef = useRef(1)
  const simulatedNowRef = useRef(environment?.simulated_now || null)

  useEffect(() => {
    simulatedNowRef.current = environment?.simulated_now || null
  }, [environment?.simulated_now])

  // Bersihkan localStorage otomatis saat Reset Demo dijalankan
  useEffect(() => {
    if (lastClearedResetRef.current === demoResetTrigger) {
      return
    }
    lastClearedResetRef.current = demoResetTrigger
    removeStoredKey(ACTIVITIES_STORAGE_KEY)
    removeStoredKey(READ_IDS_STORAGE_KEY)
  }, [demoResetTrigger])

  const isResetPending = storageState.resetEpoch !== demoResetTrigger
  const localActivities = useMemo(
    () => (isResetPending ? [] : storageState.activities),
    [isResetPending, storageState.activities]
  )
  const readIdsSet = useMemo(
    () => new Set(isResetPending ? [] : storageState.readIds),
    [isResetPending, storageState.readIds]
  )

  const simulatedNowIso = environment?.simulated_now || null

  // 1. Notifikasi otomatis dari data API untuk Pengelola Hub
  const hubApiNotifications = useMemo(() => {
    const items = []

    // 1a. Batch kritis (sisa umur simpan < 48 jam)
    ;(batches || []).forEach((batch) => {
      if (!batch?.batch_id) {
        return
      }
      const isInactive =
        batch.status === 'HABIS_TERJUAL' ||
        batch.status === 'DISERAHKAN_KE_ARMADA_EKSPOR' ||
        batch.storage_route === 'EKSPOR'
      if (isInactive) {
        return
      }
      const hours =
        batch.remaining_shelf_life_hours !== null &&
        batch.remaining_shelf_life_hours !== undefined
          ? Number(batch.remaining_shelf_life_hours)
          : null
      if (hours !== null && Number.isFinite(hours) && hours < 48) {
        items.push({
          id: `api:hub:batch-critical:${batch.batch_id}`,
          role: 'hub',
          source: 'api',
          type: 'alert',
          categoryLabel: 'Batch Kritis',
          title: `Batch kritis ${batch.batch_id}`,
          message: `Sisa umur simpan ${formatHours(hours)} (${formatWeight(batch.available_kg ?? batch.weight_kg)} · Grade ${batch.grade}). Prioritaskan keluar lebih dulu.`,
          route: '/hub/stok',
          timestamp: simulatedNowIso || batch.created_at || null,
          recordedAtMs: 0,
        })
      }
    })

    // 1b. Rencana pengiriman menunggu persetujuan / direvisi AI
    ;(recommendations || []).forEach((rec) => {
      if (!rec?.recommendation_id) {
        return
      }
      if (
        rec.status === 'MENUNGGU_PERSETUJUAN' ||
        rec.status === 'DIREVISI_AI'
      ) {
        const isRevised = rec.status === 'DIREVISI_AI'
        const stopsCount = Array.isArray(rec.stops) ? rec.stops.length : 0
        items.push({
          id: `api:hub:plan-pending:${rec.recommendation_id}:${rec.status}`,
          role: 'hub',
          source: 'api',
          type: 'plan',
          categoryLabel: isRevised ? 'Revisi AI' : 'Rencana AI',
          title: isRevised
            ? `Rencana ${rec.recommendation_id} direvisi AI`
            : `Rencana ${rec.recommendation_id} menunggu persetujuan`,
          message: `${stopsCount} pemberhentian · estimasi ${formatRupiah(rec.metrics?.total_cost)} (${formatRupiah(rec.metrics?.cost_per_kg)}/kg).`,
          route: `/hub/rencana?plan=${encodeURIComponent(rec.recommendation_id)}`,
          timestamp:
            rec.created_at ||
            rec.departure_time ||
            rec.trip_date ||
            simulatedNowIso,
          recordedAtMs: 0,
        })
      }
    })

    // 1c. Pesanan baru masuk, Pre-Order menunggu negosiasi, dan Pesanan selesai/diterima pembeli
    ;(orders || []).forEach((order) => {
      if (!order?.order_id) {
        return
      }
      const buyerLabel =
        order.buyer_name || order.delivery_location_name || 'Pembeli'
      const itemSummary = summarizeOrderItems(order)

      if (order.delivery_status === 'MENUNGGU_NEGOSIASI') {
        items.push({
          id: `api:hub:preorder:${order.order_id}`,
          role: 'hub',
          source: 'api',
          type: 'warning',
          categoryLabel: 'Pre-Order',
          title: `Pre-order ${order.order_id} menunggu negosiasi`,
          message: `${buyerLabel}${itemSummary ? ` · ${itemSummary}` : ''}. Hubungi pembeli via WhatsApp untuk sepakati harga.`,
          route: `/hub/negosiasi?order_id=${encodeURIComponent(order.order_id)}`,
          timestamp: order.created_at || simulatedNowIso,
          recordedAtMs: 0,
        })
      } else if (
        order.delivery_status === 'SEDANG_DISIAPKAN' ||
        order.delivery_status === 'SIAP_DIKIRIM'
      ) {
        items.push({
          id: `api:hub:order-active:${order.order_id}`,
          role: 'hub',
          source: 'api',
          type: 'order',
          categoryLabel: 'Pesanan Masuk',
          title: `Pesanan masuk ${order.order_id}`,
          message: `${buyerLabel}${itemSummary ? ` · ${itemSummary}` : ''} (${order.delivery_status === 'SIAP_DIKIRIM' ? 'siap dikirim' : 'perlu disiapkan'}).`,
          route: '/hub/operasional',
          timestamp: order.created_at || simulatedNowIso,
          recordedAtMs: 0,
        })
      } else if (order.delivery_status === 'SELESAI') {
        items.push({
          id: `api:hub:order-done:${order.order_id}`,
          role: 'hub',
          source: 'api',
          type: 'success',
          categoryLabel: 'Selesai',
          title: `Pesanan ${order.order_id} diterima pembeli`,
          message: `${buyerLabel} telah mengonfirmasi penerimaan${itemSummary ? ` (${itemSummary})` : ''}.`,
          route: '/hub/operasional',
          timestamp:
            order.received_at ||
            order.updated_at ||
            order.created_at ||
            simulatedNowIso,
          recordedAtMs: 0,
        })
      }
    })

    return items
  }, [batches, recommendations, orders, simulatedNowIso])

  // 2. Notifikasi otomatis dari data API untuk Pembeli
  const buyerApiNotifications = useMemo(() => {
    const items = []

    ;(orders || []).forEach((order) => {
      if (!order?.order_id) {
        return
      }
      const itemSummary = summarizeOrderItems(order)

      if (order.delivery_status === 'SEDANG_DISIAPKAN') {
        items.push({
          id: `api:buyer:order:${order.order_id}:SEDANG_DISIAPKAN`,
          role: 'buyer',
          source: 'api',
          type: 'order',
          categoryLabel: 'Disiapkan',
          title: `Pesanan ${order.order_id} sedang disiapkan`,
          message: `${itemSummary ? `${itemSummary} · ` : ''}Pengelola hub sedang menyiapkan dan menimbang pesanan Anda.`,
          route: '/pembeli/pesanan',
          timestamp: order.updated_at || order.created_at || simulatedNowIso,
          recordedAtMs: 0,
        })
      } else if (order.delivery_status === 'SIAP_DIKIRIM') {
        items.push({
          id: `api:buyer:order:${order.order_id}:SIAP_DIKIRIM`,
          role: 'buyer',
          source: 'api',
          type: 'info',
          categoryLabel: 'Menunggu Dikirim',
          title: `Pesanan ${order.order_id} siap dikirim`,
          message: `${itemSummary ? `${itemSummary} · ` : ''}Pesanan sudah siap di hub dan menunggu keberangkatan armada.`,
          route: '/pembeli/pesanan',
          timestamp: order.updated_at || order.created_at || simulatedNowIso,
          recordedAtMs: 0,
        })
      } else if (order.delivery_status === 'SEDANG_DIKIRIM') {
        const isArrived =
          order.arrived_at !== null && order.arrived_at !== undefined
        items.push({
          id: `api:buyer:order:${order.order_id}:SEDANG_DIKIRIM${isArrived ? ':arrived' : ''}`,
          role: 'buyer',
          source: 'api',
          type: isArrived ? 'warning' : 'plan',
          categoryLabel: isArrived ? 'Telah Tiba' : 'Sedang Dikirim',
          title: isArrived
            ? `Pesanan ${order.order_id} telah tiba`
            : `Pesanan ${order.order_id} sedang dikirim`,
          message: isArrived
            ? `${itemSummary ? `${itemSummary} · ` : ''}Periksa barang dan tekan Konfirmasi Diterima di Pesanan Saya.`
            : `${itemSummary ? `${itemSummary} · ` : ''}Armada sedang dalam perjalanan menuju lokasi Anda.`,
          route: '/pembeli/pesanan',
          timestamp:
            order.arrived_at ||
            order.updated_at ||
            order.created_at ||
            simulatedNowIso,
          recordedAtMs: 0,
        })
      } else if (order.delivery_status === 'SELESAI') {
        items.push({
          id: `api:buyer:order:${order.order_id}:SELESAI`,
          role: 'buyer',
          source: 'api',
          type: 'success',
          categoryLabel: 'Selesai',
          title: `Pesanan ${order.order_id} selesai diterima`,
          message: `${itemSummary ? `${itemSummary} · ` : ''}Terima kasih telah mengonfirmasi penerimaan pesanan.`,
          route: '/pembeli/pesanan',
          timestamp:
            order.received_at ||
            order.updated_at ||
            order.created_at ||
            simulatedNowIso,
          recordedAtMs: 0,
        })
      }
    })

    return items
  }, [orders, simulatedNowIso])

  const mergeAndSortRoleItems = useCallback(
    (apiItems, role) => {
      const localForRole = localActivities.filter((item) => item.role === role)
      const byId = new Map()

      apiItems.forEach((item) => {
        byId.set(item.id, {
          ...item,
          isRead: readIdsSet.has(item.id),
        })
      })

      localForRole.forEach((item) => {
        byId.set(item.id, {
          ...item,
          isRead: readIdsSet.has(item.id),
        })
      })

      return Array.from(byId.values()).sort((a, b) => {
        const timeDiff =
          parseTimestampMs(b.timestamp) - parseTimestampMs(a.timestamp)
        if (timeDiff !== 0) {
          return timeDiff
        }
        return Number(b.recordedAtMs || 0) - Number(a.recordedAtMs || 0)
      })
    },
    [localActivities, readIdsSet]
  )

  const hubNotifications = useMemo(
    () => mergeAndSortRoleItems(hubApiNotifications, 'hub'),
    [mergeAndSortRoleItems, hubApiNotifications]
  )

  const buyerNotifications = useMemo(
    () => mergeAndSortRoleItems(buyerApiNotifications, 'buyer'),
    [mergeAndSortRoleItems, buyerApiNotifications]
  )

  const hubUnreadCount = useMemo(
    () => hubNotifications.filter((item) => !item.isRead).length,
    [hubNotifications]
  )

  const buyerUnreadCount = useMemo(
    () => buyerNotifications.filter((item) => !item.isRead).length,
    [buyerNotifications]
  )

  const pushActivity = useCallback(
    ({
      role = 'hub',
      title,
      message = '',
      type = 'info',
      route = '',
      categoryLabel = '',
    }) => {
      const cleanTitle = String(title || '').trim()
      if (!cleanTitle) {
        return null
      }
      const normalizedRole = role === 'buyer' ? 'buyer' : 'hub'
      const nowMs = Date.now()
      const id = `act:${normalizedRole}:${nowMs}:${activitySeqRef.current++}`
      const entry = {
        id,
        role: normalizedRole,
        source: 'activity',
        type: type || 'info',
        categoryLabel: String(categoryLabel || '').trim() || 'Aktivitas',
        title: cleanTitle,
        message: String(message || '').trim(),
        route: String(route || '').trim(),
        timestamp: simulatedNowRef.current || new Date(nowMs).toISOString(),
        recordedAtMs: nowMs,
      }

      setStorageState((prev) => {
        const baseActivities =
          prev.resetEpoch === demoResetTrigger ? prev.activities : []
        const baseReadIds =
          prev.resetEpoch === demoResetTrigger ? prev.readIds : []
        const nextActivities = [entry, ...baseActivities].slice(
          0,
          MAX_LOCAL_ACTIVITIES
        )
        persistJson(ACTIVITIES_STORAGE_KEY, nextActivities)
        return {
          resetEpoch: demoResetTrigger,
          activities: nextActivities,
          readIds: baseReadIds,
        }
      })

      return id
    },
    [demoResetTrigger]
  )

  const markAsRead = useCallback(
    (id) => {
      if (!id) {
        return
      }
      setStorageState((prev) => {
        const baseActivities =
          prev.resetEpoch === demoResetTrigger ? prev.activities : []
        const baseReadIds =
          prev.resetEpoch === demoResetTrigger ? prev.readIds : []
        if (baseReadIds.includes(id)) {
          return prev
        }
        const nextReadIds = [...baseReadIds, id]
        persistJson(READ_IDS_STORAGE_KEY, nextReadIds)
        return {
          resetEpoch: demoResetTrigger,
          activities: baseActivities,
          readIds: nextReadIds,
        }
      })
    },
    [demoResetTrigger]
  )

  const markAllAsRead = useCallback(
    (role) => {
      const targetList =
        role === 'buyer' ? buyerNotifications : hubNotifications
      const idsToAdd = targetList
        .filter((item) => !item.isRead)
        .map((item) => item.id)
      if (idsToAdd.length === 0) {
        return
      }
      setStorageState((prev) => {
        const baseActivities =
          prev.resetEpoch === demoResetTrigger ? prev.activities : []
        const baseReadIds =
          prev.resetEpoch === demoResetTrigger ? prev.readIds : []
        const merged = Array.from(new Set([...baseReadIds, ...idsToAdd]))
        persistJson(READ_IDS_STORAGE_KEY, merged)
        return {
          resetEpoch: demoResetTrigger,
          activities: baseActivities,
          readIds: merged,
        }
      })
    },
    [buyerNotifications, hubNotifications, demoResetTrigger]
  )

  const clearInbox = useCallback(() => {
    setStorageState({
      resetEpoch: demoResetTrigger,
      activities: [],
      readIds: [],
    })
    removeStoredKey(ACTIVITIES_STORAGE_KEY)
    removeStoredKey(READ_IDS_STORAGE_KEY)
  }, [demoResetTrigger])

  const getNotifications = useCallback(
    (role) => (role === 'buyer' ? buyerNotifications : hubNotifications),
    [buyerNotifications, hubNotifications]
  )

  const getUnreadCount = useCallback(
    (role) => (role === 'buyer' ? buyerUnreadCount : hubUnreadCount),
    [buyerUnreadCount, hubUnreadCount]
  )

  const value = useMemo(
    () => ({
      hubNotifications,
      buyerNotifications,
      hubUnreadCount,
      buyerUnreadCount,
      simulatedNowIso,
      getNotifications,
      getUnreadCount,
      pushActivity,
      markAsRead,
      markAllAsRead,
      clearInbox,
    }),
    [
      hubNotifications,
      buyerNotifications,
      hubUnreadCount,
      buyerUnreadCount,
      simulatedNowIso,
      getNotifications,
      getUnreadCount,
      pushActivity,
      markAsRead,
      markAllAsRead,
      clearInbox,
    ]
  )

  return <InboxContext.Provider value={value}>{children}</InboxContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useInbox() {
  const ctx = useContext(InboxContext)
  if (!ctx) {
    throw new Error('useInbox harus digunakan di dalam InboxProvider.')
  }
  return ctx
}
