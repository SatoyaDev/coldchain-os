import { Fragment, useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { confirmOrderReceipt, getOrders } from '../../services/api'
import { formatRupiah, formatWeight } from '../../utils/formatters'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import SimulatedPaymentBar from '../../components/buyer/SimulatedPaymentBar'
import {
  copyTextToClipboard,
  formatShortDayMonth,
  formatShortProductLabel,
} from '../../components/buyer/buyerHelpers'

const REGULER_STEPS = [
  { key: 'SEDANG_DISIAPKAN', label: 'Disiapkan' },
  { key: 'SIAP_DIKIRIM', label: 'Siap dikirim' },
  { key: 'SEDANG_DIKIRIM', label: 'Dikirim' },
  { key: 'SELESAI', label: 'Selesai' },
]

const PRE_ORDER_STEPS = [
  { key: 'MENUNGGU_NEGOSIASI', label: 'Menunggu negosiasi' },
  { key: 'SEDANG_DISIAPKAN', label: 'Disiapkan' },
  { key: 'SIAP_DIKIRIM', label: 'Siap dikirim' },
  { key: 'SEDANG_DIKIRIM', label: 'Dikirim' },
  { key: 'SELESAI', label: 'Selesai' },
]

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
  if (order.delivery_status === 'SELESAI' && order.received_at) {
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

/**
 * Halaman Pesanan Saya untuk Pembeli (rute /pembeli/pesanan).
 * Mengikuti wireframe Pembeli – Pesanan Saya.
 */
export default function BuyerOrdersPage() {
  const { refreshTrigger, refreshAllData, showToast, handleApiError } =
    useAppData()

  const [orders, setOrders] = useState([])
  const [loadingOrders, setLoadingOrders] = useState(true)
  const [confirmingOrderId, setConfirmingOrderId] = useState(null)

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
      await refreshAllData()
    } catch (error) {
      handleApiError(error, 'Gagal mengonfirmasi penerimaan pesanan.')
    } finally {
      setConfirmingOrderId(null)
    }
  }

  const handleCancelOrderClick = (orderId) => {
    showToast(
      `Pembatalan pesanan (${orderId}) tidak termasuk dalam cakupan API MVP saat ini.`,
      'info',
      5000
    )
  }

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

  return (
    <div className="space-y-6">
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
            const steps =
              order.order_type === 'PRE_ORDER' ? PRE_ORDER_STEPS : REGULER_STEPS
            const activeStepIndex = steps.findIndex(
              (s) => s.key === order.delivery_status
            )
            const shrinkageNote = getShrinkageAdjustmentNote(order)

            const isShippingArrived =
              order.delivery_status === 'SEDANG_DIKIRIM' &&
              order.arrived_at != null
            const isShippingOnWay =
              order.delivery_status === 'SEDANG_DIKIRIM' &&
              order.arrived_at == null
            const isPreparing = order.delivery_status === 'SEDANG_DISIAPKAN'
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
                    <Badge variant="neutral">{order.order_type}</Badge>
                  </div>

                  <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                    {buildOrderSubtitle(order)}
                  </p>

                  {shrinkageNote ? (
                    <p className="text-xs text-[var(--text-secondary)] bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-[var(--radius-sm)] px-2.5 py-1.5 inline-block mt-1">
                      {shrinkageNote}
                    </p>
                  ) : null}
                </div>

                {/* Progress Stepper Horizontal */}
                <div className="overflow-x-auto pb-1">
                  <ol className="flex items-center gap-2 min-w-max">
                    {steps.map((step, index) => {
                      const isDoneOrActive =
                        activeStepIndex >= 0 && index <= activeStepIndex
                      const isCurrent = index === activeStepIndex

                      return (
                        <Fragment key={step.key}>
                          <li className="flex items-center gap-2 shrink-0">
                            {isDoneOrActive ? (
                              <span
                                aria-hidden="true"
                                className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                              >
                                <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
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
                              {step.label}
                            </span>
                          </li>

                          {index < steps.length - 1 ? (
                            <span
                              aria-hidden="true"
                              className={[
                                'h-px w-8 sm:w-12 shrink-0',
                                index < activeStepIndex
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

                {isPreparing ? (
                  <div className="flex justify-end">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleCancelOrderClick(order.order_id)}
                    >
                      Batalkan Pesanan
                    </Button>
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
                ) : null}
              </article>
            )
          })}
        </section>
      )}
    </div>
  )
}
