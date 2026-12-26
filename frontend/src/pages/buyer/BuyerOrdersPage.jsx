import { Fragment, useEffect, useState } from 'react'
import { Check, X } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { useCart } from '../../context/CartContext'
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
  formatWitaDateTime,
  getOrderAllocationSummary,
} from '../../utils/formatters'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import SimulatedPaymentBar from '../../components/buyer/SimulatedPaymentBar'
import BuyerOrderDetailMobile from '../../components/buyer/BuyerOrderDetailMobile'
import CancelOrderSheet from '../../components/buyer/CancelOrderSheet'
import {
  copyTextToClipboard,
  formatShortDayMonth,
  formatShortProductLabel,
  getOrderTrackingSteps,
} from '../../components/buyer/buyerHelpers'

function buildOrderSubtitle(order) {
  const buyerLabel =
    order.buyer_name || order.delivery_location_name || 'Pembeli'

  const items = Array.isArray(order.items) ? order.items : []
  let itemsText = '-'
  if (items.length === 1) {
    const it = items[0]
    const billableKg =
      it.actual_qty_kg !== null && it.actual_qty_kg !== undefined
        ? it.actual_qty_kg
        : it.qty_kg
    itemsText = `${formatWeight(billableKg)} ${formatShortProductLabel(
      it
    )} · ${formatRupiah(it.price_per_kg)} / kg`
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
    dateFragment = order.cancelled_at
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

const MOBILE_STATUS_PILL_LABELS = {
  MENUNGGU_NEGOSIASI: 'MENUNGGU NEGOSIASI',
  SEDANG_DISIAPKAN: 'DISIAPKAN',
  SIAP_DIKIRIM: 'SIAP DIKIRIM',
  SEDANG_DIKIRIM: 'DIKIRIM',
  SELESAI: 'SELESAI',
  DIBATALKAN: 'PESANAN DIBATALKAN',
}

function getMobileOrderCompactItems(order) {
  const items = Array.isArray(order?.items) ? order.items : []
  if (items.length === 0) {
    return '-'
  }
  return items
    .map((it) => {
      const billableKg =
        it.actual_qty_kg !== null && it.actual_qty_kg !== undefined
          ? it.actual_qty_kg
          : it.qty_kg
      return `${formatWeight(billableKg)} ${formatShortProductLabel(it)}`
    })
    .join(', ')
}

function buildMobileOrderSummary(order) {
  const items = Array.isArray(order?.items) ? order.items : []
  const compactItems = getMobileOrderCompactItems(order)
  const destinationName =
    order.delivery_location_name || order.buyer_name || 'Pembeli'

  if (order.delivery_status === 'SEDANG_DIKIRIM') {
    const pricePart =
      items.length === 1
        ? `${formatRupiah(items[0].price_per_kg)} / kg`
        : formatRupiah(order.total_amount)
    return `${destinationName} · ${compactItems} · ${pricePart}`
  }

  if (order.delivery_status === 'MENUNGGU_NEGOSIASI') {
    return `${compactItems} · diminta kirim ${formatShortDayMonth(
      order.requested_delivery_date
    )}`
  }

  if (
    order.delivery_status === 'SEDANG_DISIAPKAN' ||
    order.delivery_status === 'SIAP_DIKIRIM'
  ) {
    return `${compactItems} · kirim ${formatShortDayMonth(
      order.delivery_date || order.requested_delivery_date
    )}`
  }

  if (order.delivery_status === 'SELESAI') {
    return `${compactItems} · diterima ${formatShortDayMonth(
      order.received_at || order.delivery_date
    )}`
  }

  if (order.delivery_status === 'DIBATALKAN') {
    return order.cancelled_at
      ? `${compactItems} · dibatalkan ${formatShortDayMonth(order.cancelled_at)}`
      : `${compactItems} · dibatalkan`
  }

  return compactItems
}

function getMobileProgressConfig(status) {
  switch (status) {
    case 'MENUNGGU_NEGOSIASI':
      return { total: 5, filled: 1 }
    case 'SEDANG_DISIAPKAN':
      return { total: 4, filled: 1 }
    case 'SIAP_DIKIRIM':
      return { total: 4, filled: 2 }
    case 'SEDANG_DIKIRIM':
      return { total: 4, filled: 3 }
    case 'SELESAI':
      return { total: 4, filled: 4 }
    default:
      return null
  }
}

/**
 * Halaman Pesanan Saya untuk Pembeli (rute /pembeli/pesanan).
 * Mengikuti wireframe Pembeli – Pesanan Saya.
 */
export default function BuyerOrdersPage() {
  const { refreshTrigger, triggerRefresh, showToast, handleApiError } =
    useAppData()
  const { clearCart } = useCart()

  const [orders, setOrders] = useState([])
  const [loadingOrders, setLoadingOrders] = useState(true)
  const [confirmingOrderId, setConfirmingOrderId] = useState(null)
  const [resettingDemo, setResettingDemo] = useState(false)
  const [selectedOrderId, setSelectedOrderId] = useState(null)
  const [cancelTargetOrder, setCancelTargetOrder] = useState(null)
  const [cancellingOrderId, setCancellingOrderId] = useState(null)

  useEffect(() => {
    let cancelled = false

    async function fetchOrders() {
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
  }, [refreshTrigger, handleApiError])

  const handleConfirmReceipt = async (orderId) => {
    setConfirmingOrderId(orderId)
    try {
      await confirmOrderReceipt(orderId, {
        receipt_notes: 'Barang diterima dengan baik.',
      })
      showToast(
        `Pesanan ${orderId} telah dikonfirmasi diterima dan berstatus Selesai.`,
        'success'
      )
      await triggerRefresh()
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
      showToast(
        `Pesanan ${order.order_id} berhasil dibatalkan. Stok teralokasi telah dikembalikan.`,
        'success'
      )
      await triggerRefresh()
    } catch (error) {
      handleApiError(error, 'Gagal membatalkan pesanan.')
    } finally {
      setCancellingOrderId(null)
    }
  }

  const selectedOrder =
    orders.find((order) => order.order_id === selectedOrderId) || null

  const handleCopyDraftMessage = async (order) => {
    try {
      const ok = await copyTextToClipboard(order.whatsapp_draft_message)
      if (ok) {
        showToast('Draf pesan WhatsApp berhasil disalin.', 'success')
      } else {
        showToast('Tidak dapat menyalin draf pesan.', 'error')
      }
    } catch {
      showToast('Gagal menyalin draf pesan ke clipboard.', 'error')
    }
  }

  const handleResetDemo = async () => {
    setResettingDemo(true)
    try {
      const result = await resetDemo()
      clearCart()
      await triggerRefresh()
      showToast(
        result?.message || 'Data demo dikembalikan ke kondisi awal.',
        'success'
      )
    } catch (error) {
      handleApiError(error, 'Gagal mereset data demo.')
    } finally {
      setResettingDemo(false)
    }
  }

  return (
    <>
      {/* ==================== TAMPILAN MOBILE (< md) ==================== */}
      <div className="md:hidden space-y-3">
        {/* Banner simulasi monokrom */}
        <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5 flex items-center gap-3">
          <span className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-[var(--text-primary)] shrink-0">
            PEMBAYARAN DISIMULASIKAN
          </span>
          <p className="text-xs leading-snug text-[var(--text-primary)]">
            Tanpa transaksi uang sungguhan.
          </p>
        </div>

        {/* Daftar Kartu Pesanan Mobile */}
        {loadingOrders && orders.length === 0 ? (
          <div className="space-y-3 pb-24">
            {[1, 2, 3].map((idx) => (
              <div
                key={`mobile-order-skeleton-${idx}`}
                className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="h-5 w-36 rounded-[var(--radius-sm)] bg-[var(--bg-subtle)]" />
                  <div className="h-5 w-20 rounded-[var(--radius-pill)] bg-[var(--bg-subtle)]" />
                </div>
                <div className="h-4 w-3/4 rounded-[var(--radius-sm)] bg-[var(--bg-subtle)]" />
                <div className="h-1.5 w-full rounded-full bg-[var(--bg-subtle)]" />
              </div>
            ))}
          </div>
        ) : orders.length === 0 ? (
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Belum ada pesanan
            </p>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Pesanan stroberi Anda akan muncul di sini setelah checkout dari
              E-Katalog.
            </p>
            <div className="pt-1">
              <Button
                variant="primary"
                fullWidth
                to="/pembeli/katalog"
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Lihat E-Katalog
              </Button>
            </div>
          </section>
        ) : (
          <section
            aria-label="Daftar pesanan pembeli mobile"
            className="space-y-3 pb-24"
          >
            {orders.map((order) => {
              const statusPillLabel =
                MOBILE_STATUS_PILL_LABELS[order.delivery_status] ||
                order.delivery_status
              const summaryText = buildMobileOrderSummary(order)
              const progressConfig = getMobileProgressConfig(
                order.delivery_status
              )
              const isShipping = order.delivery_status === 'SEDANG_DIKIRIM'
              const isShippingArrived = isShipping && order.arrived_at != null
              const isWaitingNegotiation =
                order.delivery_status === 'MENUNGGU_NEGOSIASI'
              const isCancelled = order.delivery_status === 'DIBATALKAN'
              const isCancellable = canCancelOrder(order)
              const allocSummary = getOrderAllocationSummary(order)
              const cancelReason =
                order.cancel_reason || order.cancellation_reason || null

              return (
                <article
                  key={`mobile-${order.order_id}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedOrderId(order.order_id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      setSelectedOrderId(order.order_id)
                    }
                  }}
                  className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-2.5 cursor-pointer active:bg-[var(--bg-subtle)] transition-colors"
                >
                  {/* Baris 1: ID + tipe di kiri, status pill di kanan */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <h2 className="text-[15px] font-bold tracking-tight text-[var(--text-primary)]">
                        {order.order_id}
                      </h2>
                      <span className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-[var(--text-primary)]">
                        {order.order_type}
                      </span>
                    </div>
                    <span className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-primary)] shrink-0">
                      {statusPillLabel}
                    </span>
                  </div>

                  {/* Baris 2: Ringkasan muted */}
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)] break-words">
                    {summaryText}
                  </p>

                  {/* Baris 3: Progress bar bersegmen atau keterangan dibatalkan */}
                  {isCancelled ? (
                    <div className="space-y-0.5 text-xs text-[var(--text-secondary)]">
                      <p className="font-medium text-[var(--text-primary)]">
                        {DELIVERY_STATUS_LABELS.DIBATALKAN}
                      </p>
                      {order.cancelled_at ? (
                        <p>
                          Dibatalkan: {formatWitaDateTime(order.cancelled_at)}
                        </p>
                      ) : null}
                      {cancelReason ? <p>Alasan: {cancelReason}</p> : null}
                    </div>
                  ) : progressConfig ? (
                    <div
                      aria-label={`Progres pesanan ${progressConfig.filled} dari ${progressConfig.total}`}
                      className={[
                        'grid gap-1.5 pt-0.5',
                        progressConfig.total === 5
                          ? 'grid-cols-5'
                          : 'grid-cols-4',
                      ].join(' ')}
                    >
                      {Array.from({ length: progressConfig.total }).map(
                        (_, segIdx) => (
                          <span
                            key={`seg-${order.order_id}-${segIdx}`}
                            aria-hidden="true"
                            className={[
                              'h-1 rounded-full',
                              segIdx < progressConfig.filled
                                ? 'bg-[var(--progress-fill)]'
                                : 'bg-[var(--progress-track)]',
                            ].join(' ')}
                          />
                        )
                      )}
                    </div>
                  ) : null}

                  {/* Baris 4: Catatan & tombol aksi sesuai status */}
                  {isShipping ? (
                    <div
                      className="space-y-2.5 pt-0.5"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <p className="text-xs leading-snug text-[var(--text-secondary)]">
                        {isShippingArrived
                          ? 'Tekan setelah pesanan tiba dan Anda terima.'
                          : 'Pesanan sedang dalam perjalanan. Tombol aktif setelah pesanan tiba.'}
                      </p>
                      <Button
                        type="button"
                        variant="primary"
                        fullWidth
                        disabled={!isShippingArrived}
                        loading={confirmingOrderId === order.order_id}
                        onClick={(event) => {
                          event.stopPropagation()
                          handleConfirmReceipt(order.order_id)
                        }}
                        className="rounded-xl py-3 text-sm font-semibold"
                      >
                        Pesanan Selesai
                      </Button>
                    </div>
                  ) : null}

                  {allocSummary.isPartialPreOrder ? (
                    <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
                      Alokasi pre-order: {formatWeight(allocSummary.allocatedKg)}{' '}
                      teralokasi dari {formatWeight(allocSummary.billableKg)} (
                      {formatWeight(allocSummary.waitingBackfillKg)} menunggu
                      stok).
                    </p>
                  ) : null}

                  {isWaitingNegotiation ? (
                    <p className="text-xs leading-snug text-[var(--text-secondary)] pt-0.5">
                      Pengelola akan menghubungi Anda via WhatsApp.
                    </p>
                  ) : null}

                  {isCancellable ? (
                    <div
                      className="pt-0.5"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <Button
                        type="button"
                        variant="secondary"
                        fullWidth
                        onClick={(event) => {
                          event.stopPropagation()
                          setCancelTargetOrder(order)
                        }}
                        className="rounded-xl py-3 text-sm font-semibold"
                      >
                        Batalkan Pesanan
                      </Button>
                    </div>
                  ) : null}
                </article>
              )
            })}
          </section>
        )}
      </div>

      {/* Sub-layar Penuh Detail Pesanan Mobile (< md) */}
      <BuyerOrderDetailMobile
        order={selectedOrder}
        confirmingOrderId={confirmingOrderId}
        isCancelSheetOpen={Boolean(cancelTargetOrder)}
        onClose={() => setSelectedOrderId(null)}
        onConfirmReceipt={handleConfirmReceipt}
        onOpenCancelSheet={(order) => setCancelTargetOrder(order)}
      />

      {/* Dialog / Bottom Sheet Batalkan Pesanan (Mobile, Tablet, Desktop) */}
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

      {/* ==================== TAMPILAN TABLET (md sampai < lg) ==================== */}
      <div className="hidden md:block lg:hidden space-y-5">
        {/* Header 1 Baris: Pembeli + Pesanan Saya kiri, Reset Demo kanan */}
        <header className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Pembeli
            </p>
            <h1 className="mt-0.5 text-[28px] font-bold tracking-tight leading-tight text-[var(--text-primary)]">
              Pesanan Saya
            </h1>
          </div>

          <Button
            variant="secondary"
            size="sm"
            loading={resettingDemo}
            onClick={handleResetDemo}
            className="rounded-xl px-4 py-2.5 text-xs font-semibold shrink-0"
          >
            Reset Demo
          </Button>
        </header>

        {/* Banner Simulasi 1 Baris */}
        <SimulatedPaymentBar className="rounded-xl" />

        {/* Daftar Kartu Pesanan Vertikal */}
        {loadingOrders && orders.length === 0 ? (
          <div className="space-y-4">
            {[1, 2, 3].map((idx) => (
              <div
                key={`tablet-order-skeleton-${idx}`}
                className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="h-5 w-32 rounded-[var(--radius-sm)] bg-[var(--bg-subtle)]" />
                  <div className="h-5 w-20 rounded-[var(--radius-pill)] bg-[var(--bg-subtle)]" />
                </div>
                <div className="h-4 w-2/3 rounded-[var(--radius-sm)] bg-[var(--bg-subtle)]" />
                <div className="h-6 w-full rounded-[var(--radius-sm)] bg-[var(--bg-subtle)]" />
              </div>
            ))}
          </div>
        ) : orders.length === 0 ? (
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center space-y-3">
            <p className="text-sm text-[var(--text-secondary)]">
              Belum ada pesanan yang tercatat.
            </p>
            <Button
              variant="primary"
              size="sm"
              to="/pembeli/katalog"
              className="rounded-xl px-5 py-2.5 text-xs font-semibold"
            >
              Lihat E-Katalog
            </Button>
          </section>
        ) : (
          <section
            aria-label="Daftar pesanan pembeli tablet"
            className="space-y-4"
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
              const cancelReason =
                order.cancel_reason || order.cancellation_reason || null

              const isShippingArrived =
                order.delivery_status === 'SEDANG_DIKIRIM' &&
                order.arrived_at != null
              const isShippingOnWay =
                order.delivery_status === 'SEDANG_DIKIRIM' &&
                order.arrived_at == null
              const isWaitingNegotiation =
                order.delivery_status === 'MENUNGGU_NEGOSIASI'
              const isReadyToShip = order.delivery_status === 'SIAP_DIKIRIM'

              return (
                <article
                  key={`tablet-${order.order_id}`}
                  className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3.5"
                >
                  {/* Header Kartu + Metadata */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="text-base font-bold text-[var(--text-primary)]">
                        {order.order_id}
                      </h2>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isCancelled ? (
                          <Badge variant="outline" uppercase>
                            {DELIVERY_STATUS_LABELS.DIBATALKAN}
                          </Badge>
                        ) : null}
                        <Badge variant="neutral">{order.order_type}</Badge>
                      </div>
                    </div>

                    <p className="text-xs text-[var(--text-secondary)]">
                      {buildOrderSubtitle(order)}
                    </p>

                    {shrinkageNote ? (
                      <p className="text-xs text-[var(--text-secondary)] bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-[var(--radius-sm)] px-2.5 py-1.5 inline-block mt-1">
                        {shrinkageNote}
                      </p>
                    ) : null}

                    {allocSummary.isPartialPreOrder ? (
                      <p className="text-xs text-[var(--text-secondary)] bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-[var(--radius-sm)] px-2.5 py-1.5 inline-block mt-1">
                        Alokasi pre-order:{' '}
                        <span className="font-semibold text-[var(--text-primary)]">
                          {formatWeight(allocSummary.allocatedKg)}
                        </span>{' '}
                        teralokasi dari {formatWeight(allocSummary.billableKg)}{' '}
                        ({formatWeight(allocSummary.waitingBackfillKg)} menunggu
                        stok).
                      </p>
                    ) : null}
                  </div>

                  {/* Stepper Progres Horizontal Rapi 1 Baris (aman untuk 2 langkah DIBATALKAN & step.time null) */}
                  <ol className="flex items-center gap-2 w-full overflow-x-auto pb-0.5">
                    {steps.map((step, index) => {
                      const isDoneOrActive =
                        step.done ||
                        (activeStepIndex >= 0 && index <= activeStepIndex)
                      const isCurrent =
                        index === activeStepIndex ||
                        (isCancelled && step.isCancelled)

                      return (
                        <Fragment
                          key={`tablet-${order.order_id}-${step.key}-${index}`}
                        >
                          <li className="flex items-center gap-1.5 shrink-0">
                            {step.isCancelled ? (
                              <span
                                aria-hidden="true"
                                className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--text-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)] shrink-0"
                              >
                                <X className="w-3.5 h-3.5" strokeWidth={2.5} />
                              </span>
                            ) : isDoneOrActive ? (
                              <span
                                aria-hidden="true"
                                className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] shrink-0"
                              >
                                <Check
                                  className="w-3.5 h-3.5"
                                  strokeWidth={2.5}
                                />
                              </span>
                            ) : (
                              <span
                                aria-hidden="true"
                                className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] shrink-0"
                              >
                                {index + 1}
                              </span>
                            )}

                            <span
                              className={[
                                'text-xs whitespace-nowrap',
                                isCurrent
                                  ? 'font-bold text-[var(--text-primary)]'
                                  : isDoneOrActive
                                    ? 'font-medium text-[var(--text-primary)]'
                                    : 'font-normal text-[var(--text-secondary)]',
                              ].join(' ')}
                            >
                              {step.isCancelled
                                ? DELIVERY_STATUS_LABELS.DIBATALKAN
                                : step.shortLabel}
                            </span>
                            {step.time ? (
                              <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                                {step.time}
                              </span>
                            ) : null}
                          </li>

                          {index < steps.length - 1 ? (
                            <span
                              aria-hidden="true"
                              className={[
                                'h-px flex-1 min-w-3 max-w-8',
                                index < activeStepIndex || isCancelled
                                  ? 'bg-[var(--border-dashed)]'
                                  : 'bg-[var(--border-default)]',
                              ].join(' ')}
                            />
                          ) : null}
                        </Fragment>
                      )
                    })}
                  </ol>

                  {isCancelled ? (
                    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)] space-y-1">
                      <p className="font-semibold text-[var(--text-primary)]">
                        {DELIVERY_STATUS_LABELS.DIBATALKAN}
                      </p>
                      {order.cancelled_at ? (
                        <p>
                          Dibatalkan pada:{' '}
                          {formatWitaDateTime(order.cancelled_at)}
                        </p>
                      ) : null}
                      {cancelReason ? <p>Alasan: {cancelReason}</p> : null}
                    </div>
                  ) : null}

                  {/* Keterangan Status & Tombol Aksi */}
                  {isShippingArrived ? (
                    <div className="space-y-3">
                      <p className="text-xs font-medium text-[var(--text-primary)]">
                        Pesanan telah tiba. Mohon konfirmasi jika barang sudah
                        Anda terima.
                      </p>
                      <div className="flex justify-end">
                        <Button
                          variant="primary"
                          size="sm"
                          loading={confirmingOrderId === order.order_id}
                          onClick={() => handleConfirmReceipt(order.order_id)}
                          className="rounded-xl px-5 py-2.5 text-xs font-semibold"
                        >
                          Konfirmasi Diterima
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  {isShippingOnWay ? (
                    <div className="space-y-3">
                      <p className="text-xs text-[var(--text-secondary)]">
                        Pesanan sedang dalam perjalanan. Konfirmasi Diterima
                        aktif setelah pesanan tiba di lokasi Anda.
                      </p>
                      <div className="flex justify-end">
                        <Button
                          variant="primary"
                          size="sm"
                          disabled
                          className="rounded-xl px-5 py-2.5 text-xs font-semibold"
                        >
                          Konfirmasi Diterima
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  {isReadyToShip ? (
                    <p className="text-xs text-[var(--text-secondary)]">
                      Pesanan sudah disiapkan dan menunggu jadwal keberangkatan
                      armada.
                    </p>
                  ) : null}

                  {isWaitingNegotiation ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-[var(--text-primary)]">
                        Menunggu pengelola menghubungi Anda untuk negosiasi (via
                        WhatsApp).
                      </p>
                      <div className="flex flex-wrap items-center gap-3 shrink-0">
                        {order.whatsapp_draft_message ? (
                          <button
                            type="button"
                            onClick={() => handleCopyDraftMessage(order)}
                            className="text-xs font-medium text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--text-primary)]"
                          >
                            Salin Pesan
                          </button>
                        ) : null}
                        {order.whatsapp_url ? (
                          <a
                            href={order.whatsapp_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-semibold text-[var(--text-primary)] underline underline-offset-2"
                          >
                            Buka WhatsApp
                          </a>
                        ) : null}
                        {isCancellable ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setCancelTargetOrder(order)}
                            className="rounded-xl px-4 py-2 text-xs font-semibold"
                          >
                            Batalkan Pesanan
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : isCancellable ? (
                    <div className="flex justify-end">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setCancelTargetOrder(order)}
                        className="rounded-xl px-4 py-2 text-xs font-semibold"
                      >
                        Batalkan Pesanan
                      </Button>
                    </div>
                  ) : null}
                </article>
              )
            })}
          </section>
        )}

        {/* Tombol Kembali ke Katalog Rata Kanan */}
        <div className="flex justify-end pt-1">
          <Button
            variant="secondary"
            size="sm"
            to="/pembeli/katalog"
            className="rounded-xl px-5 py-2.5 text-xs font-semibold"
          >
            Kembali ke Katalog
          </Button>
        </div>
      </div>

      {/* ==================== TAMPILAN DESKTOP (>= lg) ==================== */}
      <div className="hidden lg:block space-y-6">
        {/* Header Halaman */}
      <header>
        <p className="text-xs font-medium text-[var(--text-secondary)]">
          Pembeli
        </p>
        <h1 className="mt-0.5 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
          Pesanan Saya
        </h1>
      </header>

      {/* Bar Info Pembayaran Disimulasikan */}
      <SimulatedPaymentBar />

      {/* Daftar Kartu Pesanan */}
      {loadingOrders && orders.length === 0 ? (
        <div className="space-y-4">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3"
            >
              <div className="h-5 w-36 rounded-[var(--radius-sm)] bg-[var(--bg-subtle)]" />
              <div className="h-4 w-2/3 rounded-[var(--radius-sm)] bg-[var(--bg-subtle)]" />
              <div className="h-6 w-full rounded-[var(--radius-sm)] bg-[var(--bg-subtle)]" />
            </div>
          ))}
        </div>
      ) : orders.length === 0 ? (
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center space-y-3">
          <p className="text-sm text-[var(--text-secondary)]">
            Belum ada pesanan yang tercatat.
          </p>
          <Button variant="primary" size="sm" to="/pembeli/katalog">
            Lihat E-Katalog
          </Button>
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
            const cancelReason =
              order.cancel_reason || order.cancellation_reason || null

            const isShippingArrived =
              order.delivery_status === 'SEDANG_DIKIRIM' &&
              order.arrived_at != null
            const isShippingOnWay =
              order.delivery_status === 'SEDANG_DIKIRIM' &&
              order.arrived_at == null
            const isWaitingNegotiation =
              order.delivery_status === 'MENUNGGU_NEGOSIASI'
            const isReadyToShip = order.delivery_status === 'SIAP_DIKIRIM'

            return (
              <article
                key={order.order_id}
                className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4"
              >
                {/* Baris Atas: ID Pesanan & Tipe */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-base font-bold text-[var(--text-primary)]">
                      {order.order_id}
                    </h2>
                    <div className="flex items-center gap-2 shrink-0">
                      {isCancelled ? (
                        <Badge variant="outline" uppercase>
                          {DELIVERY_STATUS_LABELS.DIBATALKAN}
                        </Badge>
                      ) : null}
                      <Badge variant="neutral">{order.order_type}</Badge>
                    </div>
                  </div>

                  <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                    {buildOrderSubtitle(order)}
                  </p>

                  {shrinkageNote ? (
                    <p className="text-xs text-[var(--text-secondary)] bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-[var(--radius-sm)] px-2.5 py-1.5 inline-block mt-1">
                      {shrinkageNote}
                    </p>
                  ) : null}

                  {allocSummary.isPartialPreOrder ? (
                    <p className="text-xs text-[var(--text-secondary)] bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-[var(--radius-sm)] px-2.5 py-1.5 inline-block mt-1">
                      Alokasi pre-order:{' '}
                      <span className="font-semibold text-[var(--text-primary)]">
                        {formatWeight(allocSummary.allocatedKg)}
                      </span>{' '}
                      teralokasi dari {formatWeight(allocSummary.billableKg)} (
                      {formatWeight(allocSummary.waitingBackfillKg)} menunggu
                      stok baru).
                    </p>
                  ) : null}
                </div>

                {/* Progress Stepper Horizontal (aman untuk 2 langkah DIBATALKAN & step.time null) */}
                <div className="overflow-x-auto pb-1">
                  <ol className="flex items-center gap-2 min-w-max">
                    {steps.map((step, index) => {
                      const isDoneOrActive =
                        step.done ||
                        (activeStepIndex >= 0 && index <= activeStepIndex)
                      const isCurrent =
                        index === activeStepIndex ||
                        (isCancelled && step.isCancelled)

                      return (
                        <Fragment key={`${step.key}-${index}`}>
                          <li className="flex items-center gap-2 shrink-0">
                            {step.isCancelled ? (
                              <span
                                aria-hidden="true"
                                className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--text-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                              >
                                <X className="w-3.5 h-3.5" strokeWidth={2.5} />
                              </span>
                            ) : isDoneOrActive ? (
                              <span
                                aria-hidden="true"
                                className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                              >
                                <Check
                                  className="w-3.5 h-3.5"
                                  strokeWidth={2.5}
                                />
                              </span>
                            ) : (
                              <span
                                aria-hidden="true"
                                className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)]"
                              >
                                {index + 1}
                              </span>
                            )}

                            <span
                              className={[
                                'text-xs sm:text-sm whitespace-nowrap',
                                isCurrent
                                  ? 'font-bold text-[var(--text-primary)]'
                                  : isDoneOrActive
                                    ? 'font-medium text-[var(--text-primary)]'
                                    : 'font-normal text-[var(--text-secondary)]',
                              ].join(' ')}
                            >
                              {step.isCancelled
                                ? DELIVERY_STATUS_LABELS.DIBATALKAN
                                : step.shortLabel}
                            </span>
                            {step.time ? (
                              <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                                {step.time}
                              </span>
                            ) : null}
                          </li>

                          {index < steps.length - 1 ? (
                            <span
                              aria-hidden="true"
                              className={[
                                'h-px w-8 sm:w-12 shrink-0',
                                index < activeStepIndex || isCancelled
                                  ? 'bg-[var(--border-dashed)]'
                                  : 'bg-[var(--border-default)]',
                              ].join(' ')}
                            />
                          ) : null}
                        </Fragment>
                      )
                    })}
                  </ol>
                </div>

                {isCancelled ? (
                  <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)] space-y-1">
                    <p className="font-semibold text-[var(--text-primary)]">
                      {DELIVERY_STATUS_LABELS.DIBATALKAN}
                    </p>
                    {order.cancelled_at ? (
                      <p>
                        Dibatalkan pada:{' '}
                        {formatWitaDateTime(order.cancelled_at)}
                      </p>
                    ) : null}
                    {cancelReason ? <p>Alasan: {cancelReason}</p> : null}
                  </div>
                ) : null}

                {/* Pesan Status & Tombol Aksi */}
                {isShippingArrived ? (
                  <div className="space-y-3">
                    <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                      Pesanan telah tiba. Mohon konfirmasi jika barang sudah
                      Anda terima.
                    </p>
                    <div className="flex justify-end">
                      <Button
                        variant="primary"
                        size="sm"
                        loading={confirmingOrderId === order.order_id}
                        onClick={() => handleConfirmReceipt(order.order_id)}
                      >
                        Konfirmasi Diterima
                      </Button>
                    </div>
                  </div>
                ) : null}

                {isShippingOnWay ? (
                  <div className="space-y-3">
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                      Pesanan sedang dalam perjalanan. Konfirmasi Diterima aktif
                      setelah pesanan tiba di lokasi Anda.
                    </p>
                    <div className="flex justify-end">
                      <Button variant="primary" size="sm" disabled>
                        Konfirmasi Diterima
                      </Button>
                    </div>
                  </div>
                ) : null}

                {isReadyToShip ? (
                  <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                    Pesanan sudah disiapkan dan menunggu jadwal keberangkatan
                    armada.
                  </p>
                ) : null}

                {isWaitingNegotiation ? (
                  <div className="space-y-3">
                    <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                      Menunggu pengelola menghubungi Anda untuk negosiasi.
                    </p>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {isCancellable ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCancelTargetOrder(order)}
                        >
                          Batalkan Pesanan
                        </Button>
                      ) : null}
                      {order.whatsapp_draft_message ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleCopyDraftMessage(order)}
                        >
                          Salin Pesan
                        </Button>
                      ) : null}
                      <Button
                        variant="secondary"
                        size="sm"
                        href={order.whatsapp_url || undefined}
                        target="_blank"
                        disabled={!order.whatsapp_url}
                      >
                        Buka WhatsApp
                      </Button>
                    </div>
                  </div>
                ) : isCancellable ? (
                  <div className="flex justify-end">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setCancelTargetOrder(order)}
                    >
                      Batalkan Pesanan
                    </Button>
                  </div>
                ) : null}
              </article>
            )
          })}
        </section>
      )}
      </div>
    </>
  )
}
