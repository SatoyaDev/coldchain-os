import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAppData } from '../../context/AppDataContext'
import {
  confirmNegotiation,
  getBatches,
  getEnvironment,
  getOrders,
} from '../../services/api'
import {
  addDaysWita,
  formatRupiah,
  formatWeight,
  formatWitaDate,
} from '../../utils/formatters'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'

const PRODUCT_CATEGORY_META = {
  'CAT-PREM-A': {
    tier: 'PREMIUM',
    grade: 'A',
    shortLabel: 'Premium Grade A',
  },
  'CAT-PREM-B': {
    tier: 'PREMIUM',
    grade: 'B',
    shortLabel: 'Premium Grade B',
  },
  'CAT-FLASH-A': {
    tier: 'FLASH_SALE',
    grade: 'A',
    shortLabel: 'Flash Sale Grade A',
  },
  'CAT-FLASH-B': {
    tier: 'FLASH_SALE',
    grade: 'B',
    shortLabel: 'Flash Sale Grade B',
  },
}

function parseRupiahDigits(rawValue) {
  const digits = String(rawValue ?? '').replace(/\D/g, '')
  if (!digits) {
    return null
  }
  const num = Number(digits)
  return Number.isSafeInteger(num) ? num : null
}

function formatInputRupiahDigits(rawValue) {
  const num = parseRupiahDigits(rawValue)
  if (num === null) {
    return ''
  }
  return num.toLocaleString('id-ID')
}

function getFloorWarningText(order, batches) {
  const items = Array.isArray(order?.items) ? order.items : []
  const seen = new Set()
  const floorEntries = []

  items.forEach((item) => {
    if (!item?.product_id || seen.has(item.product_id)) {
      return
    }
    seen.add(item.product_id)

    const meta = PRODUCT_CATEGORY_META[item.product_id]
    if (!meta) {
      return
    }

    const activeBatchesInCategory = (batches || []).filter(
      (b) =>
        b.storage_route !== 'EKSPOR' &&
        b.status !== 'HABIS_TERJUAL' &&
        b.grade === meta.grade &&
        (b.category === meta.tier || b.status === 'TERSEDIA_DI_KATALOG')
    )

    const highestFloor = activeBatchesInCategory.reduce(
      (max, b) => Math.max(max, Number(b.floor_price_per_kg || 0)),
      0
    )

    if (highestFloor > 0) {
      floorEntries.push({
        label: meta.shortLabel,
        floor: highestFloor,
      })
    }
  })

  if (floorEntries.length === 0) {
    return 'Harga sepakat tidak boleh di bawah harga dasar petani untuk kategori produk terkait.'
  }

  const summary = floorEntries
    .map((entry) => `${entry.label} ${formatRupiah(entry.floor)}/kg`)
    .join(', ')

  return `Harga sepakat tidak boleh di bawah harga dasar petani (${summary}).`
}

async function copyTextToClipboard(text) {
  if (!text) {
    return false
  }
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return true
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  const copied = document.execCommand('copy')
  document.body.removeChild(textarea)
  return copied
}

/**
 * Ruang kerja negosiasi untuk satu pesanan PRE_ORDER aktif.
 * Dipisahkan dengan `key` berbasis order_id agar state form terinisialisasi bersih saat pesanan berganti.
 */
