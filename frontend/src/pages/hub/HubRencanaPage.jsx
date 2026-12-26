import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, ChevronLeft } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import {
  approveRecommendation,
  dispatchRecommendation,
  generateRecommendation,
  getAiRecommendations,
  getOrders,
} from '../../services/api'
import {
  formatRupiah,
  formatWeight,
  formatWitaDate,
  formatWitaDateTime,
  formatWitaTime,
} from '../../utils/formatters'
import AiBadge from '../../components/ui/AiBadge'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import RejectRecommendationModal from '../../components/hub/rencana/RejectRecommendationModal'

const STATUS_BADGE_LABELS = {
  MENUNGGU_PERSETUJUAN: 'MENUNGGU PERSETUJUAN',
  DIREVISI_AI: 'DIREVISI AI',
  DISETUJUI: 'DISETUJUI',
  BERJALAN: 'BERJALAN',
  SELESAI: 'SELESAI',
  DITOLAK: 'DITOLAK',
}

const TRIGGER_LABELS = {
  ALOKASI_BATCH: 'alokasi batch',
  PESANAN: 'pesanan',
  WAKTU: 'waktu',
  MANUAL: 'manual',
}

const STOP_TYPE_LABELS = {
  HUB: 'HUB',
  COLD_STORAGE: 'COLD STORAGE',
  PEMBELI: 'PEMBELI',
  ARMADA_EKSPOR: 'ARMADA EKSPOR',
}

const WAITING_STATUSES = ['MENUNGGU_PERSETUJUAN', 'DIREVISI_AI', 'DISETUJUI']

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
 * Format jam WITA menjadi "HH.mm" persis wireframe (menggunakan formatWitaTime).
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
 * Format tanggal rencana dengan nama hari WITA (mis. "Sabtu, 21 Des 2026").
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
 * Format tanggal ringkas mobile dengan nama hari singkat (mis. "Sab, 21 Des 2026").
 */
function formatTripHeaderDateShort(tripDate) {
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
    weekday: 'short',
    timeZone: 'Asia/Makassar',
  }).format(parsed)
  return `${weekday}, ${formatWitaDate(tripDate)}`
}

function formatShortBatchId(batchId) {
  return String(batchId || '').replace(/^BATCH-/, '')
}

function formatShortOrderId(orderId) {
  const str = String(orderId || '')
  const match = str.match(/^ORD-\d{8}-(\d+)$/)
  if (match) {
    return `ORD-${match[1]}`
  }
  return str
}

function formatKgNumber(kg) {
  const num = Number(kg)
  if (!Number.isFinite(num)) {
    return '0'
  }
  const normalized = Math.round(num * 100) / 100
  return normalized.toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })
}

/**
 * Ringkasan muatan ringkas khusus kartu stop mobile (persis wireframe Linimasa).
 */
