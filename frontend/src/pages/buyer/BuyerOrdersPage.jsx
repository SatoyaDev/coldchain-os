import { Fragment, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Loader2, X } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { useCart } from '../../context/CartContext'
import { useInbox } from '../../context/InboxContext'
import { useSuccessToast } from '../../context/SuccessToastContext'
import {
  cancelOrder,
  confirmOrderReceipt,
  getOrders,
  resetDemo,
} from '../../services/api'
import {
  DELIVERY_STATUS_LABELS,
  canCancelOrder,
  formatRupiah,
  formatWeight,
  formatWitaTime,
  getOrderAllocationSummary,
} from '../../utils/formatters'
import CancelOrderSheet from '../../components/buyer/CancelOrderSheet'
import FadeUp from '../../components/ui/FadeUp'
import {
  formatShortDayMonth,
  formatShortProductLabel,
  getOrderTrackingSteps,
} from '../../components/buyer/buyerHelpers'

function formatOrderTypeLabel(orderType) {
  return orderType === 'PRE_ORDER' ? 'Pre-order' : 'Reguler'
}

function buildOrderSubtitle(order) {
  const buyerLabel =
    order.buyer_name || order.delivery_location_name || 'Pembeli'

  const items = Array.isArray(order.items) ? order.items : []
  let itemsText = '-'
  if (items.length === 1) {
    const it = items[0]
    const isReweighed =
      it.actual_qty_kg !== null &&
      it.actual_qty_kg !== undefined &&
      Number(it.actual_qty_kg) < Number(it.qty_kg)
    const qtyFragment = isReweighed
      ? `${formatWeight(it.qty_kg)} ${formatShortProductLabel(it)} (aktual ${formatWeight(it.actual_qty_kg)})`
      : `${formatWeight(it.qty_kg)} ${formatShortProductLabel(it)}`

    const showUnitPrice =
      order.delivery_status !== 'MENUNGGU_NEGOSIASI' &&
      order.delivery_status !== 'DIBATALKAN' &&
      it.price_per_kg !== null &&
      it.price_per_kg !== undefined

    itemsText = showUnitPrice
      ? `${qtyFragment} · ${formatRupiah(it.price_per_kg)} / kg`
      : qtyFragment
  } else if (items.length > 1) {
    const joined = items
      .map((it) => {
        const billableKg =
          it.actual_qty_kg !== null && it.actual_qty_kg !== undefined
            ? it.actual_qty_kg
            : it.qty_kg
        return `${formatWeight(billableKg)} ${formatShortProductLabel(it)}`
      })
      .join(', ')
    itemsText = `${joined} · ${formatRupiah(order.total_amount)}`
  }

  let dateFragment
  if (order.delivery_status === 'DIBATALKAN') {
    dateFragment = order.requested_delivery_date
      ? `diminta kirim ${formatShortDayMonth(order.requested_delivery_date)}`
      : order.cancelled_at
        ? `dibatalkan ${formatShortDayMonth(order.cancelled_at)}`
        : 'dibatalkan'
  } else if (order.delivery_status === 'SELESAI' && order.received_at) {
    dateFragment = `diterima ${formatShortDayMonth(order.received_at)}`
  } else if (
    order.delivery_status === 'MENUNGGU_NEGOSIASI' ||
    !order.delivery_date
  ) {
    dateFragment = `diminta kirim ${formatShortDayMonth(
      order.requested_delivery_date
    )}`
  } else {
    dateFragment = `kirim ${formatShortDayMonth(order.delivery_date)}`
  }

  return `${buyerLabel} · ${itemsText} · ${dateFragment}`
}

function getShrinkageAdjustmentNote(order) {
  const items = Array.isArray(order.items) ? order.items : []
  const reweighedItems = items.filter(
    (it) =>
      it.actual_qty_kg !== null &&
      it.actual_qty_kg !== undefined &&
      Number(it.actual_qty_kg) < Number(it.qty_kg)
  )
  if (reweighedItems.length === 0) {
    return null
  }
  const orderedTotal = reweighedItems.reduce(
    (sum, it) => sum + Number(it.qty_kg || 0),
    0
  )
  const actualTotal = reweighedItems.reduce(
    (sum, it) => sum + Number(it.actual_qty_kg || 0),
    0
  )
  return `Penyesuaian timbang ulang: berat aktual ${formatWeight(
    actualTotal
  )} dari ${formatWeight(orderedTotal)} · Total disesuaikan menjadi ${formatRupiah(
    order.total_amount
  )}.`
}

function formatCancelledFooterLine(order) {
  const cancelReason = order.cancel_reason || order.cancellation_reason || null
  const parts = []
  if (order.cancelled_at) {
    const shortDate = formatShortDayMonth(order.cancelled_at)
    const timeText = formatWitaTime(order.cancelled_at).replace(/\s*WITA$/i, '')
    parts.push(`Dibatalkan ${shortDate}, ${timeText}`)
  } else {
    parts.push('Pesanan dibatalkan')
  }
  if (cancelReason) {
    parts.push(`Alasan: ${cancelReason}`)
  }
  return `${parts.join(' · ')}. Pengembalian dana diurus di luar sistem.`
}

