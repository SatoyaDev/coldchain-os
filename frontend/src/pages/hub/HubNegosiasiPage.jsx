import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { useInbox } from '../../context/InboxContext'
import { useSuccessToast } from '../../context/SuccessToastContext'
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
  getItemAllocatedKg,
  roundHalfUp,
  roundWeight,
} from '../../utils/formatters'
import Button from '../../components/ui/Button'
import BerrySlateDatePicker from '../../components/ui/BerrySlateDatePicker'
import FadeUp from '../../components/ui/FadeUp'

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
 * Ruang kerja negosiasi untuk satu pesanan PRE_ORDER aktif (Berry Slate).
 * Dipisahkan dengan `key` berbasis order_id agar state form terinisialisasi bersih saat pesanan berganti.
 */
function NegotiationOrderWorkspace({
  order,
  batches,
  minDeliveryDate,
  hasOtherPendingOrders,
  onConfirmed,
  showToast,
  showSuccessToast,
  pushActivity,
  handleApiError,
}) {
  const [itemInputs, setItemInputs] = useState(() =>
    (order.items || []).map((item) => ({
      product_id: item.product_id,
      title: item.title,
      requested_qty_kg: item.qty_kg,
      catalog_price_per_kg: item.price_per_kg,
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

  const [negotiationNotes, setNegotiationNotes] = useState('Sepakat via WA.')
  const [submitting, setSubmitting] = useState(false)

  // Hitung total tagihan real-time (ROUND_HALF_UP per item)
  const totalBillRupiah = useMemo(() => {
    return itemInputs.reduce((sum, row) => {
      const qty = Number(String(row.agreed_qty_kg).replace(',', '.'))
      const price = parseRupiahDigits(row.agreed_price_per_kg)
      if (!Number.isFinite(qty) || qty <= 0 || price === null || price <= 0) {
        return sum
      }
      return sum + roundHalfUp(roundWeight(qty) * price)
    }, 0)
  }, [itemInputs])

  // Pratinjau informasi alokasi parsial (non-blocking, sesuai BR-16 S6-S7)
  const partialPreviewNotes = useMemo(() => {
    const notes = []
    itemInputs.forEach((row) => {
      const meta = PRODUCT_CATEGORY_META[row.product_id]
      if (!meta) {
        return
      }
      const agreedQty = Number(String(row.agreed_qty_kg).replace(',', '.'))
      if (!Number.isFinite(agreedQty) || agreedQty <= 0) {
        return
      }
      const availableForGrade = roundWeight(
        (batches || [])
          .filter(
            (b) =>
              b.status === 'TERSEDIA_DI_KATALOG' &&
              b.is_sellable !== false &&
              b.grade === meta.grade &&
              b.category === meta.tier &&
              Number(b.available_kg || 0) > 0
          )
          .reduce((sum, b) => sum + Number(b.available_kg || 0), 0)
      )
      if (agreedQty > availableForGrade + 0.001) {
        notes.push(
          `${meta.shortLabel}: stok bebas saat ini ${formatWeight(availableForGrade)} dari ${formatWeight(roundWeight(agreedQty))} — sisa ${formatWeight(roundWeight(agreedQty - availableForGrade))} akan menunggu backfill setoran baru.`
        )
      }
    })
    return notes
  }, [itemInputs, batches])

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

  const handleConfirmSubmit = async (event) => {
    event.preventDefault()

    const parsedItems = []
    for (const row of itemInputs) {
      const rawQty = Number(String(row.agreed_qty_kg).replace(',', '.'))
      const qtyNum = Number.isFinite(rawQty) ? roundWeight(rawQty) : NaN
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
        agreed_qty_kg: roundWeight(qtyNum),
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
        negotiation_notes: String(negotiationNotes || '').trim() || null,
      })

      const totalAgreedKg = (updatedOrder?.items || []).reduce(
        (sum, it) => sum + Number(it.qty_kg || 0),
        0
      )
      const totalAllocatedKg = roundWeight(
        (updatedOrder?.items || []).reduce(
          (sum, it) => sum + getItemAllocatedKg(it),
          0
        )
      )

      const isPartial = totalAllocatedKg + 0.001 < totalAgreedKg
      await onConfirmed(hasOtherPendingOrders)
      showSuccessToast({
        title: 'Kesepakatan Pre-Order Disimpan',
        description: isPartial
          ? 'Kesepakatan telah dicatat. Sisa kekurangan stok akan terisi otomatis saat setoran baru tersedia.'
          : 'Kesepakatan telah dikonfirmasi dan seluruh stok pesanan berhasil dialokasikan.',
        details: [
          { label: 'Kode pesanan', value: updatedOrder.order_id, mono: true },
          {
            label: 'Alokasi stok',
            value: isPartial
              ? `${formatWeight(totalAllocatedKg)} dari ${formatWeight(totalAgreedKg)} (parsial)`
              : `${formatWeight(totalAllocatedKg)} (penuh)`,
            mono: true,
            divider: true,
          },
          {
            label: 'Tanggal kirim',
            value: formatWitaDate(agreedDeliveryDate),
          },
        ],
      })
      pushActivity({
        role: 'hub',
        type: 'success',
        categoryLabel: 'Negosiasi Sepakat',
        title: `Kesepakatan pre-order ${updatedOrder.order_id} dicatat`,
        message: `${order.buyer_name} · ${formatWeight(totalAgreedKg)} (kirim ${formatWitaDate(agreedDeliveryDate)}).`,
        route: '/hub/operasional',
      })
    } catch (error) {
      handleApiError(error)
    } finally {
      setSubmitting(false)
    }
  }

  const singleItem = itemInputs.length === 1 ? itemInputs[0] : null
  const summarySubtitle = singleItem
    ? `${PRODUCT_CATEGORY_META[singleItem.product_id]?.shortLabel || singleItem.title} · diminta ${formatWeight(singleItem.requested_qty_kg)} · harga katalog ${formatRupiah(singleItem.catalog_price_per_kg)}/kg`
    : itemInputs
        .map(
          (row) =>
            `${PRODUCT_CATEGORY_META[row.product_id]?.shortLabel || row.title} (${formatWeight(row.requested_qty_kg)}, katalog ${formatRupiah(row.catalog_price_per_kg)}/kg)`
        )
        .join(' · ')

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 md:gap-6 items-start">
      {/* Kartu Kiri (50% di Tablet, 5 kolom di Desktop): 1. Hubungi pembeli */}
      <section
        aria-label="Hubungi pembeli"
        className="md:col-span-1 lg:col-span-5 rounded-xl border border-[#D8DCE2] bg-white p-4 md:p-6 space-y-4"
      >
        <div>
          <h2 className="text-[16px] font-semibold text-[#141A21]">
            1. Hubungi pembeli
          </h2>
          <p className="mt-1.5 text-[12.5px] text-[#44474B] break-words">
            {order.buyer_name} ·{' '}
            <span className="font-mono break-all">{order.order_id}</span> ·
            Menunggu Negosiasi
          </p>
        </div>

        {/* Kotak Draf pesan otomatis */}
        <div className="rounded-lg bg-[#EFF1F4] p-3.5 md:p-4 space-y-1.5">
          <p className="text-[12px] font-medium text-[#44474B]">
            Draf pesan otomatis
          </p>
          <p className="text-[13px] md:text-[13.5px] leading-relaxed text-[#141A21] whitespace-pre-wrap">
            {order.whatsapp_draft_message ||
              'Draf pesan WhatsApp belum tersedia untuk pengajuan ini.'}
          </p>
        </div>

        {/* Tombol kanan bawah: 2 kolom sejajar di mobile, rata kanan di >= md */}
        <div className="grid grid-cols-2 gap-2.5 w-full md:flex md:w-auto md:flex-wrap md:items-center md:justify-end pt-1">
          <Button
            variant="secondary"
            type="button"
            disabled={!order.whatsapp_draft_message}
            onClick={handleCopyMessage}
            className="w-full md:w-auto rounded-lg px-4 md:px-3.5 lg:px-4 py-2.5 text-[13px] font-medium whitespace-nowrap"
          >
            Salin Pesan
          </Button>
          <Button
            variant="primary"
            href={order.whatsapp_url || undefined}
            target="_blank"
            disabled={!order.whatsapp_url}
            className="w-full md:w-auto rounded-lg px-5 md:px-3.5 lg:px-5 py-2.5 text-[13px] font-medium whitespace-nowrap"
          >
            Buka WhatsApp
          </Button>
        </div>
      </section>

      {/* Kartu Kanan (50% di Tablet, 7 kolom di Desktop): 2. Catat hasil kesepakatan */}
      <form
        onSubmit={handleConfirmSubmit}
        className="md:col-span-1 lg:col-span-7 rounded-xl border border-[#D8DCE2] bg-white p-4 md:p-6 space-y-4"
      >
        <div>
          <h2 className="text-[16px] font-semibold text-[#141A21]">
            2. Catat hasil kesepakatan
          </h2>
          <p className="mt-1.5 text-[12.5px] text-[#44474B] leading-relaxed">
            {summarySubtitle}
          </p>
        </div>

        {/* Form input per item: 2x2 rapi bila 1 item, multi-row bersih bila >1 item */}
        {singleItem ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 md:gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor={`qty-${singleItem.product_id}`}
                className="block text-[12px] font-medium text-[#44474B]"
              >
                Jumlah disepakati (kg)
              </label>
              <input
                id={`qty-${singleItem.product_id}`}
                type="number"
                min="0.01"
                step="0.01"
                value={singleItem.agreed_qty_kg}
                disabled={submitting}
                onChange={(event) =>
                  handleQtyChange(singleItem.product_id, event.target.value)
                }
                className="w-full h-[42px] rounded-lg border border-[#D8DCE2] bg-[#EFF1F4] md:bg-white px-3.5 text-[13.5px] font-mono text-[#141A21] focus:outline-none focus:border-[#004E5E] disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={`price-${singleItem.product_id}`}
                className="block text-[12px] font-medium text-[#44474B]"
              >
                Harga disepakati / kg
              </label>
              <div className="flex items-center h-[42px] rounded-lg border border-[#D8DCE2] bg-[#EFF1F4] md:bg-white px-3.5 focus-within:border-[#004E5E]">
                <span className="font-mono text-[13.5px] font-medium text-[#141A21] select-none">
                  Rp
                </span>
                <input
                  id={`price-${singleItem.product_id}`}
                  type="text"
                  inputMode="numeric"
                  value={formatInputRupiahDigits(
                    singleItem.agreed_price_per_kg
                  )}
                  disabled={submitting}
                  onChange={(event) =>
                    handlePriceChange(singleItem.product_id, event.target.value)
                  }
                  className="w-full bg-transparent font-mono text-[13.5px] text-[#141A21] focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>

            <div className="space-y-1.5 md:col-span-2 lg:col-span-1">
              <label
                htmlFor="agreed-delivery-date"
                className="block text-[12px] font-medium text-[#44474B]"
              >
                Tanggal kirim disepakati
              </label>
              <BerrySlateDatePicker
                id="agreed-delivery-date"
                value={agreedDeliveryDate}
                minDate={minDeliveryDate || undefined}
                footerHint="Tidak boleh sebelum hari ini"
                disabled={submitting}
                popoverPosition="top-mobile"
                triggerClassName="h-[42px] rounded-lg bg-[#EFF1F4] md:bg-white"
                onChange={(nextDate) => setAgreedDeliveryDate(nextDate)}
              />
            </div>

            <div className="space-y-1.5 md:col-span-2 lg:col-span-1">
              <label
                htmlFor="agreed-total-bill"
                className="block text-[12px] font-medium text-[#44474B]"
              >
                Total tagihan
              </label>
              <input
                id="agreed-total-bill"
                type="text"
                readOnly
                value={formatRupiah(totalBillRupiah)}
                className="w-full h-[42px] rounded-lg border border-[#D8DCE2] bg-[#EFF1F4] md:bg-white px-3.5 text-[13.5px] font-mono font-semibold text-[#141A21] focus:outline-none"
              />
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-3">
              {itemInputs.map((row) => (
                <div
                  key={row.product_id}
                  className="rounded-xl border border-[#D8DCE2] bg-[#EFF1F4]/50 p-4 space-y-3"
                >
                  <p className="text-[13.5px] font-semibold text-[#141A21]">
                    {row.title}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor={`qty-${row.product_id}`}
                        className="block text-[12px] font-medium text-[#44474B]"
                      >
                        Jumlah disepakati (kg)
                      </label>
                      <input
                        id={`qty-${row.product_id}`}
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={row.agreed_qty_kg}
                        disabled={submitting}
                        onChange={(event) =>
                          handleQtyChange(row.product_id, event.target.value)
                        }
                        className="w-full h-[42px] rounded-lg border border-[#D8DCE2] bg-white px-3.5 text-[13.5px] font-mono text-[#141A21] focus:outline-none focus:border-[#004E5E] disabled:opacity-60"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor={`price-${row.product_id}`}
                        className="block text-[12px] font-medium text-[#44474B]"
                      >
                        Harga disepakati / kg
                      </label>
                      <div className="flex items-center h-[42px] rounded-lg border border-[#D8DCE2] bg-white px-3.5 focus-within:border-[#004E5E]">
                        <span className="font-mono text-[13.5px] font-medium text-[#141A21] select-none">
                          Rp
                        </span>
                        <input
                          id={`price-${row.product_id}`}
                          type="text"
                          inputMode="numeric"
                          value={formatInputRupiahDigits(
                            row.agreed_price_per_kg
                          )}
                          disabled={submitting}
                          onChange={(event) =>
                            handlePriceChange(
                              row.product_id,
                              event.target.value
                            )
                          }
                          className="w-full bg-transparent font-mono text-[13.5px] text-[#141A21] focus:outline-none disabled:opacity-60"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 md:gap-4">
              <div className="space-y-1.5 md:col-span-2 lg:col-span-1">
                <label
                  htmlFor="agreed-delivery-date"
                  className="block text-[12px] font-medium text-[#44474B]"
                >
                  Tanggal kirim disepakati
                </label>
                <BerrySlateDatePicker
                  id="agreed-delivery-date"
                  value={agreedDeliveryDate}
                  minDate={minDeliveryDate || undefined}
                  footerHint="Tidak boleh sebelum hari ini"
                  disabled={submitting}
                  popoverPosition="top-mobile"
                  triggerClassName="h-[42px] rounded-lg bg-[#EFF1F4] md:bg-white"
                  onChange={(nextDate) => setAgreedDeliveryDate(nextDate)}
                />
              </div>

              <div className="space-y-1.5 md:col-span-2 lg:col-span-1">
                <label
                  htmlFor="agreed-total-bill"
                  className="block text-[12px] font-medium text-[#44474B]"
                >
                  Total tagihan
                </label>
                <input
                  id="agreed-total-bill"
                  type="text"
                  readOnly
                  value={formatRupiah(totalBillRupiah)}
                  className="w-full h-[42px] rounded-lg border border-[#D8DCE2] bg-[#EFF1F4] md:bg-white px-3.5 text-[13.5px] font-mono font-semibold text-[#141A21] focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}

        {/* Input lebar penuh: Catatan negosiasi (opsional) */}
        <div className="space-y-1.5">
          <label
            htmlFor="negotiation-notes"
            className="block text-[12px] font-medium text-[#44474B]"
          >
            Catatan negosiasi (opsional)
          </label>
          <input
            id="negotiation-notes"
            type="text"
            value={negotiationNotes}
            placeholder="Sepakat via WA."
            disabled={submitting}
            onChange={(event) => setNegotiationNotes(event.target.value)}
            className="w-full h-[42px] rounded-lg border border-[#D8DCE2] bg-white px-3.5 text-[13.5px] text-[#141A21] placeholder:text-[#44474B]/60 focus:outline-none focus:border-[#004E5E] disabled:opacity-60"
          />
        </div>

        {/* Info pratinjau alokasi parsial S6–S7 (informational, tidak memblokir konfirmasi) */}
        {partialPreviewNotes.length > 0 ? (
          <div className="rounded-lg bg-[#DBF5FF] px-4 py-3 text-[12px] leading-relaxed text-[#004E5E] space-y-1">
            <p className="font-semibold">Info alokasi parsial (backfill):</p>
            {partialPreviewNotes.map((note, idx) => (
              <p key={idx}>{note}</p>
            ))}
          </div>
        ) : null}

        {/* Kotak peringatan amber */}
        <div
          role="note"
          className="rounded-lg border border-[#E0C68C] bg-[#FEF3C7] px-4 py-3 flex items-start md:items-center gap-2.5 text-[12.5px] font-medium text-[#78350F]"
        >
          <AlertTriangle
            aria-hidden="true"
            className="w-4 h-4 shrink-0 mt-0.5 md:mt-0 text-[#B45309]"
          />
          <p className="leading-snug">
            Harga tidak boleh di bawah harga dasar petani. Pembayaran
            disimulasikan.
          </p>
        </div>

        {/* Tombol kanan bawah: 2 kolom sejajar di mobile, rata kanan di >= md */}
        <div className="grid grid-cols-2 gap-2.5 w-full md:flex md:w-auto md:flex-wrap md:items-center md:justify-end pt-1">
          <Button
            variant="secondary"
            to="/hub"
            disabled={submitting}
            className="w-full md:w-auto rounded-lg px-5 md:px-3.5 lg:px-5 py-2.5 text-[13px] font-medium whitespace-nowrap"
          >
            Kembali
          </Button>
          <Button
            variant="primary"
            type="submit"
            loading={submitting}
            loadingText="Menyimpan..."
            className="w-full md:w-auto rounded-lg px-4 md:px-3.5 lg:px-5 py-2.5 text-[13px] font-medium whitespace-nowrap"
          >
            Simpan Kesepakatan
          </Button>
        </div>
      </form>
    </div>
  )
}

/**
 * Halaman Pengelola Hub – Catat Kesepakatan Pre-Order (`/hub/negosiasi`).
 * Menampilkan draf WhatsApp dan form konfirmasi kesepakatan multi-item (BR-16).
 */
export default function HubNegosiasiPage() {
  const { refreshTrigger, triggerRefresh, showToast, handleApiError } =
    useAppData()
  const { showSuccessToast } = useSuccessToast()
  const { pushActivity } = useInbox()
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
    await triggerRefresh()
    if (hasOtherPendingOrders) {
      setSearchParams({})
    } else {
      navigate('/hub/operasional')
    }
  }

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Header Seragam Mobile, Tablet & Desktop (Figma 2154:346 & 2197:486) */}
      <FadeUp>
      <header className="flex flex-col md:flex-row md:flex-wrap md:items-center justify-between gap-3 md:gap-4">
        <h1 className="font-display font-semibold text-[26px] md:text-[30px] lg:text-[34px] leading-[1.15] md:leading-[1.1] tracking-[-0.01em] text-[#141A21]">
          Negosiasi Pre-Order
        </h1>

        {!pageLoading && pendingOrders.length > 1 ? (
          <div
            aria-label="Pilih pesanan pre-order"
            className="flex flex-nowrap overflow-x-auto no-scrollbar md:flex-wrap items-center gap-2 pb-0.5 md:pb-0"
          >
            <span className="hidden md:inline text-xs font-medium text-[#44474B] mr-1">
              Pengajuan ({pendingOrders.length}):
            </span>
            {pendingOrders.map((order) => {
              const isSelected = activeOrder?.order_id === order.order_id
              return (
                <button
                  key={order.order_id}
                  type="button"
                  onClick={() => handleSelectOrder(order.order_id)}
                  className={[
                    'shrink-0 rounded-lg border px-3 py-1.5 text-xs font-mono font-medium transition-colors whitespace-nowrap',
                    isSelected
                      ? 'bg-[#004E5E] text-white border-[#004E5E]'
                      : 'bg-white text-[#44474B] border-[#D8DCE2] hover:bg-[#EFF1F4]',
                  ].join(' ')}
                >
                  {order.order_id}
                </button>
              )
            })}
          </div>
        ) : null}
      </header>
      </FadeUp>

      {/* Loading / Empty State */}
      <FadeUp delay={60}>
      {pageLoading ? (
        <div className="rounded-xl border border-[#D8DCE2] bg-white p-6 text-sm text-[#44474B]">
          Memuat data pre-order menunggu negosiasi...
        </div>
      ) : !activeOrder ? (
        <section className="rounded-xl border border-[#D8DCE2] bg-white p-6 space-y-3">
          <h2 className="text-base font-semibold text-[#141A21]">
            Tidak ada pre-order yang menunggu negosiasi
          </h2>
          <p className="text-sm text-[#44474B] leading-relaxed max-w-xl">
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
          showSuccessToast={showSuccessToast}
          pushActivity={pushActivity}
          handleApiError={handleApiError}
        />
      )}
      </FadeUp>
    </div>
  )
}