function formatMobileStopSummary(stop) {
  const loads = Array.isArray(stop.loads) ? stop.loads : []
  const unloads = Array.isArray(stop.unloads) ? stop.unloads : []
  const isFinalReturnHub =
    stop.leg === 'RETURN' &&
    stop.stop_type === 'HUB' &&
    loads.length === 0 &&
    unloads.length === 0

  if (isFinalReturnHub) {
    return ['Kembali · rencana selesai']
  }

  const lines = []
  if (loads.length > 0) {
    if (stop.stop_type === 'HUB' && loads.length > 1) {
      const weights = loads
        .map((c) => formatKgNumber(c.actual_qty_kg ?? c.qty_kg))
        .join(' + ')
      lines.push(`Muat ${weights} kg`)
    } else {
      const parts = loads.map((c) => {
        const qty = formatWeight(c.actual_qty_kg ?? c.qty_kg)
        const batchShort = formatShortBatchId(c.batch_id)
        const orderPart = c.order_id
          ? ` (${formatShortOrderId(c.order_id)})`
          : ''
        return `${qty} ${batchShort}${orderPart}`
      })
      lines.push(`Muat ${parts.join(' · ')}`)
    }
  }
  if (unloads.length > 0) {
    const parts = unloads.map((c) => {
      const qty = formatWeight(c.actual_qty_kg ?? c.qty_kg)
      const target = c.order_id
        ? formatShortOrderId(c.order_id)
        : formatShortBatchId(c.batch_id)
      return `${qty} ${target}`
    })
    lines.push(`Bongkar ${parts.join(' · ')}`)
  }
  return lines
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

/**
 * Halaman Pengelola Hub – Rencana Pengiriman AI (`/hub/rencana`).
 * Mengikuti wireframe Rencana Pengiriman – Detail & Rencana – Tolak.
 */
export default function HubRencanaPage() {
  const {
    recommendations: contextRecommendations,
    orders: contextOrders,
    loading: contextLoading,
    refreshTrigger,
    triggerRefresh,
    showToast,
    handleApiError,
  } = useAppData()

  const [searchParams, setSearchParams] = useSearchParams()
  const replanParam = searchParams.get('replan')

  const [recommendations, setRecommendations] = useState(
    contextRecommendations || []
  )
  const [orders, setOrders] = useState(contextOrders || [])
  const [pageLoading, setPageLoading] = useState(true)

  const [userSelectedTab, setUserSelectedTab] = useState(null)
  const [userSelectedRecId, setUserSelectedRecId] = useState(null)
  const [instruction, setInstruction] = useState('')
  const [busyAction, setBusyAction] = useState(null)
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false)
  const [mobileSubView, setMobileSubView] = useState(null)
  // Simpan riwayat diskusi rencana yang kehabisan alternatif agar tetap tampil setelah dipulihkan/disetujui
  const [carriedDiscussionByRecId, setCarriedDiscussionByRecId] = useState({})

  const instructionInputRef = useRef(null)
  const tabletInstructionInputRef = useRef(null)
  const focusedReplanRef = useRef(null)

  useEffect(() => {
    if (!mobileSubView || isRejectModalOpen) {
      return undefined
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setMobileSubView(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileSubView, isRejectModalOpen])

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

  // Rencana target dari query parameter ?replan=<id> (dari tombol "Susun Ulang" di Beranda)
  const replanTarget = useMemo(() => {
    if (!replanParam) {
      return null
    }
    return (
      recommendations.find((rec) => rec.recommendation_id === replanParam) ||
      null
    )
  }, [replanParam, recommendations])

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
      if (window.innerWidth < 768) {
        setMobileSubView('jejak')
        return
      }
      const targetInput =
        window.innerWidth < 1024
          ? tabletInstructionInputRef.current
          : instructionInputRef.current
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

  // Rencana DITOLAK yang masih memiliki rute layak dan belum digantikan rencana aktif lain tetap bisa dipulihkan/disetujui
  const isRecoverableRejectedPlan = useMemo(() => {
    if (!selectedRec || selectedRec.status !== 'DITOLAK') {
      return false
    }
    const hasStops =
      Array.isArray(selectedRec.stops) && selectedRec.stops.length > 0
    if (!hasStops) {
      return false
    }
    const recOrderIds = new Set(selectedRec.order_ids || [])
    const recBatchIds = new Set(selectedRec.batch_ids || [])
    const hasConflictingActivePlan = recommendations.some((other) => {
      if (other.recommendation_id === selectedRec.recommendation_id) {
        return false
      }
      if (
        ![
          'MENUNGGU_PERSETUJUAN',
          'DIREVISI_AI',
          'DISETUJUI',
          'BERJALAN',
        ].includes(other.status)
      ) {
        return false
      }
      const orderConflict = (other.order_ids || []).some((id) =>
        recOrderIds.has(id)
      )
      const batchConflict = (other.batch_ids || []).some((id) =>
        recBatchIds.has(id)
      )
      return orderConflict || batchConflict
    })
    return !hasConflictingActivePlan
  }, [selectedRec, recommendations])

  const displayedDiscussionHistory = useMemo(() => {
    const nativeHistory = Array.isArray(selectedRec?.discussion_history)
      ? selectedRec.discussion_history
      : []
    const carriedHistory = selectedRec?.recommendation_id
      ? carriedDiscussionByRecId[selectedRec.recommendation_id] || []
      : []
    if (carriedHistory.length === 0) {
      return nativeHistory
    }
    return [...carriedHistory, ...nativeHistory]
  }, [selectedRec, carriedDiscussionByRecId])

  const hasNoAlternativeReply = useMemo(
    () =>
      displayedDiscussionHistory.some(
        (entry) =>
          entry.role === 'AI' &&
          String(entry.message || '')
            .toLowerCase()
            .includes('tidak tersedia alternatif')
      ),
    [displayedDiscussionHistory]
  )

  const canApprovePlan = Boolean(isEditableDraft || isRecoverableRejectedPlan)
  const canEditOrRestorePlan = Boolean(
    isEditableDraft || isRecoverableRejectedPlan
  )

  const recoveryNoticeText = isRecoverableRejectedPlan
    ? hasNoAlternativeReply
      ? 'Alternatif baru sudah tidak tersedia. Anda tetap dapat menyetujui rencana layak terakhir ini atau memulihkannya sebagai draf aktif.'
      : 'Rencana ini berstatus ditolak tanpa rencana pengganti aktif. Anda dapat langsung menyetujui rencana layak terakhir ini atau memulihkannya.'
    : null

  const clearReplanParam = () => {
    if (searchParams.has('replan')) {
      const next = new URLSearchParams(searchParams)
      next.delete('replan')
      setSearchParams(next, { replace: true })
    }
  }

  const handleSelectTab = (tabId) => {
    clearReplanParam()
    setUserSelectedTab(tabId)
    const list = groupedRecs[tabId] || []
    setUserSelectedRecId(list[0]?.recommendation_id || null)
  }

  const handleApprove = async () => {
    if (!selectedRec) {
      return
    }
    setBusyAction('approve')
    try {
      let targetRecId = selectedRec.recommendation_id
      let restoredFromRejected = false

      // Jika status sudah DITOLAK karena kehabisan alternatif, pulihkan dulu draf layak terakhir via generateRecommendation
      if (isRecoverableRejectedPlan) {
        const restored = await generateRecommendation({
          trip_date: selectedRec.trip_date,
          vehicle_id: selectedRec.vehicle?.vehicle_id || undefined,
        })
        targetRecId = restored.recommendation_id
        restoredFromRejected = true
        if (displayedDiscussionHistory.length > 0) {
          setCarriedDiscussionByRecId((prev) => ({
            ...prev,
            [restored.recommendation_id]: displayedDiscussionHistory,
          }))
        }
      }

      const updated = await approveRecommendation(targetRecId)
      clearReplanParam()
      await triggerRefresh()
      setUserSelectedTab('MENUNGGU')
      setUserSelectedRecId(updated.recommendation_id)
      showToast(
        restoredFromRejected
          ? `Rencana layak terakhir dipulihkan sebagai ${updated.recommendation_id} dan disetujui. Pastikan pesanan muatan hub berstatus Siap Dikirim sebelum berangkat.`
          : `Rencana ${updated.recommendation_id} disetujui. Pastikan pesanan muatan hub berstatus Siap Dikirim sebelum berangkat.`,
        'success'
      )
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
      clearReplanParam()
      await triggerRefresh()
      setUserSelectedTab('BERJALAN')
      setUserSelectedRecId(updated.recommendation_id)
      showToast(
        `Rencana ${updated.recommendation_id} diberangkatkan. ETA seluruh stop telah diperbarui.`,
        'success'
      )
    } catch (error) {
      handleApiError(error)
    } finally {
      setBusyAction(null)
    }
  }

  const handleReplan = async () => {
    if (!selectedRec) {
      return
    }
    const trimmed = instruction.trim()
    if (trimmed.length > 300) {
      showToast('Instruksi maksimal 300 karakter.', 'error')
      return
    }

    setBusyAction('replan')
    try {
      const generated = await generateRecommendation({
        trip_date: selectedRec.trip_date,
        instruction: trimmed || undefined,
        replace_recommendation_id: selectedRec.recommendation_id,
      })
      setInstruction('')
      setMobileSubView(null)
      clearReplanParam()
      await triggerRefresh()
      setUserSelectedTab('MENUNGGU')
      setUserSelectedRecId(generated.recommendation_id)
      showToast(
        `Rencana baru ${generated.recommendation_id} berhasil disusun ulang.`,
        'success'
      )
    } catch (error) {
      handleApiError(error)
    } finally {
      setBusyAction(null)
    }
  }

  const handleRestoreLastPlan = async () => {
    if (!selectedRec) {
      return
    }
    const trimmed = instruction.trim()
    if (trimmed.length > 300) {
      showToast('Instruksi maksimal 300 karakter.', 'error')
      return
    }

    setBusyAction('restore')
    try {
      const restored = await generateRecommendation({
        trip_date: selectedRec.trip_date,
        vehicle_id: selectedRec.vehicle?.vehicle_id || undefined,
        instruction: trimmed || undefined,
      })
      if (displayedDiscussionHistory.length > 0) {
        setCarriedDiscussionByRecId((prev) => ({
          ...prev,
          [restored.recommendation_id]: displayedDiscussionHistory,
        }))
      }
      setInstruction('')
      setMobileSubView(null)
      clearReplanParam()
      await triggerRefresh()
      setUserSelectedTab('MENUNGGU')
      setUserSelectedRecId(restored.recommendation_id)
      showToast(
        `Rencana layak terakhir berhasil dipulihkan sebagai ${restored.recommendation_id}. Anda dapat langsung menyetujuinya.`,
        'success'
      )
    } catch (error) {
      handleApiError(error)
    } finally {
      setBusyAction(null)
    }
  }

  const handleRejected = async (updatedRec) => {
    clearReplanParam()
    await triggerRefresh()
    if (updatedRec?.recommendation_id) {
      setUserSelectedTab(getTabForStatus(updatedRec.status))
      setUserSelectedRecId(updatedRec.recommendation_id)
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

  const renderStopCard = (stop) => {
    const loads = Array.isArray(stop.loads) ? stop.loads : []
    const unloads = Array.isArray(stop.unloads) ? stop.unloads : []
    const isCompleted = stop.status === 'SELESAI'
    const isFinalReturnHub =
      stop.leg === 'RETURN' &&
      stop.stop_type === 'HUB' &&
      loads.length === 0 &&
      unloads.length === 0

    return (
      <div
        key={stop.stop_id ?? `${stop.leg}-${stop.stop_no}`}
        className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 flex items-start gap-3"
      >
        {/* Bulatan bernomor */}
        <span
          aria-label={`Stop ${stop.stop_no}${isCompleted ? ' selesai' : ''}`}
          className={[
            'mt-0.5 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0',
            isCompleted
              ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--text-primary)]'
              : 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]',
          ].join(' ')}
        >
          {isCompleted ? <Check className="w-3.5 h-3.5" /> : stop.stop_no}
        </span>

        {/* Jam ETA */}
        <div className="w-11 shrink-0 pt-0.5">
          <p className="text-xs font-bold text-[var(--text-primary)] leading-tight tabular-nums">
            {formatClockDot(stop.eta)}
          </p>
          <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-secondary)]">
            ETA
          </p>
        </div>

        {/* Detail lokasi & muatan */}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge uppercase>
              {STOP_TYPE_LABELS[stop.stop_type] || stop.stop_type}
            </Badge>
            <span className="text-sm font-bold text-[var(--text-primary)]">
              {stop.location_name}
            </span>
            {isCompleted ? (
              <Badge variant="outline" uppercase className="ml-auto">
                SELESAI
              </Badge>
            ) : null}
          </div>

          {isFinalReturnHub ? (
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Kembali ke hub · rencana selesai saat truk tiba
            </p>
          ) : (
            <div className="space-y-0.5 text-xs text-[var(--text-secondary)] leading-relaxed">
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

  const renderMobileStopCard = (stop) => {
    const isCompleted = stop.status === 'SELESAI'
    const summaryLines = formatMobileStopSummary(stop)

    return (
      <div
        key={`mobile-stop-${stop.stop_id ?? `${stop.leg}-${stop.stop_no}`}`}
        className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 flex items-start gap-3"
      >
        <div className="flex items-center gap-2.5 shrink-0 pt-0.5">
          <span
            aria-label={`Stop ${stop.stop_no}${isCompleted ? ' selesai' : ''}`}
            className={[
              'w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0',
              isCompleted
                ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--text-primary)]'
                : 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]',
            ].join(' ')}
          >
            {isCompleted ? <Check className="w-3.5 h-3.5" /> : stop.stop_no}
          </span>

          <div className="w-11 shrink-0">
            <p className="text-sm font-bold text-[var(--text-primary)] leading-tight tabular-nums">
              {formatClockDot(stop.eta)}
            </p>
            <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-secondary)]">
              ETA
            </p>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              uppercase
              variant="outline"
              className="bg-[var(--badge-bg)] text-[10px] font-bold text-[var(--text-primary)] px-2.5 py-0.5"
            >
              {STOP_TYPE_LABELS[stop.stop_type] || stop.stop_type}
            </Badge>
            {isCompleted ? (
              <Badge uppercase variant="outline" className="text-[10px]">
                SELESAI
              </Badge>
            ) : null}
          </div>

          <p className="text-sm font-bold text-[var(--text-primary)] leading-snug">
            {stop.location_name}
          </p>

          {summaryLines.map((line, index) => (
            <p
              key={index}
              className="text-xs text-[var(--text-secondary)] leading-snug"
            >
              {line}
            </p>
          ))}
        </div>
      </div>
    )
  }

  const renderTabletStopCard = (stop) => {
    const loads = Array.isArray(stop.loads) ? stop.loads : []
    const unloads = Array.isArray(stop.unloads) ? stop.unloads : []
    const isCompleted = stop.status === 'SELESAI'
    const isFinalReturnHub =
      stop.leg === 'RETURN' &&
      stop.stop_type === 'HUB' &&
      loads.length === 0 &&
      unloads.length === 0

    return (
      <div
        key={`tablet-stop-${stop.stop_id ?? `${stop.leg}-${stop.stop_no}`}`}
        className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 flex items-start gap-2.5"
      >
        <span
          aria-label={`Stop ${stop.stop_no}${isCompleted ? ' selesai' : ''}`}
          className={[
            'mt-0.5 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0',
            isCompleted
              ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--text-primary)]'
              : 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]',
          ].join(' ')}
        >
          {isCompleted ? <Check className="w-3.5 h-3.5" /> : stop.stop_no}
        </span>

        <div className="w-10 shrink-0 pt-0.5">
          <p className="text-xs font-bold text-[var(--text-primary)] leading-tight tabular-nums">
            {formatClockDot(stop.eta)}
          </p>
          <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-secondary)]">
            ETA
          </p>
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge uppercase className="text-[10px] px-2 py-0.5">
              {STOP_TYPE_LABELS[stop.stop_type] || stop.stop_type}
            </Badge>
            <span className="text-xs font-bold text-[var(--text-primary)] leading-snug">
              {stop.location_name}
            </span>
            {isCompleted ? (
              <Badge
                variant="outline"
                uppercase
                className="ml-auto text-[10px] px-2 py-0.5"
              >
                SELESAI
              </Badge>
            ) : null}
          </div>

          {isFinalReturnHub ? (
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              Kembali ke hub · rencana selesai
            </p>
          ) : (
            <div className="space-y-0.5 text-[11px] text-[var(--text-secondary)] leading-relaxed">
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

  return (
    <div>
      {/* Tampilan Mobile (< md) persis wireframe Rencana – Ringkasan */}
      <div className="md:hidden space-y-4">
        {/* Header Ringkas Mobile */}
        <header className="space-y-0.5">
          <h1 className="text-[22px] font-bold tracking-tight text-[var(--text-primary)] leading-tight">
            Rencana Pengiriman
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {selectedRec
              ? `${selectedRec.recommendation_id} · ${formatTripHeaderDateShort(selectedRec.trip_date)}`
              : 'Hub Stroberi Bedugul'}
          </p>
        </header>

        {/* Tab Status Ringkas Mobile */}
        <div
          className="flex items-center gap-2 overflow-x-auto pb-0.5 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
          role="tablist"
          aria-label="Filter status rencana pengiriman"
        >
          {filterPills.map((pill) => {
            const isActive = activeTab === pill.id
            return (
              <button
                key={`mobile-tab-${pill.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleSelectTab(pill.id)}
                className={[
                  'shrink-0 whitespace-nowrap rounded-[var(--radius-pill)] border px-3.5 py-1.5 text-xs font-semibold transition-colors',
                  isActive
                    ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]',
                ].join(' ')}
              >
                {pill.label}
              </button>
            )
          })}
        </div>

        {/* Pemilih Rencana Mobile jika > 1 rencana di tab aktif */}
        {activeTabList.length > 1 ? (
          <div
            className="flex items-center gap-2 overflow-x-auto pb-0.5 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
            aria-label="Pilih rencana pengiriman"
          >
            {activeTabList.map((rec) => {
              const isSelected =
                selectedRec?.recommendation_id === rec.recommendation_id
              return (
                <button
                  key={`mobile-rec-${rec.recommendation_id}`}
                  type="button"
                  onClick={() => {
                    clearReplanParam()
                    setUserSelectedRecId(rec.recommendation_id)
                  }}
                  className={[
                    'shrink-0 whitespace-nowrap rounded-[var(--radius-pill)] border px-3 py-1 text-xs transition-colors',
                    isSelected
                      ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]',
                  ].join(' ')}
                >
                  {rec.recommendation_id} · {formatWitaDate(rec.trip_date)}
                </button>
              )
            })}
          </div>
        ) : null}

        {isLoading ? (
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-sm text-[var(--text-secondary)]">
            Memuat rencana pengiriman...
          </div>
        ) : !selectedRec ? (
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-1.5">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Belum ada rencana pada tab ini
            </h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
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
          <div className="space-y-3.5 pb-24">
            {/* Baris Status + Pemicu */}
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                uppercase
                variant="outline"
                className="bg-[var(--badge-bg)] text-[10px] font-bold text-[var(--text-primary)] px-2.5 py-1"
              >
                {STATUS_BADGE_LABELS[selectedRec.status] || selectedRec.status}
              </Badge>
              <span className="text-xs text-[var(--text-secondary)]">
                {selectedRec.created_by === 'SISTEM'
                  ? `Dibuat otomatis · pemicu ${TRIGGER_LABELS[selectedRec.trigger] || selectedRec.trigger || '-'}`
                  : 'Disusun ulang pengelola'}
              </span>
            </div>

            {/* Grid 6 Kartu Metrik 3x2 */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[var(--bg-subtle)] px-2.5 py-2.5">
                <p className="text-[11px] text-[var(--text-secondary)] leading-tight">
                  Biaya
                </p>
                <p className="mt-1 text-sm font-bold text-[var(--text-primary)] tabular-nums truncate">
                  {formatRupiah(selectedRec.metrics?.total_cost)}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--bg-subtle)] px-2.5 py-2.5">
                <p className="text-[11px] text-[var(--text-secondary)] leading-tight">
                  Per kg
                </p>
                <p className="mt-1 text-sm font-bold text-[var(--text-primary)] tabular-nums truncate">
                  {formatRupiah(selectedRec.metrics?.cost_per_kg)}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--bg-subtle)] px-2.5 py-2.5">
                <p className="text-[11px] text-[var(--text-secondary)] leading-tight">
                  Jarak
                </p>
                <p className="mt-1 text-sm font-bold text-[var(--text-primary)] tabular-nums">
                  {selectedRec.metrics?.total_distance_km ?? 0} km
                </p>
              </div>
              <div className="rounded-xl bg-[var(--bg-subtle)] px-2.5 py-2.5">
                <p className="text-[11px] text-[var(--text-secondary)] leading-tight">
                  Utilisasi berangkat
                </p>
                <p className="mt-1 text-sm font-bold text-[var(--text-primary)] tabular-nums">
                  {selectedRec.metrics?.outbound_load_utilization_percent ?? 0}%
                </p>
              </div>
              <div className="rounded-xl bg-[var(--bg-subtle)] px-2.5 py-2.5">
                <p className="text-[11px] text-[var(--text-secondary)] leading-tight">
                  Utilisasi pulang
                </p>
                <p className="mt-1 text-sm font-bold text-[var(--text-primary)] tabular-nums">
                  {selectedRec.metrics?.return_load_utilization_percent ?? 0}%
                </p>
              </div>
              <div className="rounded-xl bg-[var(--bg-subtle)] px-2.5 py-2.5">
                <p className="text-[11px] text-[var(--text-secondary)] leading-tight">
                  Hemat vs terpisah
                </p>
                <p className="mt-1 text-sm font-bold text-[var(--text-primary)] tabular-nums">
                  {selectedRec.metrics?.savings_vs_separate_trips_percent !==
                    null &&
                  selectedRec.metrics?.savings_vs_separate_trips_percent !==
                    undefined &&
                  Number.isFinite(
                    Number(selectedRec.metrics.savings_vs_separate_trips_percent)
                  )
                    ? `${selectedRec.metrics.savings_vs_separate_trips_percent}%`
                    : '—'}
                </p>
              </div>
            </div>

            {/* Kartu Alasan AI (dashed) */}
            <section className="rounded-2xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-surface)] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <AiBadge />
                {selectedRec.is_fallback_mode ? (
                  <Badge variant="outline" uppercase className="text-[10px]">
                    MODE CADANGAN
                  </Badge>
                ) : null}
              </div>
              <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
                Alasan AI
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {selectedRec.ai_explanation ||
                  'Rute, biaya, dan kapasitas dihitung secara deterministik oleh sistem.'}
              </p>
            </section>

            {/* 2 Tombol Outline Sejajar: Linimasa & Jejak AI */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setMobileSubView('linimasa')}
                className="rounded-xl border border-[var(--text-primary)] bg-[var(--bg-surface)] px-3 py-2.5 text-sm font-semibold text-[var(--text-primary)] flex items-center justify-center gap-1 active:bg-[var(--bg-subtle)]"
              >
                <span>
                  Linimasa ({(selectedRec.stops || []).length} stop)
                </span>
                <span aria-hidden="true">›</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileSubView('jejak')}
                className="rounded-xl border border-[var(--text-primary)] bg-[var(--bg-surface)] px-3 py-2.5 text-sm font-semibold text-[var(--text-primary)] flex items-center justify-center gap-1 active:bg-[var(--bg-subtle)]"
              >
                <span>Jejak AI</span>
                <span aria-hidden="true">›</span>
              </button>
            </div>

            {/* Kotak PERINGATAN (monokrom penuh) */}
            <section
              aria-label="Peringatan rencana pengiriman"
              className="rounded-2xl border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] p-3.5 flex items-start gap-2.5"
            >
              <Badge
                variant="outline"
                uppercase
                className="bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-primary)] shrink-0 mt-0.5"
              >
                PERINGATAN
              </Badge>
              <div className="text-xs leading-relaxed text-[var(--text-primary)] space-y-1">
                {Array.isArray(selectedRec.warnings) &&
                selectedRec.warnings.length > 0 ? (
                  <ul className="list-disc pl-4 space-y-1">
                    {selectedRec.warnings.map((warning, idx) => (
                      <li key={idx}>{warning}</li>
                    ))}
                  </ul>
                ) : !(
                    Array.isArray(selectedRec.unassigned_items) &&
                    selectedRec.unassigned_items.length > 0
                  ) ? (
                  <p className="text-[var(--text-secondary)]">
                    Tidak ada peringatan.
                  </p>
                ) : null}

                {Array.isArray(selectedRec.unassigned_items) &&
                selectedRec.unassigned_items.length > 0 ? (
                  <div
                    className={[
                      'space-y-1',
                      Array.isArray(selectedRec.warnings) &&
                      selectedRec.warnings.length > 0
                        ? 'pt-1 mt-1 border-t border-[var(--border-default)]'
                        : '',
                    ].join(' ')}
                  >
                    <p className="font-semibold">
                      Item belum tertampung (
                      {selectedRec.unassigned_items.length}):
                    </p>
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[var(--text-secondary)]">
                      {selectedRec.unassigned_items.map((item, idx) => (
                        <li key={`mobile-unassigned-${item.type}-${item.id}-${idx}`}>
                          <span className="font-semibold text-[var(--text-primary)]">
                            {item.id}
                          </span>
                          : {item.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </section>

            {/* Blok Aksi Keputusan di Bawah Halaman */}
            <section
              aria-label="Keputusan Anda"
              className="pt-4 mt-2 border-t border-[var(--border-default)] space-y-2.5"
            >
              {recoveryNoticeText ? (
                <div className="rounded-xl border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-3 py-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
                  {recoveryNoticeText}
                </div>
              ) : null}

              <div className="grid grid-cols-3 gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!isEditableDraft || Boolean(busyAction)}
                  onClick={() => setIsRejectModalOpen(true)}
                  className="rounded-xl py-2.5 text-sm font-semibold"
                >
                  Tolak
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={
                    isRecoverableRejectedPlan
                      ? busyAction === 'restore'
                      : busyAction === 'replan'
                  }
                  disabled={!canEditOrRestorePlan || Boolean(busyAction)}
                  onClick={
                    isRecoverableRejectedPlan
                      ? handleRestoreLastPlan
                      : handleReplan
                  }
                  className="rounded-xl py-2.5 text-xs font-semibold px-2"
                >
                  {isRecoverableRejectedPlan ? 'Pulihkan' : 'Susun Ulang'}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  loading={busyAction === 'approve'}
                  disabled={!canApprovePlan || Boolean(busyAction)}
                  onClick={handleApprove}
                  className="rounded-xl py-2.5 text-sm font-semibold"
                >
                  Setujui
                </Button>
              </div>

              {hubDispatchCheck.canDispatch ? (
                <Button
                  variant="primary"
                  fullWidth
                  loading={busyAction === 'dispatch'}
                  disabled={Boolean(busyAction)}
                  onClick={handleDispatch}
                  className="rounded-xl py-3 text-sm font-semibold"
                >
                  Berangkat
                </Button>
              ) : (
                <Button
                  variant="outline"
                  fullWidth
                  disabled
                  className="rounded-xl py-3 text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Berangkat (aktif setelah disetujui &amp; Siap Dikirim)
                </Button>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Sub-layar Penuh Mobile: Linimasa Dua Arah */}
      {mobileSubView === 'linimasa' && selectedRec ? (
        <div
          className="fixed inset-0 z-40 bg-[var(--bg-surface)] flex flex-col md:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-linimasa-title"
        >
          <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3">
            <button
              type="button"
              onClick={() => setMobileSubView(null)}
              aria-label="Kembali ke ringkasan rencana"
              className="w-10 h-10 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] flex items-center justify-center text-[var(--text-primary)] shrink-0"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2
                id="mobile-linimasa-title"
                className="text-lg font-bold tracking-tight text-[var(--text-primary)] leading-tight"
              >
                Linimasa
              </h2>
              <p className="text-xs text-[var(--text-secondary)] truncate">
                {selectedRec.recommendation_id} · berangkat{' '}
                {formatClockDot(
                  selectedRec.dispatched_at || selectedRec.departure_time
                )}{' '}
                · kembali {formatClockDot(selectedRec.estimated_return_time)}
              </p>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5 pb-10">
            {/* Grup BERANGKAT */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="w-4 h-0.5 bg-[var(--text-primary)]"
                />
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  BERANGKAT
                </span>
              </div>
              <div className="space-y-2.5">
                {outboundStops.map(renderMobileStopCard)}
              </div>
            </div>

            {/* Grup PULANG */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="w-4 h-0.5 bg-[var(--text-primary)]"
                />
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  PULANG
                </span>
              </div>
              <div className="space-y-2.5">
                {returnStops.map(renderMobileStopCard)}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Sub-layar Penuh Mobile: Jejak Keputusan AI & Diskusi */}
      {mobileSubView === 'jejak' && selectedRec ? (
        <div
          className="fixed inset-0 z-40 bg-[var(--bg-surface)] flex flex-col md:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-jejak-ai-title"
        >
          <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3">
            <button
              type="button"
              onClick={() => setMobileSubView(null)}
              aria-label="Kembali ke ringkasan rencana"
              className="w-10 h-10 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] flex items-center justify-center text-[var(--text-primary)] shrink-0"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2
                id="mobile-jejak-ai-title"
                className="text-lg font-bold tracking-tight text-[var(--text-primary)] leading-tight"
              >
                Jejak Keputusan AI
              </h2>
              <p className="text-xs text-[var(--text-secondary)] truncate">
                {selectedRec.recommendation_id}
              </p>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 pb-28">
            {/* 1. Kartu Tool calls */}
            <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[15px] font-bold text-[var(--text-primary)]">
                  Tool calls
                </h3>
                <Badge
                  uppercase
                  variant="outline"
                  className="bg-[var(--badge-bg)] text-[10px] font-bold text-[var(--text-primary)] shrink-0"
                >
                  {`${(selectedRec.tool_calls || []).length} LANGKAH`}
                </Badge>
              </div>

              {Array.isArray(selectedRec.tool_calls) &&
              selectedRec.tool_calls.length > 0 ? (
                <ol className="space-y-3">
                  {selectedRec.tool_calls.map((tc) => (
                    <li
                      key={`mobile-tc-${tc.step}-${tc.tool_name}`}
                      className="flex items-start justify-between gap-3"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="text-xs font-medium text-[var(--text-secondary)] w-3 shrink-0 pt-0.5 tabular-nums">
                          {tc.step}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[var(--text-primary)] break-all">
                            {tc.tool_name}
                          </p>
                          <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                            {tc.summary}
                          </p>
                        </div>
                      </div>
                      <Badge
                        uppercase
                        variant="outline"
                        className="bg-[var(--badge-bg)] text-[10px] font-bold text-[var(--text-primary)] shrink-0"
                      >
                        {`${tc.status} · ${tc.duration_ms} ms`}
                      </Badge>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-[var(--text-secondary)]">
                  Belum ada catatan pemanggilan tool.
                </p>
              )}
            </section>

            {/* 2. Kartu Riwayat diskusi */}
            <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3">
              <h3 className="text-[15px] font-bold text-[var(--text-primary)]">
                Riwayat diskusi
              </h3>

              {displayedDiscussionHistory.length > 0 ? (
                <div className="space-y-2.5">
                  {displayedDiscussionHistory.map((entry, idx) =>
                    entry.role === 'AI' ? (
                      <div
                        key={`mobile-disc-${entry.role}-${entry.timestamp || idx}-${idx}`}
                        className="rounded-xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-surface)] p-3 space-y-1.5"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex items-center justify-center rounded-[var(--radius-sm)] bg-[var(--btn-primary-bg)] px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-[var(--btn-primary-text)] leading-none">
                            AI
                          </span>
                          <span className="text-[11px] font-bold text-[var(--text-secondary)]">
                            AI
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                          {entry.message}
                        </p>
                      </div>
                    ) : (
                      <div
                        key={`mobile-disc-${entry.role}-${entry.timestamp || idx}-${idx}`}
                        className="rounded-xl bg-[var(--bg-subtle)] p-3 space-y-1"
                      >
                        <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                          HUB
                        </p>
                        <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                          {entry.message}
                        </p>
                      </div>
                    )
                  )}
                </div>
              ) : (
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Belum ada diskusi. Setelah Anda menolak atau menyusun ulang,
                  alasan Anda dan jawaban AI tampil di sini.
                </p>
              )}
            </section>

            {/* 3. Input Instruksi Susun Ulang */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="replan-instruction-mobile"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Instruksi untuk &quot;Susun Ulang&quot; (opsional)
                </label>
                {instruction.length > 0 ? (
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    {instruction.length}/300
                  </span>
                ) : null}
              </div>
              <input
                id="replan-instruction-mobile"
                type="text"
                maxLength={300}
                disabled={!canEditOrRestorePlan || Boolean(busyAction)}
                value={instruction}
                onChange={(event) =>
                  setInstruction(String(event.target.value || '').slice(0, 300))
                }
                placeholder="Mis. utamakan pesanan hotel"
                className="w-full h-12 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)] disabled:bg-[var(--bg-subtle)] disabled:opacity-60"
              />
            </div>
          </div>

          <div className="shrink-0 border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3.5">
            <Button
              variant="primary"
              fullWidth
              loading={
                isRecoverableRejectedPlan
                  ? busyAction === 'restore'
                  : busyAction === 'replan'
              }
              disabled={!canEditOrRestorePlan || Boolean(busyAction)}
              onClick={
                isRecoverableRejectedPlan ? handleRestoreLastPlan : handleReplan
              }
              className="rounded-xl py-3 text-sm font-semibold"
            >
              {isRecoverableRejectedPlan
                ? 'Pulihkan Rencana Terakhir'
                : 'Susun Ulang'}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Tampilan Tablet (md sampai < lg) persis desain Rencana Pengiriman – Detail tablet.jpg */}
      <div className="hidden md:block lg:hidden space-y-5">
        {/* Header 1 Baris Tablet */}
        <header className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Pengelola Hub
            </p>
            <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Rencana Pengiriman
            </h1>
          </div>

          <div
            className="flex flex-wrap items-center gap-2"
            role="tablist"
            aria-label="Filter status rencana pengiriman"
          >
            {filterPills.map((pill) => {
              const isActive = activeTab === pill.id
              return (
                <button
                  key={`tablet-tab-${pill.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleSelectTab(pill.id)}
                  className={[
                    'rounded-[var(--radius-pill)] border px-3.5 py-1.5 text-xs font-semibold transition-colors',
                    isActive
                      ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]',
                  ].join(' ')}
                >
                  {pill.label}
                </button>
              )
            })}
          </div>
        </header>

        {/* Pemilih Rencana bila > 1 pada tab aktif */}
        {activeTabList.length > 1 ? (
          <div
            className="flex flex-wrap items-center gap-2"
            aria-label="Pilih rencana pengiriman"
          >
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Pilih rencana:
            </span>
            {activeTabList.map((rec) => {
              const isSelected =
                selectedRec?.recommendation_id === rec.recommendation_id
              return (
                <button
                  key={`tablet-rec-${rec.recommendation_id}`}
                  type="button"
                  onClick={() => {
                    clearReplanParam()
                    setUserSelectedRecId(rec.recommendation_id)
                  }}
                  className={[
                    'rounded-[var(--radius-pill)] border px-3 py-1 text-xs font-medium transition-colors',
                    isSelected
                      ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]',
                  ].join(' ')}
                >
                  {rec.recommendation_id} · {formatWitaDate(rec.trip_date)} (
                  {STATUS_BADGE_LABELS[rec.status] || rec.status})
                </button>
              )
            })}
          </div>
        ) : null}

        {isLoading ? (
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
            Memuat rencana pengiriman...
          </div>
        ) : !selectedRec ? (
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 space-y-2">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Belum ada rencana pada tab ini
            </h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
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
            {/* Kartu Ringkasan AI Melebar Penuh di Atas */}
            <section
              aria-label="Ringkasan rencana pengiriman"
              className="rounded-2xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-surface)] p-5 space-y-4"
            >
              <AiBadge />

              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-[var(--text-primary)]">
                    {selectedRec.recommendation_id} ·{' '}
                    {formatTripHeaderDate(selectedRec.trip_date)}
                  </h2>
                  <Badge uppercase className="shrink-0">
                    {STATUS_BADGE_LABELS[selectedRec.status] ||
                      selectedRec.status}
                  </Badge>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {selectedRec.created_by === 'SISTEM'
                    ? 'Dibuat otomatis oleh sistem'
                    : 'Disusun ulang pengelola'}{' '}
                  · pemicu:{' '}
                  {TRIGGER_LABELS[selectedRec.trigger] ||
                    selectedRec.trigger ||
                    '-'}{' '}
                  · berangkat{' '}
                  {formatClockDot(
                    selectedRec.dispatched_at || selectedRec.departure_time
                  )}{' '}
                  · perkiraan kembali{' '}
                  {formatClockDot(selectedRec.estimated_return_time)} WITA
                </p>
              </div>

              {/* 6 Kotak KPI: 2 Baris x 3 Kolom */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Total jarak
                  </p>
                  <p className="mt-1 text-base font-bold text-[var(--text-primary)] tabular-nums">
                    {selectedRec.metrics?.total_distance_km ?? 0} km
                  </p>
                </div>

                <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Total biaya
                  </p>
                  <p className="mt-1 text-base font-bold text-[var(--text-primary)] tabular-nums">
                    {formatRupiah(selectedRec.metrics?.total_cost)}
                  </p>
                </div>

                <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Biaya per kg
                  </p>
                  <p className="mt-1 text-base font-bold text-[var(--text-primary)] tabular-nums">
                    {formatRupiah(selectedRec.metrics?.cost_per_kg)}
                  </p>
                </div>

                <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Utilisasi berangkat
                  </p>
                  <p className="mt-1 text-base font-bold text-[var(--text-primary)] tabular-nums">
                    {selectedRec.metrics?.outbound_load_utilization_percent ??
                      0}
                    %
                  </p>
                </div>

                <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Utilisasi pulang
                  </p>
                  <p className="mt-1 text-base font-bold text-[var(--text-primary)] tabular-nums">
                    {selectedRec.metrics?.return_load_utilization_percent ?? 0}%
                  </p>
                </div>

                <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3">
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Hemat vs terpisah
                  </p>
                  <p className="mt-1 text-base font-bold text-[var(--text-primary)] tabular-nums">
                    {selectedRec.metrics?.savings_vs_separate_trips_percent !==
                      null &&
                    selectedRec.metrics?.savings_vs_separate_trips_percent !==
                      undefined &&
                    Number.isFinite(
                      Number(
                        selectedRec.metrics.savings_vs_separate_trips_percent
                      )
                    )
                      ? `${selectedRec.metrics.savings_vs_separate_trips_percent}%`
                      : '—'}
                  </p>
                </div>
              </div>
            </section>

            {/* Grid 2 Kolom Bawah: Linimasa (Kiri) + Info & Jejak AI (Kanan) */}
            <div className="grid grid-cols-2 gap-4 items-start">
              {/* Kolom Kiri: Linimasa Perjalanan Dua Arah */}
              <section
                aria-label="Linimasa perjalanan dua arah"
                className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4"
              >
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Linimasa perjalanan dua arah
                </h2>

                {/* Leg OUTBOUND */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="w-4 h-px bg-[var(--text-primary)]"
                    />
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
                      BERANGKAT (OUTBOUND)
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {outboundStops.map(renderTabletStopCard)}
                  </div>
                </div>

                {/* Leg RETURN */}
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="w-4 h-px bg-[var(--text-primary)]"
                    />
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
                      PULANG (RETURN)
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {returnStops.map(renderTabletStopCard)}
                  </div>
                </div>
              </section>

              {/* Kolom Kanan: 5 Kartu Bertumpuk */}
              <div className="space-y-4">
                {/* 1. Kendaraan sewa */}
                <section
                  aria-label="Kendaraan sewa"
                  className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-[var(--text-primary)]">
                      Kendaraan sewa
                    </h2>
                    <Badge uppercase className="shrink-0">
                      {selectedRec.vehicle?.vehicle_id || '-'}
                    </Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    {selectedRec.vehicle
                      ? `${selectedRec.vehicle.vehicle_type} · ${selectedRec.vehicle.plate_number} · ${selectedRec.vehicle.vendor_name} · kapasitas ${formatWeight(selectedRec.vehicle.capacity_kg)} · ${formatRupiah(selectedRec.vehicle.base_fee)} + ${formatRupiah(selectedRec.vehicle.per_km_fee)}/km`
                      : 'Informasi kendaraan tidak tersedia.'}
                  </p>
                </section>

                {/* 2. Alasan AI */}
                <section
                  aria-label="Alasan AI"
                  className="rounded-2xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-surface)] p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <AiBadge />
                    {selectedRec.is_fallback_mode ? (
                      <Badge variant="outline" uppercase className="text-[10px]">
                        MODE CADANGAN
                      </Badge>
                    ) : null}
                  </div>
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    Alasan AI
                  </h2>
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    {selectedRec.ai_explanation ||
                      'Rute, biaya, dan kapasitas dihitung secara deterministik oleh sistem.'}
                  </p>
                  {selectedRec.is_fallback_mode ? (
                    <p className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      Mode cadangan aktif (tanpa LLM): perhitungan rute dan
                      penjelasan disusun menggunakan aturan deterministik.
                    </p>
                  ) : null}
                </section>

                {/* 3. Jejak keputusan AI (tool calls) */}
                <section
                  aria-label="Jejak keputusan AI"
                  className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-[var(--text-primary)]">
                      Jejak keputusan AI (tool calls)
                    </h2>
                    <Badge uppercase className="text-[10px] shrink-0">
                      {`${(selectedRec.tool_calls || []).length} LANGKAH`}
                    </Badge>
                  </div>

                  {Array.isArray(selectedRec.tool_calls) &&
                  selectedRec.tool_calls.length > 0 ? (
                    <ol className="space-y-3">
                      {selectedRec.tool_calls.map((tc) => (
                        <li
                          key={`tablet-tc-${tc.step}-${tc.tool_name}`}
                          className="flex items-start justify-between gap-2.5"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <span className="text-xs font-medium text-[var(--text-secondary)] w-3 shrink-0 pt-0.5 tabular-nums">
                              {tc.step}
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[var(--text-primary)] break-all">
                                {tc.tool_name}
                              </p>
                              <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                                {tc.summary}
                              </p>
                            </div>
                          </div>
                          <Badge uppercase className="text-[10px] shrink-0">
                            {`${tc.status} · ${tc.duration_ms} ms`}
                          </Badge>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-xs text-[var(--text-secondary)]">
                      Belum ada catatan pemanggilan tool.
                    </p>
                  )}
                </section>

                {/* 4. Strip PERINGATAN */}
                <section
                  aria-label="Peringatan rencana pengiriman"
                  className="rounded-2xl border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-4 py-3.5 flex items-start gap-2.5"
                >
                  <Badge
                    variant="outline"
                    uppercase
                    className="bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-primary)] shrink-0 mt-0.5"
                  >
                    PERINGATAN
                  </Badge>
                  <div className="text-xs leading-relaxed text-[var(--text-primary)] space-y-1">
                    {Array.isArray(selectedRec.warnings) &&
                    selectedRec.warnings.length > 0 ? (
                      <ul className="list-disc pl-4 space-y-1">
                        {selectedRec.warnings.map((warning, idx) => (
                          <li key={`tablet-warn-${idx}`}>{warning}</li>
                        ))}
                      </ul>
                    ) : !(
                        Array.isArray(selectedRec.unassigned_items) &&
                        selectedRec.unassigned_items.length > 0
                      ) ? (
                      <p className="text-[var(--text-secondary)]">
                        Tidak ada peringatan.
                      </p>
                    ) : null}

                    {Array.isArray(selectedRec.unassigned_items) &&
                    selectedRec.unassigned_items.length > 0 ? (
                      <div
                        className={[
                          'space-y-1',
                          Array.isArray(selectedRec.warnings) &&
                          selectedRec.warnings.length > 0
                            ? 'pt-1.5 mt-1.5 border-t border-[var(--border-default)]'
                            : '',
                        ].join(' ')}
                      >
                        <p className="font-semibold">
                          Item belum tertampung (
                          {selectedRec.unassigned_items.length}):
                        </p>
                        <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[var(--text-secondary)]">
                          {selectedRec.unassigned_items.map((item, idx) => (
                            <li
                              key={`tablet-unassigned-${item.type}-${item.id}-${idx}`}
                            >
                              <span className="font-semibold text-[var(--text-primary)]">
                                {item.id}
                              </span>{' '}
                              ({item.type}): {item.reason}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                </section>

                {/* 5. Riwayat diskusi dengan AI */}
                <section
                  aria-label="Riwayat diskusi dengan AI"
                  className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3"
                >
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    Riwayat diskusi dengan AI
                  </h2>

                  {displayedDiscussionHistory.length > 0 ? (
                    <div className="space-y-2.5">
                      {displayedDiscussionHistory.map((entry, idx) => (
                        <div
                          key={`tablet-disc-${entry.role}-${entry.timestamp || idx}-${idx}`}
                          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2.5 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Badge
                              variant={entry.role === 'AI' ? 'dark' : 'outline'}
                              uppercase
                            >
                              {entry.role === 'HUB' ? 'PENGELOLA HUB' : 'AI'}
                            </Badge>
                            <span className="text-[11px] text-[var(--text-secondary)]">
                              {formatWitaDateTime(entry.timestamp)}
                            </span>
                          </div>
                          <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                            {entry.message}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      Belum ada diskusi. Setelah Tolak atau Susun Ulang, alasan
                      Anda dan jawaban AI tampil di sini.
                    </p>
                  )}
                </section>
              </div>
            </div>

            {/* Kartu Keputusan Anda Melebar Penuh di Bawah */}
            <section
              aria-label="Keputusan Anda"
              className="rounded-2xl border border-[var(--text-primary)] bg-[var(--bg-surface)] p-5 space-y-3.5"
            >
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                Keputusan Anda
              </h2>

              {recoveryNoticeText ? (
                <div className="rounded-xl border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
                  {recoveryNoticeText}
                </div>
              ) : null}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="replan-instruction-tablet"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Instruksi untuk &quot;Susun Ulang&quot; (opsional)
                  </label>
                  {instruction.length > 0 ? (
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      {instruction.length}/300
                    </span>
                  ) : null}
                </div>
                <input
                  ref={tabletInstructionInputRef}
                  id="replan-instruction-tablet"
                  type="text"
                  maxLength={300}
                  disabled={!canEditOrRestorePlan || Boolean(busyAction)}
                  value={instruction}
                  onChange={(event) =>
                  setInstruction(String(event.target.value || '').slice(0, 300))
                }
                  placeholder="Mis. utamakan pesanan hotel dan hindari tiba setelah pukul 12.00"
                  className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)] disabled:bg-[var(--bg-subtle)] disabled:opacity-60"
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-0.5">
                <div className="flex items-center gap-2.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!isEditableDraft || Boolean(busyAction)}
                    onClick={() => setIsRejectModalOpen(true)}
                    className="rounded-xl px-4 py-2.5 text-xs font-semibold"
                  >
                    Tolak
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={
                      isRecoverableRejectedPlan
                        ? busyAction === 'restore'
                        : busyAction === 'replan'
                    }
                    disabled={!canEditOrRestorePlan || Boolean(busyAction)}
                    onClick={
                      isRecoverableRejectedPlan
                        ? handleRestoreLastPlan
                        : handleReplan
                    }
                    className="rounded-xl px-4 py-2.5 text-xs font-semibold"
                  >
                    {isRecoverableRejectedPlan
                      ? 'Pulihkan Rencana Terakhir'
                      : 'Susun Ulang'}
                  </Button>
                </div>

                <div className="flex items-center gap-2.5">
                  <Button
                    variant="outline"
                    size="sm"
                    loading={busyAction === 'dispatch'}
                    disabled={!hubDispatchCheck.canDispatch || Boolean(busyAction)}
                    onClick={handleDispatch}
                    className="rounded-xl px-4 py-2.5 text-xs font-semibold"
                  >
                    Berangkat
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    loading={busyAction === 'approve'}
                    disabled={!canApprovePlan || Boolean(busyAction)}
                    onClick={handleApprove}
                    className="rounded-xl px-4 py-2.5 text-xs font-semibold"
                  >
                    Setujui Rencana
                  </Button>
                </div>
              </div>

              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {selectedRec.status === 'DISETUJUI' &&
                hubDispatchCheck.notReadyOrderIds.length > 0
                  ? `Belum berstatus Siap Dikirim (muatan hub): ${hubDispatchCheck.notReadyOrderIds.join(', ')}. Tandai siap di menu Operasional.`
                  : selectedRec.status === 'DISETUJUI'
                    ? 'Rencana sudah disetujui dan seluruh muatan hub siap dikirim. Anda dapat menekan Berangkat.'
                    : 'Berangkat aktif setelah rencana disetujui dan semua pesanan muatan hub berstatus Siap Dikirim.'}
              </p>
            </section>
          </>
        )}
      </div>

      {/* Tampilan Desktop (>= lg) — identik tanpa perubahan */}
      <div className="hidden lg:block space-y-6">
        {/* Header Halaman + 3 Pill Filter */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            Pengelola Hub
          </p>
          <h1 className="mt-0.5 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Rencana Pengiriman
          </h1>
        </div>

        <div
          className="flex flex-wrap items-center gap-2"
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
                  'rounded-[var(--radius-pill)] border px-4 py-1.5 text-xs font-semibold transition-colors',
                  isActive
                    ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]',
                ].join(' ')}
              >
                {pill.label}
              </button>
            )
          })}
        </div>
      </header>

      {/* Pemilih ringkas jika terdapat > 1 rencana pada tab aktif */}
      {activeTabList.length > 1 ? (
        <div
          className="flex flex-wrap items-center gap-2"
          aria-label="Pilih rencana pengiriman"
        >
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            Pilih rencana:
          </span>
          {activeTabList.map((rec) => {
            const isSelected =
              selectedRec?.recommendation_id === rec.recommendation_id
            return (
              <button
                key={rec.recommendation_id}
                type="button"
                onClick={() => {
                  clearReplanParam()
                  setUserSelectedRecId(rec.recommendation_id)
                }}
                className={[
                  'rounded-[var(--radius-pill)] border px-3 py-1 text-xs font-medium transition-colors',
                  isSelected
                    ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]',
                ].join(' ')}
              >
                {rec.recommendation_id} · {formatWitaDate(rec.trip_date)} (
                {STATUS_BADGE_LABELS[rec.status] || rec.status})
              </button>
            )
          })}
        </div>
      ) : null}

      {/* Konten Utama */}
      {isLoading ? (
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
          Memuat rencana pengiriman...
        </div>
      ) : !selectedRec ? (
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 space-y-2">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Belum ada rencana pada tab ini
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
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
          {/* Grid 2 Kolom Utama (12 kolom: 7 kiri, 5 kanan) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* KOLOM KIRI */}
            <div className="lg:col-span-7 space-y-5">
              {/* A. Kartu Ringkasan Rencana (dashed + AiBadge) */}
              <section
                aria-label="Ringkasan rencana pengiriman"
                className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-dashed)] bg-[var(--bg-surface)] p-5 space-y-4"
              >
                <AiBadge />

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-bold text-[var(--text-primary)]">
                      {selectedRec.recommendation_id} ·{' '}
                      {formatTripHeaderDate(selectedRec.trip_date)}
                    </h2>
                    <Badge uppercase>
                      {STATUS_BADGE_LABELS[selectedRec.status] ||
                        selectedRec.status}
                    </Badge>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {selectedRec.created_by === 'SISTEM'
                      ? 'Dibuat otomatis oleh sistem'
                      : 'Disusun ulang pengelola'}{' '}
                    · pemicu:{' '}
                    {TRIGGER_LABELS[selectedRec.trigger] ||
                      selectedRec.trigger ||
                      '-'}{' '}
                    · berangkat{' '}
                    {formatClockDot(
                      selectedRec.dispatched_at || selectedRec.departure_time
                    )}{' '}
                    · perkiraan kembali{' '}
                    {formatClockDot(selectedRec.estimated_return_time)} WITA
                  </p>
                </div>

                {/* Grid metrik 3x2 */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-3.5 py-3">
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Total jarak
                    </p>
                    <p className="mt-1 text-base font-bold text-[var(--text-primary)]">
                      {selectedRec.metrics?.total_distance_km ?? 0} km
                    </p>
                  </div>

                  <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-3.5 py-3">
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Total biaya
                    </p>
                    <p className="mt-1 text-base font-bold text-[var(--text-primary)]">
                      {formatRupiah(selectedRec.metrics?.total_cost)}
                    </p>
                  </div>

                  <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-3.5 py-3">
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Biaya per kg
                    </p>
                    <p className="mt-1 text-base font-bold text-[var(--text-primary)]">
                      {formatRupiah(selectedRec.metrics?.cost_per_kg)}
                    </p>
                  </div>

                  <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-3.5 py-3">
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Utilisasi berangkat
                    </p>
                    <p className="mt-1 text-base font-bold text-[var(--text-primary)]">
                      {selectedRec.metrics?.outbound_load_utilization_percent ??
                        0}
                      %
                    </p>
                  </div>

                  <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-3.5 py-3">
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Utilisasi pulang
                    </p>
                    <p className="mt-1 text-base font-bold text-[var(--text-primary)]">
                      {selectedRec.metrics?.return_load_utilization_percent ?? 0}
                      %
                    </p>
                  </div>

                  <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-3.5 py-3">
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Hemat vs perjalanan terpisah
                    </p>
                    <p className="mt-1 text-base font-bold text-[var(--text-primary)]">
                      {selectedRec.metrics?.savings_vs_separate_trips_percent !==
                        null &&
                      selectedRec.metrics?.savings_vs_separate_trips_percent !==
                        undefined &&
                      Number.isFinite(
                        Number(
                          selectedRec.metrics.savings_vs_separate_trips_percent
                        )
                      )
                        ? `${selectedRec.metrics.savings_vs_separate_trips_percent}%`
                        : '—'}
                    </p>
                  </div>
                </div>
              </section>

              {/* B. Kartu Linimasa perjalanan dua arah (solid) */}
              <section
                aria-label="Linimasa perjalanan dua arah"
                className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4"
              >
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Linimasa perjalanan dua arah
                </h2>

                {/* Leg OUTBOUND */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="w-4 h-px bg-[var(--text-primary)]"
                    />
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
                      BERANGKAT (OUTBOUND)
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {outboundStops.map(renderStopCard)}
                  </div>
                </div>

                {/* Leg RETURN */}
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="w-4 h-px bg-[var(--text-primary)]"
                    />
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
                      PULANG (RETURN)
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {returnStops.map(renderStopCard)}
                  </div>
                </div>
              </section>
            </div>

            {/* KOLOM KANAN (5 blok bertumpuk vertikal sesuai wireframe) */}
            <div className="lg:col-span-5 space-y-4">
              {/* 1. Kartu Kendaraan sewa */}
              <section
                aria-label="Kendaraan sewa"
                className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    Kendaraan sewa
                  </h2>
                  <Badge uppercase>
                    {selectedRec.vehicle?.vehicle_id || '-'}
                  </Badge>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {selectedRec.vehicle
                    ? `${selectedRec.vehicle.vehicle_type} · ${selectedRec.vehicle.plate_number} · ${selectedRec.vehicle.vendor_name} · kapasitas ${formatWeight(selectedRec.vehicle.capacity_kg)} · biaya dasar ${formatRupiah(selectedRec.vehicle.base_fee)} + ${formatRupiah(selectedRec.vehicle.per_km_fee)}/km`
                    : 'Informasi kendaraan tidak tersedia.'}
                </p>
              </section>

              {/* 2. Kartu Alasan AI */}
              <section
                aria-label="Alasan AI"
                className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-dashed)] bg-[var(--bg-surface)] p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <AiBadge />
                  {selectedRec.is_fallback_mode ? (
                    <Badge variant="outline" uppercase>
                      MODE CADANGAN
                    </Badge>
                  ) : null}
                </div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Alasan AI
                </h2>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {selectedRec.ai_explanation ||
                    'Rute, biaya, dan kapasitas dihitung secara deterministik oleh sistem.'}
                </p>
                {selectedRec.is_fallback_mode ? (
                  <p className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    Mode cadangan aktif (tanpa LLM): perhitungan rute dan
                    penjelasan disusun menggunakan aturan deterministik.
                  </p>
                ) : null}
              </section>

              {/* 3. Kartu Jejak keputusan AI (tool calls) */}
              <section
                aria-label="Jejak keputusan AI"
                className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    Jejak keputusan AI (tool calls)
                  </h2>
                  <Badge uppercase>{`${(selectedRec.tool_calls || []).length} LANGKAH`}</Badge>
                </div>

                {Array.isArray(selectedRec.tool_calls) &&
                selectedRec.tool_calls.length > 0 ? (
                  <ol className="space-y-3">
                    {selectedRec.tool_calls.map((tc) => (
                      <li
                        key={`${tc.step}-${tc.tool_name}`}
                        className="flex items-start justify-between gap-3"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="text-xs font-medium text-[var(--text-secondary)] w-3 shrink-0 pt-0.5 tabular-nums">
                            {tc.step}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[var(--text-primary)] break-all">
                              {tc.tool_name}
                            </p>
                            <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                              {tc.summary}
                            </p>
                          </div>
                        </div>
                        <Badge uppercase className="shrink-0">
                          {`${tc.status} · ${tc.duration_ms} ms`}
                        </Badge>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Belum ada catatan pemanggilan tool.
                  </p>
                )}
              </section>

              {/* 4. Kotak PERINGATAN mandiri (monokrom subtle) */}
              <section
                aria-label="Peringatan rencana pengiriman"
                className="rounded-[var(--radius-lg)] border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-4 py-3.5 flex items-start gap-2.5"
              >
                <Badge variant="outline" uppercase className="shrink-0 mt-0.5">
                  PERINGATAN
                </Badge>
                <div className="text-xs leading-relaxed text-[var(--text-primary)] space-y-1">
                  {Array.isArray(selectedRec.warnings) &&
                  selectedRec.warnings.length > 0 ? (
                    <ul className="list-disc pl-4 space-y-1">
                      {selectedRec.warnings.map((warning, idx) => (
                        <li key={idx}>{warning}</li>
                      ))}
                    </ul>
                  ) : !(
                      Array.isArray(selectedRec.unassigned_items) &&
                      selectedRec.unassigned_items.length > 0
                    ) ? (
                    <p className="text-[var(--text-secondary)]">
                      Tidak ada peringatan.
                    </p>
                  ) : null}

                  {Array.isArray(selectedRec.unassigned_items) &&
                  selectedRec.unassigned_items.length > 0 ? (
                    <div
                      className={[
                        'space-y-1',
                        Array.isArray(selectedRec.warnings) &&
                        selectedRec.warnings.length > 0
                          ? 'pt-1.5 mt-1.5 border-t border-[var(--border-default)]'
                          : '',
                      ].join(' ')}
                    >
                      <p className="font-semibold">
                        Item belum tertampung ({selectedRec.unassigned_items.length}):
                      </p>
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[var(--text-secondary)]">
                        {selectedRec.unassigned_items.map((item, idx) => (
                          <li key={`${item.type}-${item.id}-${idx}`}>
                            <span className="font-semibold text-[var(--text-primary)]">
                              {item.id}
                            </span>{' '}
                            ({item.type}): {item.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              </section>

              {/* 5. Kartu Riwayat diskusi dengan AI */}
              <section
                aria-label="Riwayat diskusi dengan AI"
                className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3"
              >
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Riwayat diskusi dengan AI
                </h2>

                {displayedDiscussionHistory.length > 0 ? (
                  <div className="space-y-2.5">
                    {displayedDiscussionHistory.map((entry, idx) => (
                      <div
                        key={`${entry.role}-${entry.timestamp || idx}-${idx}`}
                        className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <Badge
                            variant={entry.role === 'AI' ? 'dark' : 'outline'}
                            uppercase
                          >
                            {entry.role === 'HUB' ? 'PENGELOLA HUB' : 'AI'}
                          </Badge>
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            {formatWitaDateTime(entry.timestamp)}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                          {entry.message}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    Belum ada diskusi. Setelah Anda menolak atau menyusun ulang,
                    alasan Anda dan jawaban AI tampil di sini.
                  </p>
                )}
              </section>
            </div>
          </div>

          {/* Kartu Footer Penuh: Keputusan Anda */}
          <section
            aria-label="Keputusan Anda"
            className="rounded-[var(--radius-lg)] border border-[var(--text-primary)] bg-[var(--bg-surface)] p-5 space-y-4"
          >
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Keputusan Anda
            </h2>

            {recoveryNoticeText ? (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
                {recoveryNoticeText}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="replan-instruction-input"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Instruksi untuk &quot;Susun Ulang&quot; (opsional)
                </label>
                {instruction.length > 0 ? (
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    {instruction.length}/300
                  </span>
                ) : null}
              </div>
              <input
                ref={instructionInputRef}
                id="replan-instruction-input"
                type="text"
                maxLength={300}
                disabled={!canEditOrRestorePlan || Boolean(busyAction)}
                value={instruction}
                onChange={(event) =>
                  setInstruction(String(event.target.value || '').slice(0, 300))
                }
                placeholder="Mis. utamakan pesanan hotel dan hindari tiba setelah pukul 12.00"
                className="w-full h-[40px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)] disabled:bg-[var(--bg-subtle)] disabled:opacity-60"
              />
            </div>

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
              {/* Tombol Kiri */}
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!isEditableDraft || Boolean(busyAction)}
                  onClick={() => setIsRejectModalOpen(true)}
                >
                  Tolak (pilih alasan)
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={
                    isRecoverableRejectedPlan
                      ? busyAction === 'restore'
                      : busyAction === 'replan'
                  }
                  disabled={!canEditOrRestorePlan || Boolean(busyAction)}
                  onClick={
                    isRecoverableRejectedPlan
                      ? handleRestoreLastPlan
                      : handleReplan
                  }
                >
                  {isRecoverableRejectedPlan
                    ? 'Pulihkan Rencana Terakhir'
                    : 'Susun Ulang'}
                </Button>
              </div>

              {/* Teks Bantu + Tombol Kanan */}
              <div className="flex flex-wrap items-center justify-end gap-2.5">
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-md lg:text-right">
                  {selectedRec.status === 'DISETUJUI' &&
                  hubDispatchCheck.notReadyOrderIds.length > 0
                    ? `Belum berstatus Siap Dikirim (muatan hub): ${hubDispatchCheck.notReadyOrderIds.join(', ')}. Tandai siap di menu Operasional.`
                    : selectedRec.status === 'DISETUJUI'
                      ? 'Rencana sudah disetujui dan seluruh muatan hub siap dikirim. Anda dapat menekan Berangkat.'
                      : 'Berangkat aktif setelah disetujui dan semua pesanan muatan hub berstatus Siap Dikirim.'}
                </p>

                <Button
                  variant="outline"
                  size="sm"
                  loading={busyAction === 'dispatch'}
                  disabled={!hubDispatchCheck.canDispatch || Boolean(busyAction)}
                  onClick={handleDispatch}
                >
                  Berangkat
                </Button>

                <Button
                  variant="primary"
                  size="sm"
                  loading={busyAction === 'approve'}
                  disabled={!canApprovePlan || Boolean(busyAction)}
                  onClick={handleApprove}
                >
                  Setujui Rencana
                </Button>
              </div>
            </div>
          </section>
        </>
      )}

      {/* Modal Tolak Rencana */}
      </div>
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
