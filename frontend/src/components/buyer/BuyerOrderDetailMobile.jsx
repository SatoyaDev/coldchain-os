import { useEffect } from 'react'
import { Check, ChevronLeft, X } from 'lucide-react'
import {
  DELIVERY_STATUS_LABELS,
  canCancelOrder,
  formatRupiah,
  formatWeight,
  formatWitaDate,
  formatWitaDateTime,
  getOrderAllocationSummary,
} from '../../utils/formatters'
import Button from '../ui/Button'
import {
  formatShortProductLabel,
  getOrderTrackingSteps,
} from './buyerHelpers'

function getBillableKg(item) {
  return item?.actual_qty_kg !== null && item?.actual_qty_kg !== undefined
    ? item.actual_qty_kg
    : item?.qty_kg
}

function getReweighedShrinkageSummary(order) {
  const items = Array.isArray(order?.items) ? order.items : []
  const reweighed = items.filter(
    (item) =>
      item.actual_qty_kg !== null &&
      item.actual_qty_kg !== undefined &&
      Number(item.actual_qty_kg) < Number(item.qty_kg)
  )
  if (reweighed.length === 0) {
    return null
  }
  const orderedTotal = reweighed.reduce(
    (sum, item) => sum + Number(item.qty_kg || 0),
    0
  )
  const actualTotal = reweighed.reduce(
    (sum, item) => sum + Number(item.actual_qty_kg || 0),
    0
  )
  const shrinkageTotal = Math.max(0, orderedTotal - actualTotal)
  return `Timbang ulang: berat aktual ${formatWeight(
    actualTotal
  )} dari ${formatWeight(orderedTotal)} (susut ${formatWeight(
    shrinkageTotal
  )}). Total tagihan disesuaikan menjadi ${formatRupiah(order.total_amount)}.`
}

/**
 * Sub-layar penuh Detail Pesanan khusus mobile (< md)
 * mengikuti 3 desain Detail Pesanan (Menunggu Negosiasi, Disiapkan, Telah Tiba)
 * dalam mode wireframe monokrom murni.
 */