/**
 * Halaman Pesanan Saya untuk Pembeli (rute /pembeli/pesanan) bertema Berry Slate.
 * Mobile (< md): stepper vertikal langsung di kartu + Reset Data Demo (Figma 2157:407, 2231:438, 2296:2875, 2296:3034).
 * Tablet & Desktop (>= md): stepper horizontal + Reset Data Demo (Figma 2231:233, 2595:885).
 */
export default function BuyerOrdersPage() {
  const {
    refreshTrigger,
    demoResetTrigger,
    notifyDemoReset,
    triggerRefresh,
    isResettingDemo,
    setIsResettingDemo,
    showToast,
    handleApiError,
  } = useAppData()
  const { clearCart } = useCart()
  const { showSuccessToast } = useSuccessToast()
  const { pushActivity } = useInbox()

  const [orders, setOrders] = useState([])
  const [loadingOrders, setLoadingOrders] = useState(true)
  const [confirmingOrderId, setConfirmingOrderId] = useState(null)
  const [confirmedInSessionIds, setConfirmedInSessionIds] = useState({})
  const [cancelTargetOrder, setCancelTargetOrder] = useState(null)
  const [cancellingOrderId, setCancellingOrderId] = useState(null)
  const lastDemoResetRef = useRef(demoResetTrigger)

  useEffect(() => {
    let cancelled = false

    async function fetchOrders() {
      if (lastDemoResetRef.current !== demoResetTrigger) {
        lastDemoResetRef.current = demoResetTrigger
        setConfirmedInSessionIds({})
        setCancelTargetOrder(null)
      }
      setLoadingOrders(true)
      try {
        const data = await getOrders()
        if (cancelled) {
          return
        }
        const sorted = [...(Array.isArray(data) ? data : [])].sort(
          (a, b) =>
            new Date(b.created_at || 0).getTime() -
            new Date(a.created_at || 0).getTime()
        )
        setOrders(sorted)
      } catch (error) {
        if (!cancelled) {
          handleApiError(error, 'Gagal memuat daftar pesanan Anda.')
        }
      } finally {
        if (!cancelled) {
          setLoadingOrders(false)
        }
      }
    }

    fetchOrders()
    return () => {
      cancelled = true
    }
  }, [refreshTrigger, demoResetTrigger, handleApiError])

  const handleConfirmReceipt = async (orderId) => {
    setConfirmingOrderId(orderId)
    try {
      await confirmOrderReceipt(orderId, {
        receipt_notes: 'Barang diterima dengan baik.',
      })
      setConfirmedInSessionIds((prev) => ({ ...prev, [orderId]: true }))
      await triggerRefresh()
      showSuccessToast({
        title: 'Pesanan Dikonfirmasi Diterima',
        description:
          'Terima kasih telah mengonfirmasi penerimaan. Status pesanan kini Selesai.',
        details: [
          { label: 'Kode pesanan', value: orderId, mono: true },
          { label: 'Status', value: 'Selesai', accent: true, divider: true },
        ],
      })
      pushActivity({
        role: 'buyer',
        type: 'success',
        categoryLabel: 'Diterima',
        title: `Pesanan ${orderId} dikonfirmasi diterima`,
        message: 'Status pesanan kini Selesai.',
        route: '/pembeli/pesanan',
      })
    } catch (error) {
      handleApiError(error, 'Gagal mengonfirmasi penerimaan pesanan.')
    } finally {
      setConfirmingOrderId(null)
    }
  }

  const handleConfirmCancelOrder = async (order, reasonText = '') => {
    if (!order) {
      return
    }
    setCancellingOrderId(order.order_id)
    try {
      const updatedOrder = await cancelOrder(
        order.order_id,
        reasonText ? reasonText : undefined
      )
      setOrders((prev) =>
        prev.map((item) =>
          item.order_id === order.order_id ? updatedOrder : item
        )
      )
      setCancelTargetOrder(null)
      await triggerRefresh()
      showSuccessToast({
        title: 'Pesanan Berhasil Dibatalkan',
        description:
          'Pesanan telah dibatalkan dan alokasi stok terkait sudah dikembalikan ke katalog.',
        details: [
          { label: 'Kode pesanan', value: order.order_id, mono: true },
        ],
      })
      pushActivity({
        role: 'buyer',
        type: 'alert',
        categoryLabel: 'Dibatalkan',
        title: `Pesanan ${order.order_id} dibatalkan`,
        message: reasonText
          ? `Alasan: ${reasonText}`
          : 'Alokasi stok telah dikembalikan ke katalog.',
        route: '/pembeli/pesanan',
      })
    } catch (error) {
      handleApiError(error, 'Gagal membatalkan pesanan.')
    } finally {
      setCancellingOrderId(null)
    }
  }

  const handleResetDemo = async () => {
    setIsResettingDemo(true)
    try {
      const result = await resetDemo()
      setConfirmedInSessionIds({})
      setCancelTargetOrder(null)
      clearCart({ resetDeliveryDate: true })
      notifyDemoReset()
      await triggerRefresh()
      showToast(
        result?.message || 'Data demo dikembalikan ke kondisi awal.',
        'success'
      )
    } catch (error) {
      if (error?.status === 403) {
        const detail =
          (typeof error?.detail === 'string' && error.detail.trim()) ||
          (typeof error?.message === 'string' && error.message.trim()) ||
          'Reset data demo dinonaktifkan di server ini.'
        showToast(detail, 'error', 6000)
      } else {
        handleApiError(error, 'Gagal mereset data demo.')
      }
    } finally {
      setIsResettingDemo(false)
    }
  }

  return (
    <>
      {/* ==================== TAMPILAN MOBILE (< md) — Figma 2157:407 ==================== */}
      <div className="md:hidden space-y-[14px]">
        <FadeUp>
        <header className="space-y-[14px]">
          <h1 className="font-display font-semibold text-[26px] leading-tight text-[#141A21]">
            Pesanan Saya
          </h1>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center rounded-[6px] bg-[#FFEDC2] px-2.5 py-[5px] text-[12px] font-semibold leading-none text-[#734208]">
              PEMBAYARAN DISIMULASIKAN
            </span>
            <button
              type="button"
              disabled={isResettingDemo}
              onClick={handleResetDemo}
              className="inline-flex h-[44px] items-center justify-center rounded-[8px] bg-[#004E5E] hover:bg-[#003A46] px-4 text-[13px] font-semibold leading-[16px] tracking-[0.1px] text-white transition-colors disabled:opacity-55 disabled:cursor-not-allowed shrink-0"
            >
              <span>{isResettingDemo ? 'Mereset...' : 'Reset Data Demo'}</span>
            </button>
          </div>
        </header>
        </FadeUp>

        <FadeUp delay={60}>
        {loadingOrders && orders.length === 0 ? (
          <div className="space-y-[14px]">
            {[1, 2, 3].map((idx) => (
              <div
                key={`mobile-order-skeleton-${idx}`}
                className="rounded-[12px] border border-[#D8DCE2] bg-white p-4 space-y-2.5 animate-pulse"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="h-5 w-24 rounded bg-[#EFF1F4]" />
                  <div className="h-5 w-16 rounded bg-[#EFF1F4]" />
                </div>
                <div className="h-4 w-4/5 rounded bg-[#EFF1F4]" />
                <div className="space-y-2 pt-1">
                  <div className="h-5 w-36 rounded bg-[#EFF1F4]" />
                  <div className="h-5 w-32 rounded bg-[#EFF1F4]" />
                  <div className="h-5 w-28 rounded bg-[#EFF1F4]" />
                </div>
              </div>
            ))}
          </div>
        ) : orders.length === 0 ? (
          <section className="rounded-[12px] border border-[#D8DCE2] bg-white p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-[#141A21]">
              Belum ada pesanan
            </p>
            <p className="text-xs leading-relaxed text-[#44474B]">
              Pesanan stroberi Anda akan muncul di sini setelah checkout dari
              E-Katalog.
            </p>
            <div className="pt-1">
              <Link
                to="/pembeli/katalog"
                className="w-full h-[44px] inline-flex items-center justify-center rounded-[8px] bg-[#AE2D3F] hover:bg-[#932333] text-[13px] font-semibold text-white transition-colors"
              >
                Lihat E-Katalog
              </Link>
            </div>
          </section>
        ) : (
          <section
            aria-label="Daftar pesanan pembeli mobile"
            className="space-y-[14px]"
          >
            {orders.map((order) => {
              const steps = getOrderTrackingSteps(order)
              const activeStepIndex = steps.findIndex(
                (s) => s.key === order.delivery_status
              )
              const isCancelled = order.delivery_status === 'DIBATALKAN'
              const isCancellable = canCancelOrder(order)
              const shrinkageNote = isCancelled
                ? null
                : getShrinkageAdjustmentNote(order)
              const allocSummary = getOrderAllocationSummary(order)
              const allocatedPct =
                allocSummary.billableKg > 0
                  ? Math.min(
                      100,
                      Math.round(
                        (allocSummary.allocatedKg / allocSummary.billableKg) *
                          100
                      )
                    )
                  : 0

              const isShipping = order.delivery_status === 'SEDANG_DIKIRIM'
              const isShippingArrived = isShipping && order.arrived_at != null
              const isWaitingNegotiation =
                order.delivery_status === 'MENUNGGU_NEGOSIASI'
              const isLockedInDelivery =
                !isCancellable &&
                (order.delivery_status === 'SEDANG_DISIAPKAN' ||
                  order.delivery_status === 'SIAP_DIKIRIM')
              const isConfirmedInSession =
                Boolean(confirmedInSessionIds[order.order_id]) &&
                order.delivery_status === 'SELESAI'

              return (
                <article
                  key={`mobile-${order.order_id}`}
                  className="rounded-[12px] border border-[#D8DCE2] bg-white p-4 space-y-2.5"
                >
                  {/* Header Kartu: ID di kiri + Pill Tipe di kanan */}
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[15px] font-semibold leading-snug text-[#141A21] min-w-0 break-words">
                      {order.order_id}
                    </h2>
                    <span className="inline-flex items-center rounded-[4px] border border-[#D8DCE2] bg-white px-2 py-[3px] text-[12px] font-semibold leading-none text-[#141A21] shrink-0">
                      {formatOrderTypeLabel(order.order_type)}
                    </span>
                  </div>

                  {/* Ringkasan pesanan lengkap */}
                  <p className="text-[12px] leading-snug text-[#44474B] break-words">
                    {buildOrderSubtitle(order)}
                  </p>

                  {shrinkageNote ? (
                    <p className="rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[12px] leading-snug text-[#44474B]">
                      {shrinkageNote}
                    </p>
                  ) : null}

                  {/* Stepper Progres Vertikal langsung di kartu */}
                  <ol className="flex flex-col gap-2 pt-0.5">
                    {steps.map((step, index) => {
                      const isDoneOrActive =
                        step.done ||
                        (activeStepIndex >= 0 && index <= activeStepIndex)
                      const isCurrent =
                        index === activeStepIndex ||
                        (isCancelled && step.isCancelled)

                      return (
                        <li
                          key={`mobile-step-${order.order_id}-${step.key}-${index}`}
                          className="flex items-center gap-2.5"
                        >
                          {step.isCancelled ? (
                            <span
                              aria-hidden="true"
                              className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full bg-[#AE2D3F] text-white shrink-0"
                            >
                              <X className="w-3 h-3" strokeWidth={2.75} />
                            </span>
                          ) : isDoneOrActive ? (
                            <span
                              aria-hidden="true"
                              className={[
                                'inline-flex h-[22px] w-[22px] items-center justify-center rounded-full text-white shrink-0',
                                isCurrent ? 'bg-[#3A6B82]' : 'bg-[#2E4152]',
                              ].join(' ')}
                            >
                              <Check className="w-3 h-3" strokeWidth={2.75} />
                            </span>
                          ) : (
                            <span
                              aria-hidden="true"
                              className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-[4px] bg-[#F5F6F8] text-[11px] font-semibold text-[#44474B] shrink-0 tabular-nums"
                            >
                              {index + 1}
                            </span>
                          )}

                          <span
                            className={[
                              'leading-snug',
                              step.isCancelled
                                ? 'text-[12px] font-semibold text-[#AE2D3F]'
                                : isCurrent
                                  ? 'text-[13px] font-semibold text-[#141A21]'
                                  : isDoneOrActive
                                    ? 'text-[13px] font-normal text-[#141A21]'
                                    : 'text-[13px] font-normal text-[#44474B]',
                            ].join(' ')}
                          >
                            {step.isCancelled
                              ? DELIVERY_STATUS_LABELS.DIBATALKAN
                              : step.shortLabel}
                          </span>

                          {step.time ? (
                            <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                              {step.time}
                            </span>
                          ) : null}
                        </li>
                      )
                    })}
                  </ol>

                  {/* State Pre-Order Terisi Sebagian (Figma 2296:2875 / 2296:3023) */}
                  {allocSummary.isPartialPreOrder ? (
                    <div className="space-y-2 pt-0.5">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-[8px] bg-[#E8F5F7] px-3 py-2.5">
                          <p className="text-[12px] font-medium text-[#004E5E]">
                            Sudah tersedia
                          </p>
                          <p className="mt-0.5 text-[18px] font-semibold leading-tight text-[#141A21] tabular-nums">
                            {formatWeight(allocSummary.allocatedKg)}
                          </p>
                        </div>
                        <div className="rounded-[8px] bg-[#FFF5DB] px-3 py-2.5">
                          <p className="text-[12px] font-medium text-[#8C5705]">
                            Menunggu stok
                          </p>
                          <p className="mt-0.5 text-[18px] font-semibold leading-tight text-[#141A21] tabular-nums">
                            {formatWeight(allocSummary.waitingBackfillKg)}
                          </p>
                        </div>
                      </div>
                      <div className="h-2 w-full rounded-[4px] bg-[#FFF5DB] overflow-hidden">
                        <div
                          className="h-full bg-[#004E5E] transition-all"
                          style={{ width: `${allocatedPct}%` }}
                        />
                      </div>
                      <p className="text-[13px] leading-snug text-[#44474B]">
                        Dari {formatWeight(allocSummary.billableKg)} yang
                        dipesan. Sisanya diisi otomatis saat stok baru tersedia;
                        pesanan dikirim setelah terisi penuh.
                      </p>
                    </div>
                  ) : null}

                  {/* Footer / Aksi Kontekstual per Status */}
                  {isCancelled ? (
                    <p className="text-[13px] leading-snug text-[#44474B]">
                      {formatCancelledFooterLine(order)}
                    </p>
                  ) : isConfirmedInSession ? (
                    <p className="text-[13px] leading-snug text-[#141A21]">
                      Pesanan diterima. Terima kasih, pesanan telah selesai.
                    </p>
                  ) : isShipping ? (
                    <div className="space-y-2.5">
                      <p className="text-[13px] leading-snug text-[#44474B]">
                        {isShippingArrived
                          ? 'Pesanan telah tiba, menunggu konfirmasi Anda.'
                          : 'Pesanan sedang dalam perjalanan. Konfirmasi Diterima aktif setelah pesanan tiba di lokasi Anda.'}
                      </p>
                      <button
                        type="button"
                        disabled={
                          isResettingDemo ||
                          !isShippingArrived ||
                          confirmingOrderId === order.order_id
                        }
                        onClick={() => handleConfirmReceipt(order.order_id)}
                        className="w-full h-[44px] inline-flex items-center justify-center gap-2 rounded-[8px] bg-[#AE2D3F] hover:bg-[#932333] px-4 text-[13px] font-semibold text-white transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        {confirmingOrderId === order.order_id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : null}
                        <span>
                          {confirmingOrderId === order.order_id
                            ? 'Memproses...'
                            : 'Konfirmasi Diterima'}
                        </span>
                      </button>
                    </div>
                  ) : isWaitingNegotiation ? (
                    <div className="space-y-2.5">
                      <p className="text-[13px] leading-snug text-[#44474B]">
                        Pengajuan terkirim, menunggu negosiasi. Pengelola akan
                        menghubungi Anda lewat WhatsApp.
                      </p>
                      {isCancellable ? (
                        <button
                          type="button"
                          disabled={isResettingDemo}
                          onClick={() => setCancelTargetOrder(order)}
                          className="w-full h-[44px] inline-flex items-center justify-center rounded-[8px] border border-[#AE2D3F] bg-white hover:bg-[#FDF2F4] px-4 text-[13px] font-semibold text-[#AE2D3F] transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          Batalkan Pesanan
                        </button>
                      ) : null}
                    </div>
                  ) : isLockedInDelivery ? (
                    <div className="rounded-[8px] bg-[#EBEDF0] px-3 py-2.5 text-[13px] leading-snug text-[#141A21]">
                      {order.delivery_status === 'SEDANG_DISIAPKAN' &&
                      order.trip_recommendation_id
                        ? 'Tidak bisa dibatalkan: pesanan sudah masuk rencana pengiriman.'
                        : 'Tidak bisa dibatalkan karena pesanan sudah memasuki pengiriman.'}
                    </div>
                  ) : isCancellable ? (
                    <button
                      type="button"
                      disabled={isResettingDemo}
                      onClick={() => setCancelTargetOrder(order)}
                      className="w-full h-[44px] inline-flex items-center justify-center rounded-[8px] border border-[#AE2D3F] bg-white hover:bg-[#FDF2F4] px-4 text-[13px] font-semibold text-[#AE2D3F] transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      Batalkan Pesanan
                    </button>
                  ) : null}
                </article>
              )
            })}
          </section>
        )}
        </FadeUp>

        {/* Tombol Kembali ke Katalog di bawah halaman mobile (Figma 2157:535) */}
        <FadeUp delay={100}>
          <Link
            to="/pembeli/katalog"
            className="w-full h-[44px] inline-flex items-center justify-center rounded-[8px] border border-[#D8DCE2] bg-white hover:bg-[#F8FAFC] px-4 text-[13px] font-semibold text-[#141A21] transition-colors"
          >
            Kembali ke Katalog
          </Link>
        </FadeUp>
      </div>

      {/* Dialog Konfirmasi Batalkan Pesanan */}
      <CancelOrderSheet
        key={cancelTargetOrder?.order_id || 'cancel-sheet-closed'}
        order={cancelTargetOrder}
        loading={
          Boolean(cancelTargetOrder) &&
          cancellingOrderId === cancelTargetOrder.order_id
        }
        onConfirm={handleConfirmCancelOrder}
        onClose={() => setCancelTargetOrder(null)}
      />

      {/* ==================== TAMPILAN TABLET & DESKTOP (>= md) ==================== */}
      <div className="hidden md:block space-y-6">
        {/* Header Halaman + Badge PEMBAYARAN DISIMULASIKAN + Tombol Reset Data Demo (Figma 2595:885) */}
        <FadeUp>
        <header className="space-y-4 lg:space-y-3">
          <h1 className="font-display font-semibold lg:font-bold text-[34px] lg:text-[38px] leading-[40px] lg:leading-[1.1] tracking-[-0.5px] lg:tracking-[-0.015em] text-[#141A21]">
            Pesanan Saya
          </h1>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center rounded-[6px] bg-[#FFEDC2] px-2.5 py-1 text-[12px] font-semibold text-[#734208]">
              PEMBAYARAN DISIMULASIKAN
            </span>
            <button
              type="button"
              disabled={isResettingDemo}
              onClick={handleResetDemo}
              className="inline-flex h-[40px] items-center justify-center rounded-[8px] bg-[#004E5E] hover:bg-[#003A46] px-4 text-[12px] font-semibold leading-[16px] tracking-[0.1px] text-white transition-colors disabled:opacity-55 disabled:cursor-not-allowed shrink-0"
            >
              <span>{isResettingDemo ? 'Mereset...' : 'Reset Data Demo'}</span>
            </button>
          </div>
        </header>
        </FadeUp>

        {/* Daftar Kartu Pesanan */}
        <FadeUp delay={60}>
        {loadingOrders && orders.length === 0 ? (
          <div className="space-y-4">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-[#E2E8F0] bg-white p-6 space-y-3 animate-pulse"
              >
                <div className="h-5 w-36 rounded bg-[#EFF1F4]" />
                <div className="h-4 w-2/3 rounded bg-[#EFF1F4]" />
                <div className="h-7 w-full rounded bg-[#EFF1F4]" />
              </div>
            ))}
          </div>
        ) : orders.length === 0 ? (
          <section className="rounded-2xl border border-[#E2E8F0] bg-white p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-[#141A21]">
              Belum ada pesanan yang tercatat.
            </p>
            <p className="text-xs text-[#64748B]">
              Mulai pesan stroberi Bedugul melalui E-Katalog.
            </p>
            <div className="pt-1">
              <Link
                to="/pembeli/katalog"
                className="inline-flex items-center justify-center rounded-xl bg-[#AE2D3F] hover:bg-[#932333] px-5 py-2.5 text-sm font-semibold text-white transition-colors"
              >
                Lihat E-Katalog
              </Link>
            </div>
          </section>
        ) : (
          <section aria-label="Daftar pesanan pembeli" className="space-y-4">
            {orders.map((order) => {
              const steps = getOrderTrackingSteps(order)
              const activeStepIndex = steps.findIndex(
                (s) => s.key === order.delivery_status
              )
              const isCancelled = order.delivery_status === 'DIBATALKAN'
              const isCancellable = canCancelOrder(order)
              const shrinkageNote = isCancelled
                ? null
                : getShrinkageAdjustmentNote(order)
              const allocSummary = getOrderAllocationSummary(order)
              const allocatedPct =
                allocSummary.billableKg > 0
                  ? Math.min(
                      100,
                      Math.round(
                        (allocSummary.allocatedKg / allocSummary.billableKg) *
                          100
                      )
                    )
                  : 0

              const isShippingArrived =
                order.delivery_status === 'SEDANG_DIKIRIM' &&
                order.arrived_at != null
              const isShippingOnWay =
                order.delivery_status === 'SEDANG_DIKIRIM' &&
                order.arrived_at == null
              const isWaitingNegotiation =
                order.delivery_status === 'MENUNGGU_NEGOSIASI'
              const isLockedInDelivery =
                !isCancellable &&
                (order.delivery_status === 'SEDANG_DISIAPKAN' ||
                  order.delivery_status === 'SIAP_DIKIRIM')

              const isConfirmedInSession =
                Boolean(confirmedInSessionIds[order.order_id]) &&
                order.delivery_status === 'SELESAI'

              const hasFooterSection =
                isCancelled ||
                isConfirmedInSession ||
                isShippingArrived ||
                isShippingOnWay ||
                isWaitingNegotiation ||
                isCancellable ||
                isLockedInDelivery

              return (
                <article
                  key={order.order_id}
                  className="rounded-[12px] lg:rounded-2xl border border-[#D8DCE2] lg:border-[#E2E8F0] bg-white p-6 space-y-4 lg:shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                >
                  {/* Header Kartu: ID & Ringkasan Kiri, Pill Tipe Kanan */}
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="font-sans lg:font-mono text-[15px] lg:text-base font-semibold lg:font-bold leading-[22px] lg:leading-normal tracking-normal lg:tracking-tight text-[#141A21]">
                        {order.order_id}
                      </h2>
                      <span
                        className={[
                          'inline-flex items-center rounded-[4px] lg:rounded-lg border border-[#D8DCE2] bg-white px-2 py-0.5 lg:px-3 lg:py-1 text-[12px] lg:text-xs font-semibold lg:font-medium leading-[14px] lg:leading-normal shrink-0',
                          order.order_type === 'PRE_ORDER'
                            ? 'text-[#44474B]'
                            : 'text-[#2E4152] lg:text-[#44474B]',
                        ].join(' ')}
                      >
                        {formatOrderTypeLabel(order.order_type)}
                      </span>
                    </div>

                    <p className="text-xs sm:text-[13px] text-[#44474B]">
                      {buildOrderSubtitle(order)}
                    </p>

                    {shrinkageNote ? (
                      <p className="inline-block mt-1.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-1.5 text-xs text-[#44474B]">
                        {shrinkageNote}
                      </p>
                    ) : null}
                  </div>

                  {/* Stepper Progres Horizontal (dipadatkan di Tablet agar 5 langkah muat 1 baris tanpa overflow) */}
                  <div className="overflow-x-auto pb-0.5">
                    <ol className="flex items-center gap-1 lg:gap-2.5 min-w-max">
                      {steps.map((step, index) => {
                        const isDoneOrActive =
                          step.done ||
                          (activeStepIndex >= 0 && index <= activeStepIndex)
                        const isCurrent =
                          index === activeStepIndex ||
                          (isCancelled && step.isCancelled)
                        const isPastCompleted =
                          isDoneOrActive && !isCurrent && !step.isCancelled

                        return (
                          <Fragment key={`${step.key}-${index}`}>
                            <li className="flex items-center gap-1.5 lg:gap-2 shrink-0">
                              {step.isCancelled ? (
                                <span
                                  aria-hidden="true"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#AE2D3F] text-white"
                                >
                                  <X className="w-3.5 h-3.5" strokeWidth={2.6} />
                                </span>
                              ) : isDoneOrActive ? (
                                <span
                                  aria-hidden="true"
                                  className={[
                                    'inline-flex h-6 w-6 items-center justify-center rounded-full text-white',
                                    isCurrent
                                      ? 'bg-[#3A6B82] lg:bg-[#004E5E]'
                                      : isPastCompleted
                                        ? 'bg-[#2E4152] lg:bg-[#1D3B45]'
                                        : 'bg-[#3A6B82] lg:bg-[#004E5E]',
                                  ].join(' ')}
                                >
                                  <Check
                                    className="w-3.5 h-3.5"
                                    strokeWidth={2.6}
                                  />
                                </span>
                              ) : (
                                <span
                                  aria-hidden="true"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#EFF1F4] lg:bg-[#F1F5F9] font-mono text-xs font-medium text-[#44474B] lg:text-[#64748B]"
                                >
                                  {index + 1}
                                </span>
                              )}

                              <span
                                className={[
                                  'whitespace-nowrap',
                                  step.isCancelled
                                    ? 'text-[12px] lg:text-[13px] font-semibold text-[#AE2D3F]'
                                    : isCurrent
                                      ? 'text-[12px] lg:text-[13px] font-semibold lg:font-bold text-[#141A21]'
                                      : isDoneOrActive
                                        ? 'text-[12px] lg:text-[13px] font-medium text-[#141A21]'
                                        : 'text-[13px] font-normal text-[#44474B] lg:text-[#64748B]',
                                ].join(' ')}
                              >
                                {step.isCancelled
                                  ? DELIVERY_STATUS_LABELS.DIBATALKAN
                                  : step.shortLabel}
                              </span>

                              {step.time ? (
                                <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                                  {step.time}
                                </span>
                              ) : null}
                            </li>

                            {index < steps.length - 1 ? (
                              <span
                                aria-hidden="true"
                                className={[
                                  'h-px bg-[#D8DCE2] lg:bg-[#E2E8F0] shrink-0 lg:w-12',
                                  steps.length >= 5 ? 'w-3' : 'w-8',
                                ].join(' ')}
                              />
                            ) : null}
                          </Fragment>
                        )
                      })}
                    </ol>
                  </div>

                  {/* State Pre-Order Terisi Sebagian */}
                  {allocSummary.isPartialPreOrder ? (
                    <div className="space-y-2 lg:space-y-2.5 pt-1">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="rounded-[8px] lg:rounded-xl bg-[#E8F5F7] lg:bg-[#E0F4F8] px-3 py-2.5 lg:px-4 lg:py-3">
                          <p className="text-xs font-medium lg:font-semibold text-[#004E5E]">
                            Sudah tersedia
                          </p>
                          <p className="mt-0.5 font-sans lg:font-mono text-lg font-semibold lg:font-bold text-[#141A21] tabular-nums">
                            {formatWeight(allocSummary.allocatedKg)}
                          </p>
                        </div>

                        <div className="rounded-[8px] lg:rounded-xl bg-[#FFF5DB] lg:bg-[#FEF3C7] px-3 py-2.5 lg:px-4 lg:py-3">
                          <p className="text-xs font-medium lg:font-semibold text-[#8C5705] lg:text-[#92400E]">
                            Menunggu stok
                          </p>
                          <p className="mt-0.5 font-sans lg:font-mono text-lg font-semibold lg:font-bold text-[#141A21] tabular-nums">
                            {formatWeight(allocSummary.waitingBackfillKg)}
                          </p>
                        </div>
                      </div>

                      <div className="h-2 lg:h-1.5 w-full rounded-[4px] lg:rounded-full bg-[#FFF5DB] lg:bg-[#FDE68A]/75 overflow-hidden">
                        <div
                          className="h-full rounded-[4px] lg:rounded-full bg-[#004E5E] transition-all"
                          style={{ width: `${allocatedPct}%` }}
                        />
                      </div>

                      <p className="text-[13px] lg:text-xs text-[#44474B]">
                        Dari {formatWeight(allocSummary.billableKg)} yang
                        dipesan. Sisanya diisi otomatis saat stok baru tersedia;
                        pesanan dikirim setelah terisi penuh.
                      </p>
                    </div>
                  ) : null}

                  {/* Footer Kartu */}
                  {hasFooterSection ? (
                    <div
                      className={
                        isLockedInDelivery
                          ? 'lg:border-t lg:border-[#F1F5F9] lg:pt-4'
                          : 'border-t border-[#D8DCE2] lg:border-[#F1F5F9] pt-4'
                      }
                    >
                      {isCancelled ? (
                        <p className="text-xs sm:text-[13px] text-[#44474B]">
                          {formatCancelledFooterLine(order)}
                        </p>
                      ) : isConfirmedInSession ? (
                        <p className="text-[13px] text-[#141A21]">
                          Pesanan diterima. Terima kasih, pesanan telah selesai.
                        </p>
                      ) : isShippingArrived ? (
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <p className="text-xs sm:text-[13px] text-[#141A21] lg:text-[#44474B]">
                            Pesanan telah tiba, menunggu konfirmasi Anda.
                          </p>
                          <button
                            type="button"
                            disabled={
                              isResettingDemo ||
                              confirmingOrderId === order.order_id
                            }
                            onClick={() => handleConfirmReceipt(order.order_id)}
                            className="inline-flex items-center justify-center gap-2 h-[40px] lg:h-auto rounded-[8px] lg:rounded-xl bg-[#AE2D3F] hover:bg-[#932333] px-6 lg:px-5 lg:py-2.5 text-[12px] lg:text-[13px] font-semibold text-white transition-colors disabled:opacity-60"
                          >
                            {confirmingOrderId === order.order_id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : null}
                            <span>
                              {confirmingOrderId === order.order_id
                                ? 'Memproses...'
                                : 'Konfirmasi Diterima'}
                            </span>
                          </button>
                        </div>
                      ) : isShippingOnWay ? (
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <p className="text-xs sm:text-[13px] text-[#44474B]">
                            Pesanan sedang dalam perjalanan. Konfirmasi Diterima
                            aktif setelah pesanan tiba di lokasi Anda.
                          </p>
                          <button
                            type="button"
                            disabled
                            className="inline-flex items-center justify-center h-[40px] lg:h-auto rounded-[8px] lg:rounded-xl bg-[#AE2D3F] px-6 lg:px-5 lg:py-2.5 text-[12px] lg:text-[13px] font-semibold text-white opacity-45 cursor-not-allowed"
                          >
                            Konfirmasi Diterima
                          </button>
                        </div>
                      ) : isWaitingNegotiation ? (
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <p className="text-xs sm:text-[13px] text-[#44474B]">
                            Pengajuan terkirim, menunggu negosiasi. Pengelola
                            akan menghubungi Anda lewat WhatsApp.
                          </p>
                          {isCancellable ? (
                            <div className="flex items-center shrink-0">
                              <button
                                type="button"
                                disabled={isResettingDemo}
                                onClick={() => setCancelTargetOrder(order)}
                                className="inline-flex items-center justify-center h-[40px] lg:h-auto rounded-[8px] lg:rounded-xl border border-[#AE2D3F] bg-white hover:bg-[#FDF2F4] px-4 lg:py-2 text-[12px] lg:text-[13px] font-semibold text-[#AE2D3F] transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                              >
                                Batalkan Pesanan
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ) : isLockedInDelivery ? (
                        <div className="rounded-[8px] lg:rounded-xl bg-[#EBEDF0] lg:bg-[#F1F5F9] px-3 py-2.5 lg:px-4 lg:py-3 text-[13px] text-[#141A21] lg:text-[#44474B]">
                          {order.delivery_status === 'SEDANG_DISIAPKAN' &&
                          order.trip_recommendation_id
                            ? 'Tidak bisa dibatalkan: pesanan sudah masuk rencana pengiriman.'
                            : 'Tidak bisa dibatalkan karena pesanan sudah memasuki pengiriman.'}
                        </div>
                      ) : isCancellable ? (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={isResettingDemo}
                            onClick={() => setCancelTargetOrder(order)}
                            className="inline-flex items-center justify-center h-[40px] lg:h-auto rounded-[8px] lg:rounded-xl border border-[#AE2D3F] bg-white hover:bg-[#FDF2F4] px-4 lg:py-2 text-[12px] lg:text-[13px] font-semibold text-[#AE2D3F] transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            Batalkan Pesanan
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              )
            })}
          </section>
        )}
        </FadeUp>

        {/* Tombol Kembali ke Katalog di Kanan Bawah */}
        <FadeUp delay={100}>
          <div className="flex justify-end pt-1">
            <Link
              to="/pembeli/katalog"
              className="inline-flex items-center justify-center h-[40px] lg:h-auto rounded-[8px] lg:rounded-xl border border-[#D8DCE2] bg-white hover:bg-[#F8FAFC] px-6 lg:px-5 lg:py-2.5 text-[12px] lg:text-[13px] font-semibold text-[#141A21] transition-colors"
            >
              Kembali ke Katalog
            </Link>
          </div>
        </FadeUp>
      </div>
    </>
  )
}
