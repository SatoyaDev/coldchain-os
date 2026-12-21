import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Minus, Plus, Trash2 } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { useCart } from '../../context/CartContext'
import {
  createOrder,
  getCatalog,
  getDeliveryLocations,
  getEnvironment,
} from '../../services/api'
import {
  addDaysWita,
  formatRupiah,
  formatWeight,
  roundHalfUp,
} from '../../utils/formatters'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import SimulatedPaymentBar from '../../components/buyer/SimulatedPaymentBar'
import {
  DEFAULT_LOCATION_CONTACTS,
  buildPreOrderWhatsAppPreview,
  formatCatalogDisplayTitle,
  formatShortProductLabel,
  inferBuyerType,
  roundKgValue,
} from '../../components/buyer/buyerHelpers'

/**
 * Halaman Checkout Dual-Mode Pembeli (REGULER & PRE_ORDER) pada rute /pembeli/checkout.
 * Mengikuti wireframe Pembeli – Checkout (REGULER) dan Pembeli – Checkout PRE_ORDER.
 */
export default function BuyerCheckoutPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const {
    buyerProfile,
    setBuyerProfile,
    refreshTrigger,
    refreshAllData,
    showToast,
    handleApiError,
  } = useAppData()
  const {
    cartItems,
    selectedDeliveryDate,
    setSelectedDeliveryDate,
    addItem,
    updateQty,
    removeItem,
    syncCatalogPricesAndStock,
    clearCart,
  } = useCart()

  const isPreOrder =
    String(searchParams.get('mode') || '').toUpperCase() === 'PRE_ORDER'

  const [todayStr, setTodayStr] = useState('')
  const [locations, setLocations] = useState([])
  const [catalogProducts, setCatalogProducts] = useState([])
  const [loadingInit, setLoadingInit] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  // Form Data Penerima
  const [deliveryLocationId, setDeliveryLocationId] = useState('')
  const [recipientName, setRecipientName] = useState('')
  const [recipientPhone, setRecipientPhone] = useState(
    buyerProfile?.recipient_phone || ''
  )

  // Pemilih tambah produk khusus mode PRE_ORDER
  const [showAddProductRow, setShowAddProductRow] = useState(false)
  const [preOrderProductId, setPreOrderProductId] = useState('CAT-PREM-A')
  const [preOrderQtyInput, setPreOrderQtyInput] = useState('50')

  useEffect(() => {
    let cancelled = false

    async function loadCheckoutDependencies() {
      setLoadingInit(true)
      try {
        const [envData, locData, catData] = await Promise.all([
          getEnvironment(),
          getDeliveryLocations({ location_type: 'PEMBELI' }),
          getCatalog(),
        ])

        if (cancelled) {
          return
        }

        const simNow = envData?.simulated_now
        const currentToday = simNow ? addDaysWita(simNow, 0) : ''
        setTodayStr(currentToday)

        if (
          !selectedDeliveryDate ||
          (currentToday && selectedDeliveryDate < currentToday)
        ) {
          const defaultDate = simNow ? addDaysWita(simNow, 2) : ''
          if (defaultDate) {
            setSelectedDeliveryDate(defaultDate)
          }
        }

        const buyerLocs = Array.isArray(locData) ? locData : []
        setLocations(buyerLocs)

        if (buyerLocs.length > 0) {
          setDeliveryLocationId((prevLocId) => {
            if (prevLocId && buyerLocs.some((l) => l.location_id === prevLocId)) {
              return prevLocId
            }
            const firstLoc = buyerLocs[0]
            const preset = DEFAULT_LOCATION_CONTACTS[firstLoc.location_id]
            setRecipientName((prevName) =>
              prevName ? prevName : preset?.recipient_name || ''
            )
            setRecipientPhone((prevPhone) =>
              prevPhone ? prevPhone : preset?.recipient_phone || ''
            )
            return firstLoc.location_id
          })
        }

        const catalogList = Array.isArray(catData) ? catData : []
        setCatalogProducts(catalogList)
        syncCatalogPricesAndStock(catalogList)
      } catch (error) {
        if (!cancelled) {
          handleApiError(error, 'Gagal memuat data checkout.')
        }
      } finally {
        if (!cancelled) {
          setLoadingInit(false)
        }
      }
    }

    loadCheckoutDependencies()
    return () => {
      cancelled = true
    }
  }, [
    refreshTrigger,
    selectedDeliveryDate,
    setSelectedDeliveryDate,
    syncCatalogPricesAndStock,
    handleApiError,
  ])

  const selectedLocation = useMemo(
    () => locations.find((loc) => loc.location_id === deliveryLocationId) || null,
    [locations, deliveryLocationId]
  )

  const catalogById = useMemo(() => {
    const map = new Map()
    catalogProducts.forEach((p) => {
      map.set(p.product_id, p)
    })
    return map
  }, [catalogProducts])

  // Produk Premium untuk pengajuan Pre-Order (BR-16: Pre-Order hanya untuk Premium)
  const preOrderSelectableProducts = useMemo(
    () => catalogProducts.filter((p) => p.tier === 'PREMIUM'),
    [catalogProducts]
  )

  const itemSubtotals = useMemo(
    () =>
      cartItems.map((item) => ({
        ...item,
        subtotal: roundHalfUp(Number(item.qty_kg) * Number(item.price_per_kg)),
      })),
    [cartItems]
  )

  const grandTotal = useMemo(
    () => itemSubtotals.reduce((sum, item) => sum + item.subtotal, 0),
    [itemSubtotals]
  )

  const whatsappPreviewText = useMemo(
    () =>
      buildPreOrderWhatsAppPreview({
        items: cartItems,
        deliveryDate: selectedDeliveryDate,
        locationName: selectedLocation?.name || '',
        recipientName,
        recipientPhone,
      }),
    [
      cartItems,
      selectedDeliveryDate,
      selectedLocation,
      recipientName,
      recipientPhone,
    ]
  )

  const handleToggleMode = (nextMode) => {
    if (nextMode === 'PRE_ORDER') {
      setSearchParams({ mode: 'PRE_ORDER' })
    } else {
      setSearchParams({})
    }
  }

  const handleLocationChange = (event) => {
    const nextLocId = event.target.value
    const prevPreset = DEFAULT_LOCATION_CONTACTS[deliveryLocationId]
    const nextPreset = DEFAULT_LOCATION_CONTACTS[nextLocId]
    setDeliveryLocationId(nextLocId)

    if (nextPreset) {
      if (!recipientName.trim() || recipientName === prevPreset?.recipient_name) {
        setRecipientName(nextPreset.recipient_name)
      }
      if (
        !recipientPhone.trim() ||
        recipientPhone === prevPreset?.recipient_phone
      ) {
        setRecipientPhone(nextPreset.recipient_phone)
      }
    }
  }

  const handleAddPreOrderProduct = () => {
    const prod = catalogById.get(preOrderProductId)
    if (!prod) {
      showToast('Pilih produk Premium yang ingin diajukan.', 'error')
      return
    }
    const qty = roundKgValue(preOrderQtyInput)
    if (qty <= 0) {
      showToast('Masukkan jumlah berat (kg) lebih dari 0.', 'error')
      return
    }
    addItem(prod, qty)
    showToast(
      `${formatWeight(qty)} ${formatCatalogDisplayTitle(
        prod
      )} ditambahkan ke pengajuan Pre-Order.`,
      'success'
    )
  }

  const handleSubmitOrder = async (event) => {
    event.preventDefault()

    if (cartItems.length === 0) {
      showToast(
        isPreOrder
          ? 'Tambahkan minimal satu produk Premium untuk pengajuan Pre-Order.'
          : 'Keranjang masih kosong. Pilih produk di E-Katalog terlebih dahulu.',
        'error'
      )
      return
    }

    if (!recipientName.trim()) {
      showToast('Nama penerima wajib diisi.', 'error')
      return
    }

    if (!recipientPhone.trim()) {
      showToast('Nomor HP penerima wajib diisi.', 'error')
      return
    }

    if (!selectedLocation) {
      showToast('Pilih lokasi pengiriman terlebih dahulu.', 'error')
      return
    }

    if (!selectedDeliveryDate) {
      showToast('Pilih tanggal kirim terlebih dahulu.', 'error')
      return
    }

    // Validasi keselarasan mode Checkout terhadap aturan BR-16 di API
    if (isPreOrder) {
      const hasFlashSale = cartItems.some(
        (item) => (item.category || '').toUpperCase() === 'FLASH_SALE'
      )
      if (hasFlashSale) {
        showToast(
          'Pre-Order hanya berlaku untuk produk Premium. Hapus item Flash Sale atau pindah ke Checkout Reguler.',
          'error',
          6000
        )
        return
      }

      const exceedsCurrentStock = cartItems.some((item) => {
        const latestProd = catalogById.get(item.product_id || item.catalog_key)
        const avail = Number(
          latestProd?.available_stock_kg ?? item.available_kg ?? 0
        )
        return Number(item.qty_kg) > avail
      })

      if (!exceedsCurrentStock) {
        showToast(
          'Jumlah pengajuan masih dapat dipenuhi stok katalog saat ini. Naikkan jumlah melebihi stok tersedia untuk mengajukan Pre-Order, atau pindah ke Checkout Reguler.',
          'error',
          6000
        )
        return
      }
    } else {
      const exceedingPremium = cartItems.find((item) => {
        if ((item.category || '').toUpperCase() !== 'PREMIUM') {
          return false
        }
        const latestProd = catalogById.get(item.product_id || item.catalog_key)
        const avail = Number(
          latestProd?.available_stock_kg ?? item.available_kg ?? 0
        )
        return Number(item.qty_kg) > avail
      })

      if (exceedingPremium) {
        const latestProd = catalogById.get(
          exceedingPremium.product_id || exceedingPremium.catalog_key
        )
        const avail = Number(
          latestProd?.available_stock_kg ?? exceedingPremium.available_kg ?? 0
        )
        showToast(
          `Stok ${formatCatalogDisplayTitle(
            exceedingPremium
          )} saat ini hanya ${formatWeight(
            avail
          )}. Kurangi jumlah atau ajukan lewat mode Pre-Order.`,
          'error',
          6000
        )
        return
      }
    }

    setSubmitting(true)
    try {
      const payload = {
        order_type: isPreOrder ? 'PRE_ORDER' : 'REGULER',
        buyer_name: selectedLocation.name,
        buyer_type: inferBuyerType(selectedLocation),
        recipient_name: recipientName.trim(),
        recipient_phone: recipientPhone.trim(),
        delivery_location_id: selectedLocation.location_id,
        delivery_date: selectedDeliveryDate,
        items: cartItems.map((item) => ({
          product_id: item.product_id || item.catalog_key,
          qty_kg: roundKgValue(item.qty_kg),
        })),
      }

      const createdOrder = await createOrder(payload)

      setBuyerProfile({
        buyer_name: selectedLocation.name,
        recipient_phone: recipientPhone.trim(),
      })

      if (isPreOrder && createdOrder?.whatsapp_url) {
        window.open(createdOrder.whatsapp_url, '_blank', 'noopener,noreferrer')
      }

      clearCart()
      await refreshAllData()

      if (isPreOrder) {
        showToast(
          `Pengajuan Pre-Order ${createdOrder.order_id} tercatat. Jika jendela WhatsApp tidak terbuka otomatis, gunakan tombol "Buka WhatsApp" di Pesanan Saya.`,
          'success',
          6500
        )
      } else {
        showToast(
          `Pesanan ${createdOrder.order_id} berhasil dibuat.`,
          'success'
        )
      }

      navigate('/pembeli/pesanan')
    } catch (error) {
      handleApiError(error, 'Gagal memproses pesanan.')
    } finally {
      setSubmitting(false)
    }
  }

  const isAddProductPanelVisible =
    isPreOrder && (cartItems.length === 0 || showAddProductRow)

  return (
    <form onSubmit={handleSubmitOrder} className="space-y-6">
      {/* Header & Breadcrumb */}
      <header className="space-y-1.5">
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"
        >
          <Link
            to="/pembeli/katalog"
            className="hover:text-[var(--text-primary)] hover:underline"
          >
            Keranjang
          </Link>
          <span aria-hidden="true">›</span>
          <span className="text-[var(--text-primary)]">Checkout</span>
        </nav>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            {isPreOrder
              ? 'Pre-Order: Ajukan ke Pengelola'
              : 'Checkout Pesanan'}
          </h1>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() =>
                handleToggleMode(isPreOrder ? 'REGULER' : 'PRE_ORDER')
              }
              className="text-xs text-[var(--text-secondary)] underline hover:text-[var(--text-primary)]"
            >
              {isPreOrder ? 'Ubah ke Reguler' : 'Ubah ke Pre-Order'}
            </button>
            <Badge variant="neutral">
              {isPreOrder ? 'PRE_ORDER' : 'REGULER'}
            </Badge>
          </div>
        </div>
      </header>

      {/* Grid 2 Kolom (~58% kiri, ~42% kanan) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Kolom Kiri: Item Pesanan + Data Penerima */}
        <div className="lg:col-span-7 space-y-5">
          {/* Kartu 1: Item pesanan */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                Item pesanan
              </h2>
              {isPreOrder && cartItems.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setShowAddProductRow((prev) => !prev)}
                  className="text-xs font-medium text-[var(--text-primary)] underline"
                >
                  {showAddProductRow
                    ? 'Tutup pemilih produk'
                    : '+ Tambah produk ke pengajuan'}
                </button>
              ) : null}
            </div>

            {cartItems.length === 0 && !isPreOrder ? (
              <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-dashed)] bg-[var(--bg-subtle)] p-6 text-center space-y-3">
                <p className="text-sm text-[var(--text-secondary)]">
                  Keranjang belanja masih kosong.
                </p>
                <Button variant="secondary" size="sm" to="/pembeli/katalog">
                  Kembali ke E-Katalog
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-default)]">
                {cartItems.map((item) => {
                  const displayTitle = formatCatalogDisplayTitle(item)
                  const latestProd = catalogById.get(
                    item.product_id || item.catalog_key
                  )
                  const availStock = Number(
                    latestProd?.available_stock_kg ?? item.available_kg ?? 0
                  )
                  const isFlashSaleInPreOrder =
                    isPreOrder &&
                    (item.category || '').toUpperCase() === 'FLASH_SALE'

                  return (
                    <div
                      key={item.catalog_key}
                      className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-12 h-12 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                            {displayTitle}
                          </p>
                          <p className="text-xs text-[var(--text-secondary)]">
                            {formatRupiah(item.price_per_kg)} / kg
                            {isPreOrder
                              ? ` · Stok saat ini ${formatWeight(availStock)}`
                              : ''}
                          </p>
                          {isFlashSaleInPreOrder ? (
                            <p className="mt-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                              Pre-Order hanya untuk produk Premium; hapus item
                              ini untuk melanjutkan pengajuan.
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 shrink-0">
                        <div className="inline-flex items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1 py-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              updateQty(
                                item.catalog_key,
                                Math.max(0.5, roundKgValue(item.qty_kg - 1))
                              )
                            }
                            aria-label={`Kurangi ${displayTitle}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                          >
                            <Minus className="w-3 h-3" />
                          </button>

                          <input
                            type="number"
                            step="any"
                            inputMode="decimal"
                            aria-label={`Jumlah kg ${displayTitle}`}
                            value={item.qty_kg}
                            onChange={(e) => {
                              const parsed = roundKgValue(e.target.value)
                              if (parsed > 0) {
                                updateQty(item.catalog_key, parsed)
                              }
                            }}
                            className="w-12 bg-transparent text-center text-sm font-semibold text-[var(--text-primary)] focus:outline-none"
                          />
                          <span className="pr-1.5 text-xs text-[var(--text-secondary)]">
                            kg
                          </span>

                          <button
                            type="button"
                            onClick={() =>
                              updateQty(
                                item.catalog_key,
                                roundKgValue(item.qty_kg + 1)
                              )
                            }
                            aria-label={`Tambah ${displayTitle}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => removeItem(item.catalog_key)}
                          aria-label={`Hapus ${displayTitle}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {/* Baris Tambah Produk khusus Mode PRE_ORDER */}
            {isAddProductPanelVisible ? (
              <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-dashed)] bg-[var(--bg-subtle)] p-4 space-y-3">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  + Tambah produk ke pengajuan (khusus kategori Premium)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-6 space-y-1">
                    <label
                      htmlFor="preorder-product-select"
                      className="block text-[11px] text-[var(--text-secondary)]"
                    >
                      Produk Premium
                    </label>
                    <select
                      id="preorder-product-select"
                      value={preOrderProductId}
                      onChange={(e) => setPreOrderProductId(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs sm:text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                    >
                      {preOrderSelectableProducts.map((prod) => (
                        <option key={prod.product_id} value={prod.product_id}>
                          {formatCatalogDisplayTitle(prod)} (
                          {formatRupiah(prod.price_per_kg)}/kg · stok{' '}
                          {formatWeight(prod.available_stock_kg)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-3 space-y-1">
                    <label
                      htmlFor="preorder-qty-input"
                      className="block text-[11px] text-[var(--text-secondary)]"
                    >
                      Jumlah (kg)
                    </label>
                    <input
                      id="preorder-qty-input"
                      type="number"
                      step="any"
                      inputMode="decimal"
                      value={preOrderQtyInput}
                      onChange={(e) => setPreOrderQtyInput(e.target.value)}
                      className="w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs sm:text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      fullWidth
                      onClick={handleAddPreOrderProduct}
                    >
                      Tambah
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}
          </section>

          {/* Kartu 2: Data penerima */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Data penerima
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="recipient-name"
                  className="block text-xs text-[var(--text-secondary)]"
                >
                  Nama penerima
                </label>
                <input
                  id="recipient-name"
                  type="text"
                  required
                  placeholder="Pak Made Santosa"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="recipient-phone"
                  className="block text-xs text-[var(--text-secondary)]"
                >
                  Nomor HP penerima
                </label>
                <input
                  id="recipient-phone"
                  type="tel"
                  required
                  placeholder="081200000001"
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  className="w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="delivery-location"
                className="block text-xs text-[var(--text-secondary)]"
              >
                Lokasi pengiriman
              </label>
              <select
                id="delivery-location"
                required
                disabled={loadingInit || locations.length === 0}
                value={deliveryLocationId}
                onChange={handleLocationChange}
                className="w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)] disabled:opacity-50"
              >
                {locations.map((loc) => (
                  <option key={loc.location_id} value={loc.location_id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="checkout-delivery-date"
                className="block text-xs text-[var(--text-secondary)]"
              >
                {isPreOrder ? 'Tanggal kirim yang diminta' : 'Tanggal kirim'}
              </label>
              <input
                id="checkout-delivery-date"
                type="date"
                required
                min={todayStr || undefined}
                value={selectedDeliveryDate}
                onChange={(e) => setSelectedDeliveryDate(e.target.value)}
                className="w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
              />
              <p className="text-xs text-[var(--text-secondary)]">
                {isPreOrder
                  ? 'Jadwal akhir ditentukan setelah negosiasi.'
                  : 'Tanggal kirim mengikuti lead time kategori produk; tanggal yang terlalu dekat akan ditolak dengan penjelasan.'}
              </p>
            </div>
          </section>
        </div>

        {/* Kolom Kanan: Ringkasan, Info Simulasi, Pratinjau WA (PRE_ORDER), Tombol Submit */}
        <div className="lg:col-span-5 space-y-4">
          {/* Kartu Ringkasan */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Ringkasan
            </h2>

            {itemSubtotals.length === 0 ? (
              <div className="flex items-center justify-between text-sm text-[var(--text-secondary)]">
                <span>Belum ada item dipilih</span>
                <span>Rp0</span>
              </div>
            ) : (
              <div className="space-y-2">
                {itemSubtotals.map((item) => (
                  <div
                    key={item.catalog_key}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="text-[var(--text-secondary)]">
                      Subtotal {formatWeight(item.qty_kg)}{' '}
                      {formatShortProductLabel(item)}
                    </span>
                    <span className="font-medium text-[var(--text-primary)] tabular-nums">
                      {formatRupiah(item.subtotal)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Kotak Sorotan Total */}
            <div className="mt-4 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] px-4 py-3.5 flex items-center justify-between gap-3">
              <span className="text-sm font-bold text-[var(--text-primary)]">
                {isPreOrder ? 'Perkiraan (belum final)' : 'Total'}
              </span>
              <span className="text-xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                {formatRupiah(grandTotal)}
              </span>
            </div>
          </section>

          {/* Bar Info Pembayaran Disimulasikan */}
          <SimulatedPaymentBar />

          {/* Khusus PRE_ORDER: Kartu Pratinjau Pesan WhatsApp (Monokrom Murni) */}
          {isPreOrder ? (
            <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                Pratinjau pesan WhatsApp
              </h2>

              <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 text-xs leading-relaxed text-[var(--text-primary)]">
                {whatsappPreviewText}
              </div>

              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Pesan terisi otomatis. Setelah menekan &quot;Kirim
                Pengajuan&quot;, WhatsApp terbuka dan pengajuan tercatat
                menunggu negosiasi.
              </p>
            </section>
          ) : null}

          {/* Tombol Primer Lebar Penuh */}
          <Button
            type="submit"
            variant="primary"
            fullWidth
            loading={submitting}
            disabled={loadingInit || cartItems.length === 0}
          >
            {isPreOrder ? 'Kirim Pengajuan' : 'Buat Pesanan'}
          </Button>
        </div>
      </div>
    </form>
  )
}