export default function BuyerOrderDetailMobile({
  order,
  confirmingOrderId = null,
  isCancelSheetOpen = false,
  onClose,
  onConfirmReceipt,
  onOpenCancelSheet,
}) {
  useEffect(() => {
    if (!order || isCancelSheetOpen) {
      return undefined
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [order, isCancelSheetOpen, onClose])

  if (!order) {
    return null
  }

  const items = Array.isArray(order.items) ? order.items : []
  const isWaitingNegotiation = order.delivery_status === 'MENUNGGU_NEGOSIASI'
  const isPreparing = order.delivery_status === 'SEDANG_DISIAPKAN'
  const isShipping = order.delivery_status === 'SEDANG_DIKIRIM'
  const isCancelled = order.delivery_status === 'DIBATALKAN'
  const isShippingArrived = isShipping && order.arrived_at != null
  const isOrderCancellable = canCancelOrder(order)
  const allocSummary = getOrderAllocationSummary(order)

  const hasStickyFooter = isOrderCancellable || isShipping
  const destinationName =
    order.delivery_location_name || order.buyer_name || 'Pembeli'
  const orderTypeLabel = order.order_type === 'PRE_ORDER' ? 'Pre-order' : 'Reguler'
  const headerSubtitle = isCancelled
    ? `${orderTypeLabel} · ${DELIVERY_STATUS_LABELS.DIBATALKAN}`
    : isWaitingNegotiation
      ? 'Pre-order · menunggu negosiasi'
      : `${orderTypeLabel} · ${destinationName}`

  const detailSteps = getOrderTrackingSteps(order)
  const activeStepIndex = detailSteps.findIndex(
    (step) => step.key === order.delivery_status
  )

  const shrinkageSummary = isCancelled ? null : getReweighedShrinkageSummary(order)
  const recipientText = [order.recipient_name, order.recipient_phone]
    .filter(Boolean)
    .join(' · ')
  const cancellationReason =
    order.cancel_reason || order.cancellation_reason || null

  return (
    <div
      className="fixed inset-0 z-40 bg-[var(--bg-surface)] flex flex-col md:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mobile-order-detail-title"
    >
      {/* Sticky Top Header */}
      <header className="shrink-0 border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 flex items-center gap-3">
        <button
          type="button"
          onClick={onClose}
          aria-label="Kembali ke Pesanan Saya"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div className="min-w-0 leading-tight">
          <h1
            id="mobile-order-detail-title"
            className="text-base font-bold tracking-tight text-[var(--text-primary)] truncate"
          >
            {order.order_id}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)] truncate">
            {headerSubtitle}
          </p>
        </div>
      </header>

      {/* Konten Scrollable */}
      <div
        className={[
          'flex-1 overflow-y-auto p-4 space-y-4',
          hasStickyFooter ? 'pb-28' : 'pb-8',
        ].join(' ')}
      >
        {/* Kartu 1 — Ringkasan Pesanan */}
        <section
          aria-label="Ringkasan pesanan"
          className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-2.5"
        >
          {isWaitingNegotiation ? (
            <>
              <div className="flex items-start justify-between gap-4 text-sm">
                <span className="text-[var(--text-secondary)] shrink-0">
                  Diajukan
                </span>
                <div className="text-right font-medium text-[var(--text-primary)] space-y-0.5">
                  {items.length > 0 ? (
                    items.map((item, idx) => (
                      <p key={`${item.product_id || 'item'}-${idx}`}>
                        {formatWeight(getBillableKg(item))}{' '}
                        {formatShortProductLabel(item)}
                      </p>
                    ))
                  ) : (
                    <p>-</p>
                  )}
                </div>
              </div>

              <div className="flex items-start justify-between gap-4 text-sm">
                <span className="text-[var(--text-secondary)] shrink-0">
                  Harga katalog (acuan)
                </span>
                <div className="text-right font-medium text-[var(--text-primary)] space-y-0.5">
                  {items.length === 1 ? (
                    <p>{formatRupiah(items[0].price_per_kg)} / kg</p>
                  ) : items.length > 1 ? (
                    items.map((item, idx) => (
                      <p key={`price-${item.product_id || idx}`}>
                        {formatShortProductLabel(item)}:{' '}
                        {formatRupiah(item.price_per_kg)} / kg
                      </p>
                    ))
                  ) : (
                    <p>-</p>
                  )}
                </div>
              </div>

              <div className="flex items-start justify-between gap-4 text-sm">
                <span className="text-[var(--text-secondary)] shrink-0">
                  Penerima
                </span>
                <span className="text-right font-medium text-[var(--text-primary)] break-words">
                  {recipientText || '-'}
                </span>
              </div>

              <div className="flex items-start justify-between gap-4 text-sm">
                <span className="text-[var(--text-secondary)] shrink-0">
                  Diminta kirim
                </span>
                <span className="text-right font-medium text-[var(--text-primary)]">
                  {formatWitaDate(order.requested_delivery_date)}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-start justify-between gap-4 text-sm">
                <span className="text-[var(--text-secondary)] shrink-0">
                  Pesanan
                </span>
                <div className="text-right font-medium text-[var(--text-primary)] space-y-0.5">
                  {items.length > 0 ? (
                    items.map((item, idx) => {
                      const isReweighed =
                        item.actual_qty_kg !== null &&
                        item.actual_qty_kg !== undefined &&
                        Number(item.actual_qty_kg) < Number(item.qty_kg)
                      return (
                        <p key={`${item.product_id || 'item'}-${idx}`}>
                          {formatWeight(getBillableKg(item))}{' '}
                          {formatShortProductLabel(item)}
                          {isReweighed ? (
                            <span className="block text-[11px] font-normal text-[var(--text-secondary)]">
                              dipesan {formatWeight(item.qty_kg)} (aktual{' '}
                              {formatWeight(item.actual_qty_kg)})
                            </span>
                          ) : null}
                        </p>
                      )
                    })
                  ) : (
                    <p>-</p>
                  )}
                </div>
              </div>

              <div className="flex items-start justify-between gap-4 text-sm">
                <span className="text-[var(--text-secondary)] shrink-0">
                  {order.order_type === 'PRE_ORDER'
                    ? 'Harga disepakati'
                    : 'Harga'}
                </span>
                <div className="text-right font-medium text-[var(--text-primary)] space-y-0.5">
                  {items.length === 1 ? (
                    <p>{formatRupiah(items[0].price_per_kg)} / kg</p>
                  ) : items.length > 1 ? (
                    items.map((item, idx) => (
                      <p key={`price-${item.product_id || idx}`}>
                        {formatShortProductLabel(item)}:{' '}
                        {formatRupiah(item.price_per_kg)} / kg
                      </p>
                    ))
                  ) : (
                    <p>-</p>
                  )}
                </div>
              </div>

              <div className="flex items-start justify-between gap-4 text-sm">
                <span className="text-[var(--text-secondary)] shrink-0">
                  Penerima
                </span>
                <span className="text-right font-medium text-[var(--text-primary)] break-words">
                  {recipientText || '-'}
                </span>
              </div>

              <div className="flex items-start justify-between gap-4 text-sm">
                <span className="text-[var(--text-secondary)] shrink-0">
                  Tanggal kirim
                </span>
                <span className="text-right font-medium text-[var(--text-primary)]">
                  {formatWitaDate(
                    order.delivery_date || order.requested_delivery_date
                  )}
                </span>
              </div>

              <div className="flex items-start justify-between gap-4 text-sm">
                <span className="text-[var(--text-secondary)] shrink-0">
                  Total
                </span>
                <span className="text-right font-bold text-[var(--text-primary)]">
                  {formatRupiah(order.total_amount)}
                </span>
              </div>

              {shrinkageSummary ? (
                <p className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {shrinkageSummary}
                </p>
              ) : null}

              {allocSummary.isPartialPreOrder ? (
                <p className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                  Alokasi stok pre-order:{' '}
                  <span className="font-semibold text-[var(--text-primary)]">
                    {formatWeight(allocSummary.allocatedKg)}
                  </span>{' '}
                  teralokasi dari {formatWeight(allocSummary.billableKg)} (
                  {formatWeight(allocSummary.waitingBackfillKg)} menunggu stok
                  baru).
                </p>
              ) : null}
            </>
          )}
        </section>

        {/* Kartu 2 — Status pesanan */}
        <section
          aria-label="Status pesanan"
          className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Status pesanan
            </h2>
            {isCancelled ? (
              <span className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[var(--text-primary)]">
                {DELIVERY_STATUS_LABELS.DIBATALKAN}
              </span>
            ) : null}
          </div>

          <ol className="space-y-3">
            {detailSteps.map((step, index) => {
              const isDoneOrActive =
                step.done || (activeStepIndex >= 0 && index <= activeStepIndex)
              const isCurrent =
                index === activeStepIndex ||
                (isCancelled && step.isCancelled)

              return (
                <li
                  key={`${step.key}-${index}`}
                  className="flex items-center gap-3"
                >
                  {step.isCancelled ? (
                    <span
                      aria-hidden="true"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--text-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)] shrink-0"
                    >
                      <X className="w-3.5 h-3.5" strokeWidth={2.5} />
                    </span>
                  ) : isDoneOrActive ? (
                    <span
                      aria-hidden="true"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                    </span>
                  ) : (
                    <span
                      aria-hidden="true"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] shrink-0"
                    >
                      {index + 1}
                    </span>
                  )}

                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <span
                      className={[
                        'text-sm',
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
                    {isCurrent && !isCancelled ? (
                      <span className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-primary)]">
                        SAAT INI
                      </span>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ol>

          {isCancelled ? (
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2.5 space-y-1 text-xs text-[var(--text-secondary)]">
              <p className="font-semibold text-[var(--text-primary)]">
                {DELIVERY_STATUS_LABELS.DIBATALKAN}
              </p>
              {order.cancelled_at ? (
                <p>Dibatalkan pada: {formatWitaDateTime(order.cancelled_at)}</p>
              ) : null}
              {cancellationReason ? (
                <p>Alasan: {cancellationReason}</p>
              ) : null}
            </div>
          ) : null}

          {isOrderCancellable ? (
            <p className="pt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              Pesanan dapat dibatalkan selama belum berstatus Siap Dikirim dan
              belum masuk rencana pengiriman.
            </p>
          ) : isPreparing && order.trip_recommendation_id ? (
            <p className="pt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              Pesanan sudah masuk rencana pengiriman (
              {order.trip_recommendation_id}) dan tidak dapat dibatalkan.
            </p>
          ) : null}

          {isWaitingNegotiation ? (
            <p className="pt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              Harga final ditentukan setelah negosiasi dengan pengelola.
            </p>
          ) : null}
        </section>

        {/* Kartu/Banner 3 — Info Kontekstual */}
        {isWaitingNegotiation ? (
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-2">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[var(--text-primary)] shrink-0">
                INFO
              </span>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Negosiasi oleh pengelola
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Pengelola hub akan menghubungi Anda lewat WhatsApp di nomor{' '}
              {order.recipient_phone || '-'} untuk menyepakati harga dan jadwal.
              Pastikan nomor Anda aktif.
            </p>
          </section>
        ) : null}

        {isShipping ? (
          <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5 flex items-start gap-3">
            <span className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[var(--text-primary)] shrink-0 mt-0.5">
              DIKIRIM
            </span>
            <p className="text-xs leading-relaxed text-[var(--text-primary)]">
              {isShippingArrived
                ? 'Tekan "Pesanan Selesai" sebagai konfirmasi bahwa pesanan sudah tiba dan Anda terima.'
                : 'Pesanan sedang dalam perjalanan. Tombol "Pesanan Selesai" aktif setelah pesanan tiba di lokasi Anda.'}
            </p>
          </div>
        ) : null}

        {/* Banner Simulasi Monokrom */}
        <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5 flex items-center gap-3">
          <span className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-[var(--text-primary)] shrink-0">
            PEMBAYARAN DISIMULASIKAN
          </span>
          <p className="text-xs leading-snug text-[var(--text-primary)]">
            Tanpa transaksi uang sungguhan.
          </p>
        </div>
      </div>

      {/* Sticky Bottom CTA — hanya tampil pada status beraksi */}
      {hasStickyFooter ? (
        <div className="fixed bottom-0 inset-x-0 z-50 border-t border-[var(--border-default)] bg-[var(--bg-surface)] p-4 md:hidden">
          {isOrderCancellable ? (
            <Button
              type="button"
              variant="secondary"
              fullWidth
              onClick={() => onOpenCancelSheet(order)}
              className="rounded-xl py-3 text-sm font-semibold"
            >
              Batalkan Pesanan
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              fullWidth
              disabled={!isShippingArrived}
              loading={confirmingOrderId === order.order_id}
              onClick={() => onConfirmReceipt(order.order_id)}
              className="rounded-xl py-3 text-sm font-semibold"
            >
              Pesanan Selesai
            </Button>
          )}
        </div>
      ) : null}
    </div>
  )
}
