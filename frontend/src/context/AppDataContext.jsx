import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  getAiRecommendations,
  getBatches,
  getEnvironment,
  getHealth,
  getOperations,
  getOrders,
  isHealthDegraded,
} from '../services/api'

const ROLE_STORAGE_KEY = 'coldchain_active_role'
const BUYER_PROFILE_STORAGE_KEY = 'coldchain_buyer_profile'

const AppDataContext = createContext(null)

function readStoredRole() {
  try {
    return window.localStorage.getItem(ROLE_STORAGE_KEY) || null
  } catch {
    return null
  }
}

function readStoredBuyerProfile() {
  try {
    const raw = window.localStorage.getItem(BUYER_PROFILE_STORAGE_KEY)
    if (!raw) {
      return { buyer_name: '', recipient_phone: '' }
    }
    const parsed = JSON.parse(raw)
    return {
      buyer_name: parsed?.buyer_name || '',
      recipient_phone: parsed?.recipient_phone || '',
    }
  } catch {
    return { buyer_name: '', recipient_phone: '' }
  }
}

export function AppDataProvider({ children }) {
  const [role, setRoleState] = useState(readStoredRole)
  const [buyerProfile, setBuyerProfileState] = useState(readStoredBuyerProfile)

  const [environment, setEnvironment] = useState(null)
  const [health, setHealth] = useState(null)
  const [batches, setBatches] = useState([])
  const [recommendations, setRecommendations] = useState([])
  const [orders, setOrders] = useState([])
  const [operations, setOperations] = useState([])

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshTrigger, setRefreshTrigger] = useState(0)
  const [isDemoControlOpen, setIsDemoControlOpen] = useState(false)
  const [toasts, setToasts] = useState([])

  const toastSeqRef = useRef(1)
  const hasLoadedOnceRef = useRef(false)

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const showToast = useCallback(
    (message, variant = 'info', durationMs = 4500) => {
      if (!message) {
        return
      }
      const id = toastSeqRef.current++
      setToasts((prev) => [...prev, { id, message: String(message), variant }])
      if (durationMs > 0) {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((item) => item.id !== id))
        }, durationMs)
      }
    },
    []
  )

  const handleApiError = useCallback(
    (error, fallbackMessage = 'Terjadi kesalahan saat memproses permintaan.') => {
      const detail =
        (typeof error?.detail === 'string' && error.detail) ||
        (typeof error?.message === 'string' && error.message) ||
        fallbackMessage
      showToast(detail, 'error', 6000)
      return detail
    },
    [showToast]
  )

  const setRole = useCallback((nextRole) => {
    setRoleState(nextRole)
    try {
      if (nextRole) {
        window.localStorage.setItem(ROLE_STORAGE_KEY, nextRole)
      } else {
        window.localStorage.removeItem(ROLE_STORAGE_KEY)
      }
    } catch {
      // Abaikan kegagalan storage pada mode privat
    }
  }, [])

  const setBuyerProfile = useCallback((profile) => {
    setBuyerProfileState((prev) => {
      const merged = {
        buyer_name: profile?.buyer_name ?? prev.buyer_name ?? '',
        recipient_phone: profile?.recipient_phone ?? prev.recipient_phone ?? '',
      }
      try {
        window.localStorage.setItem(
          BUYER_PROFILE_STORAGE_KEY,
          JSON.stringify(merged)
        )
      } catch {
        // Abaikan kegagalan storage pada mode privat
      }
      return merged
    })
  }, [])

  const refreshAllData = useCallback(async () => {
    if (!hasLoadedOnceRef.current) {
      setLoading(true)
    } else {
      setRefreshing(true)
    }

    try {
      const [envData, batchData, recData, orderData, opsData, healthData] =
        await Promise.all([
          getEnvironment(),
          getBatches(),
          getAiRecommendations(),
          getOrders(),
          getOperations(),
          getHealth().catch(() => null),
        ])

      setEnvironment(envData)
      setHealth(healthData)
      if (healthData && isHealthDegraded(healthData)) {
        showToast(
          'Status kesehatan server bermasalah (degraded / database tidak tersedia).',
          'error',
          6000
        )
      }
      setBatches(Array.isArray(batchData) ? batchData : [])
      setRecommendations(Array.isArray(recData) ? recData : [])
      setOrders(Array.isArray(orderData) ? orderData : [])
      setOperations(Array.isArray(opsData) ? opsData : [])
      hasLoadedOnceRef.current = true
      setRefreshTrigger((prev) => prev + 1)
    } catch (error) {
      handleApiError(error, 'Gagal memuat data ColdChain OS.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [handleApiError, showToast])

  useEffect(() => {
    let cancelled = false

    async function loadInitialData() {
      try {
        const [envData, batchData, recData, orderData, opsData, healthData] =
          await Promise.all([
            getEnvironment(),
            getBatches(),
            getAiRecommendations(),
            getOrders(),
            getOperations(),
            getHealth().catch(() => null),
          ])

        if (cancelled) {
          return
        }
        setEnvironment(envData)
        setHealth(healthData)
        if (healthData && isHealthDegraded(healthData)) {
          showToast(
            'Status kesehatan server bermasalah (degraded / database tidak tersedia).',
            'error',
            6000
          )
        }
        setBatches(Array.isArray(batchData) ? batchData : [])
        setRecommendations(Array.isArray(recData) ? recData : [])
        setOrders(Array.isArray(orderData) ? orderData : [])
        setOperations(Array.isArray(opsData) ? opsData : [])
        hasLoadedOnceRef.current = true
        setRefreshTrigger((prev) => prev + 1)
      } catch (error) {
        if (!cancelled) {
          handleApiError(error, 'Gagal memuat data ColdChain OS.')
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    loadInitialData()
    return () => {
      cancelled = true
    }
  }, [handleApiError, showToast])

  const openDemoControl = useCallback(() => setIsDemoControlOpen(true), [])
  const closeDemoControl = useCallback(() => setIsDemoControlOpen(false), [])

  const isServerDegraded = useMemo(
    () => (health ? isHealthDegraded(health) : false),
    [health]
  )

  const value = useMemo(
    () => ({
      role,
      setRole,
      buyerProfile,
      setBuyerProfile,
      environment,
      health,
      isServerDegraded,
      batches,
      recommendations,
      orders,
      operations,
      loading,
      refreshing,
      refreshTrigger,
      refreshAllData,
      triggerRefresh: refreshAllData,
      isDemoControlOpen,
      openDemoControl,
      closeDemoControl,
      toasts,
      showToast,
      dismissToast,
      handleApiError,
    }),
    [
      role,
      setRole,
      buyerProfile,
      setBuyerProfile,
      environment,
      health,
      isServerDegraded,
      batches,
      recommendations,
      orders,
      operations,
      loading,
      refreshing,
      refreshTrigger,
      refreshAllData,
      isDemoControlOpen,
      openDemoControl,
      closeDemoControl,
      toasts,
      showToast,
      dismissToast,
      handleApiError,
    ]
  )

  return (
    <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAppData() {
  const ctx = useContext(AppDataContext)
  if (!ctx) {
    throw new Error('useAppData harus digunakan di dalam AppDataProvider.')
  }
  return ctx
}