function NegotiationOrderWorkspace({
  order,
  batches,
  minDeliveryDate,
  hasOtherPendingOrders,
  onConfirmed,
  showToast,
  handleApiError,
}) {
  const [itemInputs, setItemInputs] = useState(() =>
    (order.items || []).map((item) => ({
      product_id: item.product_id,
      title: item.title,
      agreed_qty_kg: String(item.qty_kg ?? ''),
      agreed_price_per_kg: String(item.price_per_kg ?? ''),
    }))
  )

  const [agreedDeliveryDate, setAgreedDeliveryDate] = useState(() => {
    const requested = order.requested_delivery_date || ''
    if (requested && (!minDeliveryDate || requested >= minDeliveryDate)) {
      return requested
    }
    return minDeliveryDate || requested || ''
  })

  const [negotiationNotes, setNegotiationNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const floorWarningText = useMemo(
    () => getFloorWarningText(order, batches),
    [order, batches]
  )

  const handleQtyChange = (productId, nextValue) => {
    setItemInputs((prev) =>
      prev.map((row) =>
        row.product_id === productId
          ? { ...row, agreed_qty_kg: nextValue }
          : row
      )
    )
  }

  const handlePriceChange = (productId, rawInput) => {
    const digits = rawInput.replace(/\D/g, '')
    setItemInputs((prev) =>
      prev.map((row) =>
        row.product_id === productId
          ? { ...row, agreed_price_per_kg: digits }
          : row
      )
    )
  }

  const handleCopyMessage = async () => {
    if (!order.whatsapp_draft_message) {
      return
    }
    try {
      const ok = await copyTextToClipboard(order.whatsapp_draft_message)
      if (ok) {
        showToast('Pesan pengajuan WhatsApp berhasil disalin.', 'success')
      } else {
        showToast('Gagal menyalin pesan ke papan klip.', 'error')
      }
    } catch {
      showToast('Gagal menyalin pesan ke papan klip.', 'error')
    }
  }

  const handleRejectClick = () => {
    showToast(
      'Pembatalan atau penolakan pre-order tidak termasuk cakupan API MVP. Pengajuan tetap berstatus Menunggu Negosiasi dan tidak memblokir rencana pengiriman.',
      'info',
      6500
    )
  }

  const handleConfirmSubmit = async (event) => {
    event.preventDefault()

    const parsedItems = []
    for (const row of itemInputs) {
      const qtyNum = Number(String(row.agreed_qty_kg).replace(',', '.'))
      const priceInt = parseRupiahDigits(row.agreed_price_per_kg)

      if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
        showToast(
          `Jumlah disepakati untuk ${row.title} harus berupa angka lebih dari 0 kg.`,
          'error'
        )
        return
      }
      if (priceInt === null || priceInt <= 0) {
        showToast(
          `Harga disepakati untuk ${row.title} harus berupa angka bulat rupiah lebih dari 0.`,
          'error'
        )
        return
      }

      parsedItems.push({
        product_id: row.product_id,
        agreed_qty_kg: qtyNum,
        agreed_price_per_kg: priceInt,
      })
    }

    if (!agreedDeliveryDate) {
      showToast('Tanggal kirim disepakati wajib diisi.', 'error')
      return
    }

    if (minDeliveryDate && agreedDeliveryDate < minDeliveryDate) {
      showToast(
        `Tanggal kirim disepakati tidak boleh lebih awal dari ${formatWitaDate(minDeliveryDate)}.`,
        'error'
      )
      return
    }

    setSubmitting(true)
    try {
      const updatedOrder = await confirmNegotiation(order.order_id, {
        items: parsedItems,
        agreed_delivery_date: agreedDeliveryDate,
        negotiation_notes: negotiationNotes.trim() || null,
      })

      const totalAgreedKg = (updatedOrder?.items || []).reduce(
        (sum, it) => sum + Number(it.qty_kg || 0),
        0
      )
      const totalAllocatedKg = (updatedOrder?.items || []).reduce(
        (sum, it) =>
          sum +
          (it.allocations || []).reduce(
            (sub, al) => sub + Number(al.qty_kg || 0),
            0
          ),
        0
      )

      const isPartial = totalAllocatedKg + 0.001 < totalAgreedKg
      if (isPartial) {
        showToast(
          `Kesepakatan ${updatedOrder.order_id} dikonfirmasi. Alokasi stok saat ini ${formatWeight(totalAllocatedKg)} dari ${formatWeight(totalAgreedKg)} (parsial — sisa menunggu backfill stok baru).`,
          'success',
          6500
        )
      } else {
        showToast(
          `Kesepakatan ${updatedOrder.order_id} dikonfirmasi dan seluruh stok (${formatWeight(totalAllocatedKg)}) telah dialokasikan.`,
          'success',
          5500
        )
      }

      await onConfirmed(hasOtherPendingOrders)
    } catch (error) {
      handleApiError(error)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
      {/* Kolom Kiri: 2 kartu bertumpuk */}
      <div className="space-y-5">
        {/* Kartu 1: Pengajuan pembeli */}
        <section
          aria-label="Pengajuan pembeli"
          className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4"
        >
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Pengajuan pembeli
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {order.buyer_name} · {order.recipient_name} ·{' '}
              {order.recipient_phone} · diajukan{' '}
              {formatWitaDate(order.created_at)}
            </p>
          </div>

          <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-default)]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[var(--bg-subtle)] border-b border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)]">
                  <th className="px-4 py-2.5">Produk</th>
                  <th className="px-4 py-2.5">Diminta</th>
                  <th className="px-4 py-2.5">Harga katalog (acuan)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)]">
                {(order.items || []).map((item) => (
                  <tr key={item.product_id}>
                    <td className="px-4 py-3 font-medium">{item.title}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {formatWeight(item.qty_kg)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {formatRupiah(item.price_per_kg)} / kg
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Tanggal kirim diminta
            </p>
            <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-sm font-medium text-[var(--text-primary)]">
              {formatWitaDate(order.requested_delivery_date)}
            </div>
          </div>
        </section>

        {/* Kartu 2: Pesan pengajuan (WhatsApp) */}
        <section
          aria-label="Pesan pengajuan WhatsApp"
          className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4"
        >
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Pesan pengajuan (WhatsApp)
          </h2>

          <p className="text-sm leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap">
            {order.whatsapp_draft_message ||
              'Draf pesan WhatsApp belum tersedia untuk pengajuan ini.'}
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <Button
              variant="secondary"
              href={order.whatsapp_url || undefined}
              target="_blank"
              disabled={!order.whatsapp_url}
              className="flex-1"
            >
              Buka WhatsApp
            </Button>
            <Button
              variant="outline"
              onClick={handleCopyMessage}
              disabled={!order.whatsapp_draft_message}
              className="shrink-0"
            >
              Salin Pesan
            </Button>
          </div>
        </section>
      </div>

      {/* Kolom Kanan: 1 kartu Catat kesepakatan */}
      <form
        onSubmit={handleConfirmSubmit}
        className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4"
      >
        <div>
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Catat kesepakatan
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            Setelah bernegosiasi lewat WhatsApp, isi hasilnya. Stok dialokasikan
            otomatis dari batch yang layak jual saat tanggal kirim.
          </p>
        </div>

        {/* Daftar sub-kartu per item pesanan (multi-item BR-16) */}
        <div className="space-y-3">
          {itemInputs.map((row) => (
            <div
              key={row.product_id}
              className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] p-4 space-y-3"
            >
              <p className="text-sm font-bold text-[var(--text-primary)]">
                {row.title}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor={`qty-${row.product_id}`}
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Jumlah disepakati (kg)
                  </label>
                  <input
                    id={`qty-${row.product_id}`}
                    type="number"
                    min="0.01"
                    step="any"
                    value={row.agreed_qty_kg}
                    disabled={submitting}
                    onChange={(event) =>
                      handleQtyChange(row.product_id, event.target.value)
                    }
                    className="w-full h-[42px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)] disabled:opacity-60"
                  />
                </div>

                <div>
                  <label
                    htmlFor={`price-${row.product_id}`}
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Harga disepakati / kg
                  </label>
                  <div className="flex items-center h-[42px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 focus-within:border-[var(--text-primary)]">
                    <span className="text-sm font-medium text-[var(--text-secondary)] mr-1 select-none">
                      Rp
                    </span>
                    <input
                      id={`price-${row.product_id}`}
                      type="text"
                      inputMode="numeric"
                      value={formatInputRupiahDigits(row.agreed_price_per_kg)}
                      disabled={submitting}
                      onChange={(event) =>
                        handlePriceChange(row.product_id, event.target.value)
                      }
                      className="w-full bg-transparent text-sm text-[var(--text-primary)] focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Input Tanggal kirim disepakati */}
        <div>
          <label
            htmlFor="agreed-delivery-date"
            className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
          >
            Tanggal kirim disepakati
          </label>
          <input
            id="agreed-delivery-date"
            type="date"
            min={minDeliveryDate || undefined}
            value={agreedDeliveryDate}
            disabled={submitting}
            onChange={(event) => setAgreedDeliveryDate(event.target.value)}
            className="w-full h-[42px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)] disabled:opacity-60"
          />
        </div>

        {/* Input Catatan negosiasi (opsional) */}
        <div>
          <label
            htmlFor="negotiation-notes"
            className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
          >
            Catatan negosiasi (opsional)
          </label>
          <input
            id="negotiation-notes"
            type="text"
            maxLength={300}
            value={negotiationNotes}
            disabled={submitting}
            placeholder="Mis. Sepakat via WA."
            onChange={(event) => setNegotiationNotes(event.target.value)}
            className="w-full h-[42px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:border-[var(--text-primary)] disabled:opacity-60"
          />
        </div>

        {/* Kotak PERINGATAN monokrom (BR-01 & BR-16) */}
        <div
          role="note"
          className="rounded-[var(--radius-md)] border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-3.5 py-3 flex items-start gap-2.5"
        >
          <Badge variant="outline" uppercase className="shrink-0 mt-0.5">
            PERINGATAN
          </Badge>
          <p className="text-xs leading-relaxed text-[var(--text-primary)]">
            {floorWarningText}
          </p>
        </div>

        {/* Baris tombol kanan bawah */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
          <Button
            variant="secondary"
            type="button"
            disabled={submitting}
            onClick={handleRejectClick}
          >
            Tolak Pengajuan
          </Button>
          <Button variant="primary" type="submit" loading={submitting}>
            Konfirmasi Kesepakatan
          </Button>
        </div>
      </form>
    </div>
  )
}

/**
 * Halaman Pengelola Hub – Negosiasi Pre-Order (`/hub/negosiasi`).
 * Menampilkan detail pengajuan pre-order, draf WhatsApp, dan form konfirmasi kesepakatan multi-item (BR-16).
 */
export default function HubNegosiasiPage() {
  const { refreshTrigger, refreshAllData, showToast, handleApiError } =
    useAppData()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const [pendingOrders, setPendingOrders] = useState([])
  const [batches, setBatches] = useState([])
  const [environment, setEnvironment] = useState(null)
  const [pageLoading, setPageLoading] = useState(true)

  useEffect(() => {
    let cancelled = false

    async function loadNegotiationData() {
      try {
        const [ordersData, batchesData, envData] = await Promise.all([
          getOrders({ delivery_status: 'MENUNGGU_NEGOSIASI' }),
          getBatches(),
          getEnvironment(),
        ])

        if (cancelled) {
          return
        }

        const filtered = (Array.isArray(ordersData) ? ordersData : []).filter(
          (order) =>
            order.order_type === 'PRE_ORDER' &&
            order.delivery_status === 'MENUNGGU_NEGOSIASI'
        )
        setPendingOrders(filtered)
        setBatches(Array.isArray(batchesData) ? batchesData : [])
        setEnvironment(envData || null)
      } catch (error) {
        if (!cancelled) {
          handleApiError(error, 'Gagal memuat data negosiasi pre-order.')
        }
      } finally {
        if (!cancelled) {
          setPageLoading(false)
        }
      }
    }

    loadNegotiationData()
    return () => {
      cancelled = true
    }
  }, [handleApiError, refreshTrigger])

  const requestedOrderId = searchParams.get('order_id')

  const activeOrder = useMemo(() => {
    if (pendingOrders.length === 0) {
      return null
    }
    if (requestedOrderId) {
      const matched = pendingOrders.find(
        (order) => order.order_id === requestedOrderId
      )
      if (matched) {
        return matched
      }
    }
    return pendingOrders[0]
  }, [pendingOrders, requestedOrderId])

  const minDeliveryDate = useMemo(() => {
    if (!environment?.simulated_now) {
      return ''
    }
    return addDaysWita(environment.simulated_now, 0)
  }, [environment])

  const handleSelectOrder = (orderId) => {
    setSearchParams({ order_id: orderId })
  }

  const handleConfirmed = async (hasOtherPendingOrders) => {
    await refreshAllData()
    if (hasOtherPendingOrders) {
      setSearchParams({})
    } else {
      navigate('/hub/operasional')
    }
  }

  return (
    <div className="space-y-6">
      {/* Header Halaman */}
      <header className="space-y-1.5">
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"
        >
          <Link
            to="/hub"
            className="hover:text-[var(--text-primary)] hover:underline"
          >
            Beranda
          </Link>
          <span aria-hidden="true">›</span>
          <span>Pre-order menunggu negosiasi</span>
        </nav>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            {activeOrder
              ? `Negosiasi Pre-Order ${activeOrder.order_id}`
              : 'Negosiasi Pre-Order'}
          </h1>
          {activeOrder ? (
            <Badge uppercase>MENUNGGU NEGOSIASI</Badge>
          ) : null}
        </div>
      </header>

      {/* Pemilih ringkas bila ada lebih dari 1 pre-order menunggu negosiasi */}
      {!pageLoading && pendingOrders.length > 1 ? (
        <div
          aria-label="Pilih pesanan pre-order"
          className="flex flex-wrap items-center gap-2"
        >
          <span className="text-xs font-medium text-[var(--text-secondary)] mr-1">
            Pengajuan menunggu ({pendingOrders.length}):
          </span>
          {pendingOrders.map((order) => {
            const isSelected = activeOrder?.order_id === order.order_id
            return (
              <button
                key={order.order_id}
                type="button"
                onClick={() => handleSelectOrder(order.order_id)}
                className={[
                  'rounded-[var(--radius-pill)] border px-3 py-1.5 text-xs font-semibold transition-colors',
                  isSelected
                    ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border-[var(--btn-primary-bg)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-default)] hover:bg-[var(--bg-subtle)]',
                ].join(' ')}
              >
                {order.order_id}
              </button>
            )
          })}
        </div>
      ) : null}

      {/* Konten Utama */}
      {pageLoading ? (
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
          Memuat data pre-order menunggu negosiasi...
        </div>
      ) : !activeOrder ? (
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 space-y-3">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Tidak ada pre-order yang menunggu negosiasi
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed max-w-xl">
            Seluruh pengajuan pre-order telah dikonfirmasi atau belum ada
            pengajuan baru dari pembeli saat ini.
          </p>
          <div className="pt-1">
            <Button variant="primary" size="sm" to="/hub">
              Kembali ke Beranda
            </Button>
          </div>
        </section>
      ) : (
        <NegotiationOrderWorkspace
          key={`${activeOrder.order_id}-${refreshTrigger}`}
          order={activeOrder}
          batches={batches}
          minDeliveryDate={minDeliveryDate}
          hasOtherPendingOrders={pendingOrders.length > 1}
          onConfirmed={handleConfirmed}
          showToast={showToast}
          handleApiError={handleApiError}
        />
      )}
    </div>
  )
}
