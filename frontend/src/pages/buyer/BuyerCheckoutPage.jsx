import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, ChevronLeft, Minus, Plus, Trash2 } from 'lucide-react'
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
  roundWeight,
  validateRecipientPhone,
} from '../../utils/formatters'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import SimulatedPaymentBar from '../../components/buyer/SimulatedPaymentBar'
import {
  DEFAULT_LOCATION_CONTACTS,
  buildPreOrderWhatsAppPreview,
  formatCatalogDisplayTitle,
  formatMobileCatalogTitle,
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
    triggerRefresh,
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
  const isMobileCartView =
    String(searchParams.get('view') || '').toLowerCase() === 'cart'
  const cameFromCart =
    String(searchParams.get('from') || '').toLowerCase() === 'cart'

  const [todayStr, setTodayStr] = useState('')
  const [locations, setLocations] = useState([])
  const [catalogProducts, setCatalogProducts] = useState([])
  const [loadingInit, setLoadingInit] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  // Seleksi item & panel editor khusus tampilan mobile
  const [deselectedKeys, setDeselectedKeys] = useState([])
  const [mobilePreOrderEditorOpen, setMobilePreOrderEditorOpen] =
    useState(false)

  // Form Data Penerima
  const [deliveryLocationId, setDeliveryLocationId] = useState('')
  const [recipientName, setRecipientName] = useState('')
  const [recipientPhone, setRecipientPhone] = useState(
    buyerProfile?.recipient_phone || ''
  )
  const [phoneTouched, setPhoneTouched] = useState(false)

  const recipientPhoneError = useMemo(
    () => validateRecipientPhone(recipientPhone),
    [recipientPhone]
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

  // Produk Premium untuk pengajuan Pre-Order (BR-16: Pre-Order hanya untuk produk preorder_allowed)
  const preOrderSelectableProducts = useMemo(
    () =>
      catalogProducts.filter(
        (p) => p.preorder_allowed ?? p.tier === 'PREMIUM'
      ),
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

  const mobileSelectedItems = useMemo(
    () =>
      cartItems.filter((item) => !deselectedKeys.includes(item.catalog_key)),
    [cartItems, deselectedKeys]
  )

  const mobileSelectedSubtotals = useMemo(
    () =>
      mobileSelectedItems.map((item) => ({
        ...item,
        subtotal: roundHalfUp(Number(item.qty_kg) * Number(item.price_per_kg)),
      })),
    [mobileSelectedItems]
  )

  const mobileSelectedGrandTotal = useMemo(
    () =>
      mobileSelectedSubtotals.reduce((sum, item) => sum + item.subtotal, 0),
    [mobileSelectedSubtotals]
  )

  const mobileSelectedTotalKg = useMemo(
    () =>
      roundKgValue(
        mobileSelectedItems.reduce(
          (sum, item) => sum + Number(item.qty_kg || 0),
          0
        )
      ),
    [mobileSelectedItems]
  )

  const mobileSummaryItemsText = useMemo(() => {
    if (mobileSelectedItems.length === 0) {
      return 'Belum ada item dipilih'
    }
    return mobileSelectedItems
      .map(
        (item) =>
          `${formatWeight(item.qty_kg)} ${formatShortProductLabel(item)}`
      )
      .join(', ')
  }, [mobileSelectedItems])

  const mobileWhatsappPreviewText = useMemo(
    () =>
      buildPreOrderWhatsAppPreview({
        items: mobileSelectedItems,
        deliveryDate: selectedDeliveryDate,
        locationName: selectedLocation?.name || '',
        recipientName,
        recipientPhone,
      }),
    [
      mobileSelectedItems,
      selectedDeliveryDate,
      selectedLocation,
      recipientName,
      recipientPhone,
    ]
  )

  const toggleMobileItemSelection = (catalogKey) => {
    setDeselectedKeys((prev) =>
      prev.includes(catalogKey)
        ? prev.filter((key) => key !== catalogKey)
        : [...prev, catalogKey]
    )
  }

  const handleMobileCheckoutBack = () => {
    if (cameFromCart || (!isPreOrder && cartItems.length > 0)) {
      setSearchParams({ view: 'cart' })
      return
    }
    navigate('/pembeli/katalog')
  }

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
    const addedKey = prod.catalog_key || prod.product_id || prod.category_code
    if (addedKey) {
      setDeselectedKeys((prev) => prev.filter((key) => key !== addedKey))
    }
    showToast(
      `${formatWeight(qty)} ${formatCatalogDisplayTitle(
        prod
      )} ditambahkan ke pengajuan Pre-Order.`,
      'success'
    )
  }

  const handleSubmitOrder = async (
    event,
    itemsToSubmit = cartItems,
    isSubsetSubmit = false
  ) => {
    event.preventDefault()

    if (itemsToSubmit.length === 0) {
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

    const phoneValidationError = validateRecipientPhone(recipientPhone)
    if (phoneValidationError) {
      setPhoneTouched(true)
      showToast(phoneValidationError, 'error', 6000)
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
      const hasFlashSale = itemsToSubmit.some(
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

      const exceedsCurrentStock = itemsToSubmit.some((item) => {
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
      const exceedingPremium = itemsToSubmit.find((item) => {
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
        buyer_name: selectedLocation.name,
        buyer_type: inferBuyerType(selectedLocation),
        recipient_name: recipientName.trim(),
        recipient_phone: recipientPhone.trim(),
        delivery_location_id: selectedLocation.location_id,
        delivery_date: selectedDeliveryDate,
        items: itemsToSubmit.map((item) => ({
          product_id: item.product_id || item.catalog_key,
          qty_kg: roundWeight(item.qty_kg),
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

      if (isSubsetSubmit && itemsToSubmit.length < cartItems.length) {
        itemsToSubmit.forEach((item) => removeItem(item.catalog_key))
      } else {
        clearCart()
      }
      setDeselectedKeys([])
      await triggerRefresh()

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
  const isMobilePreOrderPanelVisible =
    isPreOrder &&
    (mobileSelectedItems.length === 0 || mobilePreOrderEditorOpen)

  return (
    <>
      {/* ==================== TAMPILAN MOBILE (< md) ==================== */}
      {isMobileCartView ? (
        /* Layar Fokus Mobile: Keranjang Saya */
        <div className="md:hidden">
          <header className="sticky top-0 z-20 border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 flex items-center gap-3">
            <Link
              to="/pembeli/katalog"
              aria-label="Kembali ke E-Katalog"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0 leading-tight">
              <h1 className="text-base font-bold tracking-tight text-[var(--text-primary)] truncate">
                Keranjang Saya
              </h1>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)] truncate">
                {cartItems.length} item
              </p>
            </div>
          </header>

          {cartItems.length === 0 ? (
            <div className="px-4 py-4">
              <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-center space-y-3">
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Keranjang masih kosong
                </h2>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Tambahkan stroberi segar dari E-Katalog untuk mulai memesan
                  atau ajukan Pre-Order untuk jumlah besar.
                </p>
                <div className="pt-1 space-y-2">
                  <Button
                    variant="primary"
                    fullWidth
                    to="/pembeli/katalog"
                    className="rounded-xl py-3 text-sm font-semibold"
                  >
                    Kembali ke E-Katalog
                  </Button>
                  <Button
                    variant="secondary"
                    fullWidth
                    to="/pembeli/checkout?mode=PRE_ORDER&from=cart"
                    className="rounded-xl py-3 text-sm font-semibold"
                  >
                    Ajukan Pre-Order
                  </Button>
                </div>
              </section>
            </div>
          ) : (
            <>
              <div className="px-4 py-4 pb-40 space-y-3">
                {/* Daftar Kartu Item Keranjang */}
                <div className="space-y-3">
                  {cartItems.map((item) => {
                    const mobileTitle = formatMobileCatalogTitle(item)
                    const latestProd = catalogById.get(
                      item.product_id || item.catalog_key
                    )
                    const availStock = Number(
                      latestProd?.available_stock_kg ?? item.available_kg ?? 0
                    )
                    const isChecked = !deselectedKeys.includes(item.catalog_key)

                    return (
                      <article
                        key={item.catalog_key}
                        className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3"
                      >
                        {/* Baris Atas: Checkbox + Placeholder + Info */}
                        <div className="flex items-center gap-3">
                          <label className="relative inline-flex items-center justify-center shrink-0 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() =>
                                toggleMobileItemSelection(item.catalog_key)
                              }
                              aria-label={`Pilih ${mobileTitle}`}
                              className="sr-only"
                            />
                            <span
                              aria-hidden="true"
                              className={[
                                'inline-flex h-5 w-5 items-center justify-center rounded-md border transition-colors',
                                isChecked
                                  ? 'border-[var(--text-primary)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                                  : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-transparent',
                              ].join(' ')}
                            >
                              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                            </span>
                          </label>

                          <div className="w-11 h-11 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] shrink-0" />

                          <div className="min-w-0 flex-1">
                            <h2 className="text-sm font-bold text-[var(--text-primary)] truncate">
                              {mobileTitle}
                            </h2>
                            <p className="mt-0.5 text-xs text-[var(--text-secondary)] truncate">
                              {formatRupiah(item.price_per_kg)} / kg · stok{' '}
                              {formatWeight(availStock)}
                            </p>
                          </div>
                        </div>

                        {/* Baris Bawah: Stepper Kuantitas + Tombol Hapus */}
                        <div className="flex items-center justify-between gap-3">
                          <div className="inline-flex items-center h-10 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-1">
                            <button
                              type="button"
                              onClick={() =>
                                updateQty(
                                  item.catalog_key,
                                  Math.max(0.5, roundKgValue(item.qty_kg - 1))
                                )
                              }
                              aria-label={`Kurangi ${mobileTitle}`}
                              className="inline-flex h-8 w-9 items-center justify-center rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>

                            <span className="px-3 text-sm font-semibold text-[var(--text-primary)] tabular-nums whitespace-nowrap">
                              {formatWeight(item.qty_kg)}
                            </span>

                            <button
                              type="button"
                              onClick={() =>
                                updateQty(
                                  item.catalog_key,
                                  roundKgValue(item.qty_kg + 1)
                                )
                              }
                              aria-label={`Tambah ${mobileTitle}`}
                              className="inline-flex h-8 w-9 items-center justify-center rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <Button
                            variant="secondary"
                            size="sm"
                            type="button"
                            onClick={() => removeItem(item.catalog_key)}
                            className="rounded-xl px-4 h-10 text-xs font-semibold shrink-0"
                          >
                            Hapus
                          </Button>
                        </div>
                      </article>
                    )
                  })}
                </div>

                {/* Banner Simulasi Monokrom */}
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 flex items-center gap-3">
                  <Badge
                    variant="outline"
                    uppercase
                    className="shrink-0 text-[10px] text-[var(--text-primary)]"
                  >
                    PEMBAYARAN DISIMULASIKAN
                  </Badge>
                  <p className="text-xs leading-snug text-[var(--text-primary)]">
                    Tanpa transaksi uang sungguhan.
                  </p>
                </div>
              </div>

              {/* Sticky Bottom Bar Keranjang Mobile */}
              <div className="fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3.5 space-y-3 md:hidden">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-xs text-[var(--text-secondary)]">
                    Total ({mobileSelectedItems.length} item dipilih)
                  </span>
                  <span className="text-xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                    {formatRupiah(mobileSelectedGrandTotal)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <Button
                    variant="secondary"
                    type="button"
                    fullWidth
                    onClick={() =>
                      setSearchParams({ mode: 'PRE_ORDER', from: 'cart' })
                    }
                    className="rounded-xl py-3 text-sm font-semibold"
                  >
                    Pre-Order
                  </Button>
                  <Button
                    variant="primary"
                    type="button"
                    fullWidth
                    disabled={mobileSelectedItems.length === 0}
                    onClick={() => setSearchParams({ from: 'cart' })}
                    className="rounded-xl py-3 text-sm font-semibold"
                  >
                    Checkout
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        /* Layar Fokus Mobile: Checkout (Mode REGULER & Mode PRE_ORDER) */
        <form
          onSubmit={(event) =>
            handleSubmitOrder(
              event,
              mobileSelectedItems,
              deselectedKeys.length > 0
            )
          }
          className="md:hidden"
        >
          <header className="sticky top-0 z-20 border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 flex items-center gap-3">
            <button
              type="button"
              onClick={handleMobileCheckoutBack}
              aria-label="Kembali"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0 leading-tight">
              <h1 className="text-base font-bold tracking-tight text-[var(--text-primary)] truncate">
                {isPreOrder ? 'Ajukan Pre-Order' : 'Checkout'}
              </h1>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)] truncate">
                {isPreOrder ? 'Negosiasi via WhatsApp' : 'Pesanan reguler'}
              </p>
            </div>
          </header>

          <div
            className={[
              'px-4 py-4 space-y-4',
              isPreOrder ? 'pb-44' : 'pb-40',
            ].join(' ')}
          >
            {/* Kartu Ringkasan Atas */}
            <section
              aria-label="Ringkasan item pesanan"
              className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[var(--text-primary)]">
                    {mobileSelectedItems.length} item ·{' '}
                    {formatWeight(mobileSelectedTotalKg)}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)] truncate">
                    {mobileSummaryItemsText}
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {isPreOrder ? 'Perkiraan' : 'Total'}
                  </p>
                  <p className="text-lg font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                    {formatRupiah(mobileSelectedGrandTotal)}
                  </p>
                </div>
              </div>

              {/* Akses cepat ubah jumlah / tambah produk Pre-Order bila diperlukan */}
              {isPreOrder && mobileSelectedItems.length > 0 ? (
                <div className="border-t border-[var(--border-default)] pt-2.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    {mobileSelectedItems.some(
                      (item) =>
                        (item.category || '').toUpperCase() === 'FLASH_SALE'
                    )
                      ? 'Pre-Order khusus produk Premium.'
                      : 'Perlu ubah jumlah atau tambah item?'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setMobilePreOrderEditorOpen((prev) => !prev)
                    }
                    className="text-xs font-semibold text-[var(--text-primary)] underline underline-offset-2 shrink-0"
                  >
                    {mobilePreOrderEditorOpen ? 'Selesai' : 'Ubah / + Produk'}
                  </button>
                </div>
              ) : null}

              {/* Panel Editor Item & Tambah Produk Khusus PRE_ORDER Mobile */}
              {isMobilePreOrderPanelVisible ? (
                <div className="border-t border-[var(--border-default)] pt-3 space-y-3">
                  {mobileSelectedItems.length > 0 ? (
                    <div className="space-y-2.5">
                      {mobileSelectedItems.map((item) => {
                        const mobileTitle = formatMobileCatalogTitle(item)
                        const isFlashSale =
                          (item.category || '').toUpperCase() === 'FLASH_SALE'

                        return (
                          <div
                            key={item.catalog_key}
                            className="rounded-xl bg-[var(--bg-subtle)] p-3 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                                {mobileTitle}
                              </p>
                              <p className="text-[11px] text-[var(--text-secondary)]">
                                {isFlashSale
                                  ? 'Hapus item Flash Sale ini'
                                  : `${formatRupiah(item.price_per_kg)} / kg`}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <div className="inline-flex items-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] h-8 px-0.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateQty(
                                      item.catalog_key,
                                      Math.max(
                                        0.5,
                                        roundKgValue(item.qty_kg - 5)
                                      )
                                    )
                                  }
                                  aria-label={`Kurangi ${mobileTitle}`}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <input
                                  type="number"
                                  min="0.01"
                                  step="0.01"
                                  inputMode="decimal"
                                  aria-label={`Jumlah kg ${mobileTitle}`}
                                  value={item.qty_kg}
                                  onChange={(e) => {
                                    const parsed = roundKgValue(e.target.value)
                                    if (parsed > 0) {
                                      updateQty(item.catalog_key, parsed)
                                    }
                                  }}
                                  className="w-11 bg-transparent text-center text-xs font-semibold text-[var(--text-primary)] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateQty(
                                      item.catalog_key,
                                      roundKgValue(item.qty_kg + 5)
                                    )
                                  }
                                  aria-label={`Tambah ${mobileTitle}`}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() => removeItem(item.catalog_key)}
                                aria-label={`Hapus ${mobileTitle}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  ) : null}

                  <div className="rounded-xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-subtle)] p-3 space-y-2.5">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      + Tambah produk Premium ke pengajuan
                    </p>
                    <div className="space-y-2">
                      <select
                        id="mobile-preorder-product-select"
                        aria-label="Produk Premium"
                        value={preOrderProductId}
                        onChange={(e) => setPreOrderProductId(e.target.value)}
                        className="w-full h-10 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                      >
                        {preOrderSelectableProducts.map((prod) => (
                          <option key={prod.product_id} value={prod.product_id}>
                            {formatMobileCatalogTitle(prod)} (
                            {formatRupiah(prod.price_per_kg)}/kg · stok{' '}
                            {formatWeight(prod.available_stock_kg)})
                          </option>
                        ))}
                      </select>

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          id="mobile-preorder-qty-input"
                          type="number"
                          min="0.01"
                          step="0.01"
                          inputMode="decimal"
                          aria-label="Jumlah pre-order (kg)"
                          placeholder="Jumlah (kg)"
                          value={preOrderQtyInput}
                          onChange={(e) => setPreOrderQtyInput(e.target.value)}
                          className="w-full h-10 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          fullWidth
                          onClick={handleAddPreOrderProduct}
                          className="rounded-xl h-10 text-xs font-semibold"
                        >
                          Tambah
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Peringatan jika masuk REGULER dengan 0 item */}
              {!isPreOrder && mobileSelectedItems.length === 0 ? (
                <div className="border-t border-[var(--border-default)] pt-3 flex items-center justify-between gap-2">
                  <span className="text-xs text-[var(--text-secondary)]">
                    Belum ada produk dipilih.
                  </span>
                  <Link
                    to="/pembeli/katalog"
                    className="text-xs font-semibold text-[var(--text-primary)] underline"
                  >
                    Ke E-Katalog
                  </Link>
                </div>
              ) : null}
            </section>

            {/* Form Input Bertumpuk Rapi */}
            <section
              aria-label="Data penerima mobile"
              className="space-y-3.5"
            >
              {/* Baris 2 Kolom: Nama penerima & Nomor HP */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="mobile-recipient-name"
                    className="block text-xs text-[var(--text-secondary)]"
                  >
                    Nama penerima
                  </label>
                  <input
                    id="mobile-recipient-name"
                    type="text"
                    required
                    placeholder="Pak Made Santosa"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="mobile-recipient-phone"
                    className="block text-xs text-[var(--text-secondary)]"
                  >
                    Nomor HP
                  </label>
                  <input
                    id="mobile-recipient-phone"
                    type="tel"
                    required
                    placeholder="0812-xxxx-xxxx"
                    value={recipientPhone}
                    aria-invalid={Boolean(phoneTouched && recipientPhoneError)}
                    onChange={(e) => {
                      setPhoneTouched(true)
                      setRecipientPhone(e.target.value)
                    }}
                    onBlur={() => setPhoneTouched(true)}
                    className={[
                      'w-full h-11 rounded-xl border bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]',
                      phoneTouched && recipientPhoneError
                        ? 'border-[var(--border-warning)]'
                        : 'border-[var(--border-default)]',
                    ].join(' ')}
                  />
                  {phoneTouched && recipientPhoneError ? (
                    <p
                      role="alert"
                      className="text-[11px] leading-snug text-[var(--text-primary)] font-medium"
                    >
                      {recipientPhoneError}
                    </p>
                  ) : null}
                </div>
              </div>

              {/* Lokasi Pengiriman */}
              <div className="space-y-1.5">
                <label
                  htmlFor="mobile-delivery-location"
                  className="block text-xs text-[var(--text-secondary)]"
                >
                  Lokasi pengiriman
                </label>
                <select
                  id="mobile-delivery-location"
                  required
                  disabled={loadingInit || locations.length === 0}
                  value={deliveryLocationId}
                  onChange={handleLocationChange}
                  className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)] disabled:opacity-50"
                >
                  {locations.map((loc) => (
                    <option key={loc.location_id} value={loc.location_id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Tanggal Kirim */}
              <div className="space-y-1.5">
                <label
                  htmlFor="mobile-checkout-delivery-date"
                  className="block text-xs text-[var(--text-secondary)]"
                >
                  {isPreOrder ? 'Tanggal kirim diminta' : 'Tanggal kirim'}
                </label>
                <input
                  id="mobile-checkout-delivery-date"
                  type="date"
                  required
                  min={todayStr || undefined}
                  value={selectedDeliveryDate}
                  onChange={(e) => setSelectedDeliveryDate(e.target.value)}
                  className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                />
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {isPreOrder
                    ? 'Jadwal akhir ditentukan setelah negosiasi.'
                    : 'Tanggal mengikuti lead time kategori; yang terlalu dekat ditolak dengan penjelasan.'}
                </p>
              </div>

              {/* Khusus REGULER: Banner Simulasi Monokrom */}
              {!isPreOrder ? (
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 flex items-center gap-3">
                  <Badge
                    variant="outline"
                    uppercase
                    className="shrink-0 text-[10px] text-[var(--text-primary)]"
                  >
                    PEMBAYARAN DISIMULASIKAN
                  </Badge>
                  <p className="text-xs leading-snug text-[var(--text-primary)]">
                    Tanpa transaksi uang sungguhan.
                  </p>
                </div>
              ) : null}

              {/* Khusus PRE_ORDER: Kartu Pratinjau Pesan WhatsApp */}
              {isPreOrder ? (
                <section
                  aria-label="Pratinjau pesan WhatsApp"
                  className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-[var(--text-primary)]">
                      Pratinjau pesan WhatsApp
                    </h2>
                    <Badge
                      variant="outline"
                      uppercase
                      className="shrink-0 text-[10px] text-[var(--text-primary)]"
                    >
                      OTOMATIS
                    </Badge>
                  </div>

                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 text-xs leading-relaxed text-[var(--text-primary)]">
                    {mobileWhatsappPreviewText}
                  </div>
                </section>
              ) : null}
            </section>
          </div>

          {/* Sticky Bottom CTA Mobile */}
          <div className="fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3.5 space-y-2.5 md:hidden">
            <Button
              type="submit"
              variant="primary"
              fullWidth
              loading={submitting}
              disabled={loadingInit || mobileSelectedItems.length === 0}
              className="rounded-xl py-3.5 text-sm font-semibold"
            >
              {isPreOrder ? 'Kirim Pengajuan' : 'Buat Pesanan'}
            </Button>

            {isPreOrder ? (
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2.5 flex items-center gap-2.5">
                <Badge
                  variant="outline"
                  uppercase
                  className="shrink-0 text-[10px] text-[var(--text-primary)]"
                >
                  PEMBAYARAN DISIMULASIKAN
                </Badge>
                <p className="text-[11px] leading-snug text-[var(--text-primary)]">
                  Tanpa transaksi uang sungguhan.
                </p>
              </div>
            ) : null}
          </div>
        </form>
      )}

      {/* ==================== TAMPILAN TABLET (md sampai < lg) ==================== */}
      {isMobileCartView ? (
        /* Tablet: Keranjang Saya (834px) */
        <div className="hidden md:block lg:hidden space-y-5">
          {/* Header 1 Baris: Breadcrumb + Judul kiri, Pill Item kanan */}
          <header className="space-y-1">
            <nav
              aria-label="Breadcrumb keranjang tablet"
              className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"
            >
              <Link
                to="/pembeli/katalog"
                className="hover:text-[var(--text-primary)] hover:underline"
              >
                Pembeli
              </Link>
              <span aria-hidden="true">›</span>
              <span className="text-[var(--text-primary)]">Keranjang</span>
            </nav>

            <div className="flex items-center justify-between gap-4">
              <h1 className="text-[28px] font-bold tracking-tight leading-tight text-[var(--text-primary)]">
                Keranjang Saya
              </h1>
              <Badge variant="neutral" uppercase className="shrink-0">
                {cartItems.length} ITEM
              </Badge>
            </div>
          </header>

          {cartItems.length === 0 ? (
            <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center space-y-3">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                Keranjang masih kosong
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)] max-w-md mx-auto">
                Tambahkan stroberi segar dari E-Katalog untuk mulai memesan atau
                ajukan Pre-Order untuk jumlah besar.
              </p>
              <div className="pt-2 flex items-center justify-center gap-3">
                <Button
                  variant="primary"
                  size="sm"
                  to="/pembeli/katalog"
                  className="rounded-xl px-5 py-2.5 text-xs font-semibold"
                >
                  Kembali ke Katalog
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  to="/pembeli/checkout?mode=PRE_ORDER&from=cart"
                  className="rounded-xl px-5 py-2.5 text-xs font-semibold"
                >
                  Ajukan Pre-Order
                </Button>
              </div>
            </section>
          ) : (
            <div className="grid grid-cols-12 gap-5 items-start">
              {/* Kolom Kiri (7/12): Daftar Kartu Item Keranjang */}
              <div className="col-span-7 space-y-3">
                {cartItems.map((item) => {
                  const displayTitle = formatCatalogDisplayTitle(item)
                  const latestProd = catalogById.get(
                    item.product_id || item.catalog_key
                  )
                  const availStock = Number(
                    latestProd?.available_stock_kg ?? item.available_kg ?? 0
                  )
                  const isChecked = !deselectedKeys.includes(item.catalog_key)

                  return (
                    <article
                      key={`tablet-cart-${item.catalog_key}`}
                      className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3.5"
                    >
                      {/* Baris Atas: Checkbox + Kotak Thumbnail Monokrom + Info Produk */}
                      <div className="flex items-center gap-3.5">
                        <label className="relative inline-flex items-center justify-center shrink-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() =>
                              toggleMobileItemSelection(item.catalog_key)
                            }
                            aria-label={`Pilih ${displayTitle}`}
                            className="sr-only"
                          />
                          <span
                            aria-hidden="true"
                            className={[
                              'inline-flex h-5 w-5 items-center justify-center rounded-md border transition-colors',
                              isChecked
                                ? 'border-[var(--text-primary)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                                : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-transparent',
                            ].join(' ')}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                          </span>
                        </label>

                        <div className="w-14 h-14 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] shrink-0" />

                        <div className="min-w-0 flex-1">
                          <h2 className="text-sm font-bold text-[var(--text-primary)] truncate">
                            {displayTitle}
                          </h2>
                          <p className="mt-0.5 text-xs text-[var(--text-secondary)] truncate">
                            {formatRupiah(item.price_per_kg)} / kg · stok{' '}
                            {formatWeight(availStock)}
                          </p>
                        </div>
                      </div>

                      {/* Baris Bawah: Stepper Kuantitas kiri + Tombol Hapus kanan */}
                      <div className="flex items-center justify-between gap-3">
                        <div className="inline-flex items-center h-10 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-1">
                          <button
                            type="button"
                            onClick={() =>
                              updateQty(
                                item.catalog_key,
                                Math.max(0.5, roundKgValue(item.qty_kg - 1))
                              )
                            }
                            aria-label={`Kurangi ${displayTitle}`}
                            className="inline-flex h-8 w-9 items-center justify-center rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>

                          <span className="px-3 text-sm font-semibold text-[var(--text-primary)] tabular-nums whitespace-nowrap">
                            {formatWeight(item.qty_kg)}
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
                            className="inline-flex h-8 w-9 items-center justify-center rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <Button
                          variant="secondary"
                          size="sm"
                          type="button"
                          onClick={() => removeItem(item.catalog_key)}
                          className="rounded-xl px-4 h-10 text-xs font-semibold shrink-0"
                        >
                          Hapus
                        </Button>
                      </div>
                    </article>
                  )
                })}
              </div>

              {/* Kolom Kanan (5/12): Ringkasan, Simulasi, 3 Tombol Bertumpuk */}
              <div className="col-span-5 space-y-4">
                <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    Ringkasan
                  </h2>

                  {mobileSelectedSubtotals.length === 0 ? (
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                      <span>Belum ada item dipilih</span>
                      <span className="tabular-nums">Rp0</span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {mobileSelectedSubtotals.map((item) => (
                        <div
                          key={`tablet-cart-sum-${item.catalog_key}`}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="text-[var(--text-secondary)] truncate">
                            {formatWeight(item.qty_kg)}{' '}
                            {formatShortProductLabel(item)}
                          </span>
                          <span className="font-medium text-[var(--text-primary)] tabular-nums shrink-0">
                            {formatRupiah(item.subtotal)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-3 rounded-xl bg-[var(--bg-subtle)] px-4 py-3.5 flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[var(--text-primary)]">
                      Total
                    </span>
                    <span className="text-xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                      {formatRupiah(mobileSelectedGrandTotal)}
                    </span>
                  </div>
                </section>

                {/* Banner Simulasi Monokrom */}
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3.5 space-y-2">
                  <div className="flex justify-center">
                    <Badge
                      variant="outline"
                      uppercase
                      className="text-[10px] text-[var(--text-primary)]"
                    >
                      PEMBAYARAN DISIMULASIKAN
                    </Badge>
                  </div>
                  <p className="text-xs leading-snug text-[var(--text-primary)]">
                    Tidak ada transaksi uang sungguhan. Ini prototipe untuk
                    demonstrasi.
                  </p>
                </div>

                {/* 3 Tombol Lebar Penuh Bertumpuk */}
                <div className="space-y-2.5">
                  <Button
                    variant="primary"
                    type="button"
                    fullWidth
                    disabled={mobileSelectedItems.length === 0}
                    onClick={() => setSearchParams({ from: 'cart' })}
                    className="rounded-xl py-3 text-sm font-semibold"
                  >
                    Lanjut ke Checkout
                  </Button>
                  <Button
                    variant="secondary"
                    type="button"
                    fullWidth
                    onClick={() =>
                      setSearchParams({ mode: 'PRE_ORDER', from: 'cart' })
                    }
                    className="rounded-xl py-3 text-sm font-semibold"
                  >
                    Ajukan Pre-Order
                  </Button>
                  <Button
                    variant="secondary"
                    type="button"
                    fullWidth
                    to="/pembeli/katalog"
                    className="rounded-xl py-3 text-sm font-semibold"
                  >
                    Kembali ke Katalog
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Tablet: Checkout REGULER & PRE_ORDER (834px) */
        <form
          onSubmit={(event) =>
            handleSubmitOrder(
              event,
              mobileSelectedItems,
              deselectedKeys.length > 0
            )
          }
          className="hidden md:block lg:hidden space-y-5"
        >
          {/* Header 1 Baris: Breadcrumb + Judul kiri, Pill Mode kanan */}
          <header className="space-y-1">
            <nav
              aria-label="Breadcrumb checkout tablet"
              className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"
            >
              <Link
                to="/pembeli/checkout?view=cart"
                className="hover:text-[var(--text-primary)] hover:underline"
              >
                Keranjang
              </Link>
              <span aria-hidden="true">›</span>
              <span className="text-[var(--text-primary)]">Checkout</span>
            </nav>

            <div className="flex items-center justify-between gap-4">
              <h1 className="text-[28px] font-bold tracking-tight leading-tight text-[var(--text-primary)]">
                {isPreOrder
                  ? 'Pre-Order: Ajukan ke Pengelola'
                  : 'Checkout Pesanan'}
              </h1>
              <Badge variant="neutral" className="shrink-0">
                {isPreOrder ? 'PRE_ORDER' : 'REGULER'}
              </Badge>
            </div>
          </header>

          {/* Grid 2 Kolom Asimetris (7/12 kiri, 5/12 kanan) */}
          <div className="grid grid-cols-12 gap-5 items-start">
            {/* Kolom Kiri (7/12): Item Pesanan + Data Penerima */}
            <div className="col-span-7 space-y-4">
              {/* Kartu 1: Item pesanan */}
              <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    Item pesanan
                  </h2>
                  {isPreOrder && mobileSelectedItems.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowAddProductRow((prev) => !prev)}
                      className="text-xs font-medium text-[var(--text-primary)] underline underline-offset-2"
                    >
                      {showAddProductRow
                        ? 'Selesai ubah'
                        : '+ Tambah / ubah produk'}
                    </button>
                  ) : null}
                </div>

                {mobileSelectedItems.length === 0 && !isPreOrder ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-subtle)] p-5 text-center space-y-2.5">
                    <p className="text-xs text-[var(--text-secondary)]">
                      Keranjang belanja masih kosong.
                    </p>
                    <Button
                      variant="secondary"
                      size="sm"
                      to="/pembeli/katalog"
                      className="rounded-xl"
                    >
                      Kembali ke E-Katalog
                    </Button>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-default)]">
                    {mobileSelectedItems.map((item) => {
                      const displayTitle = formatCatalogDisplayTitle(item)
                      const isFlashSaleInPreOrder =
                        isPreOrder &&
                        (item.category || '').toUpperCase() === 'FLASH_SALE'

                      return (
                        <div
                          key={`tablet-checkout-item-${item.catalog_key}`}
                          className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <div className="w-12 h-12 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] shrink-0" />
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                                {displayTitle}
                              </p>
                              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                                {formatRupiah(item.price_per_kg)} / kg
                              </p>
                              {isFlashSaleInPreOrder ? (
                                <p className="mt-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                                  Pre-Order hanya untuk produk Premium.
                                </p>
                              ) : null}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {isPreOrder && showAddProductRow ? (
                              <>
                                <div className="inline-flex items-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] h-8 px-0.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateQty(
                                        item.catalog_key,
                                        Math.max(
                                          0.5,
                                          roundKgValue(item.qty_kg - 5)
                                        )
                                      )
                                    }
                                    aria-label={`Kurangi ${displayTitle}`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <input
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    inputMode="decimal"
                                    aria-label={`Jumlah kg ${displayTitle} tablet`}
                                    value={item.qty_kg}
                                    onChange={(e) => {
                                      const parsed = roundKgValue(
                                        e.target.value
                                      )
                                      if (parsed > 0) {
                                        updateQty(item.catalog_key, parsed)
                                      }
                                    }}
                                    className="w-11 bg-transparent text-center text-xs font-semibold text-[var(--text-primary)] focus:outline-none tabular-nums"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateQty(
                                        item.catalog_key,
                                        roundKgValue(item.qty_kg + 5)
                                      )
                                    }
                                    aria-label={`Tambah ${displayTitle}`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removeItem(item.catalog_key)}
                                  aria-label={`Hapus ${displayTitle}`}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            ) : (
                              <span className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
                                {formatWeight(item.qty_kg)}
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* Panel Tambah Produk khusus Mode PRE_ORDER Tablet */}
                {isPreOrder &&
                (mobileSelectedItems.length === 0 || showAddProductRow) ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-dashed)] bg-[var(--bg-subtle)] p-3.5 space-y-2.5">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      + Tambah produk Premium ke pengajuan
                    </p>
                    <div className="grid grid-cols-12 gap-2 items-end">
                      <div className="col-span-6 space-y-1">
                        <label
                          htmlFor="tablet-preorder-product-select"
                          className="block text-[11px] text-[var(--text-secondary)]"
                        >
                          Produk Premium
                        </label>
                        <select
                          id="tablet-preorder-product-select"
                          value={preOrderProductId}
                          onChange={(e) => setPreOrderProductId(e.target.value)}
                          className="w-full h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                        >
                          {preOrderSelectableProducts.map((prod) => (
                            <option
                              key={`tablet-po-${prod.product_id}`}
                              value={prod.product_id}
                            >
                              {formatCatalogDisplayTitle(prod)} (
                              {formatRupiah(prod.price_per_kg)}/kg · stok{' '}
                              {formatWeight(prod.available_stock_kg)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="col-span-3 space-y-1">
                        <label
                          htmlFor="tablet-preorder-qty-input"
                          className="block text-[11px] text-[var(--text-secondary)]"
                        >
                          Jumlah (kg)
                        </label>
                        <input
                          id="tablet-preorder-qty-input"
                          type="number"
                          min="0.01"
                          step="0.01"
                          inputMode="decimal"
                          value={preOrderQtyInput}
                          onChange={(e) => setPreOrderQtyInput(e.target.value)}
                          className="w-full h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                        />
                      </div>

                      <div className="col-span-3">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          fullWidth
                          onClick={handleAddPreOrderProduct}
                          className="h-9 rounded-lg text-xs font-semibold"
                        >
                          Tambah
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : null}
              </section>

              {/* Kartu 2: Data penerima */}
              <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Data penerima
                </h2>

                {/* Baris 1: 2 kolom */}
                <div className="grid grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="tablet-recipient-name"
                      className="block text-xs text-[var(--text-secondary)]"
                    >
                      Nama penerima
                    </label>
                    <input
                      id="tablet-recipient-name"
                      type="text"
                      required
                      placeholder="Pak Made Santosa"
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="tablet-recipient-phone"
                      className="block text-xs text-[var(--text-secondary)]"
                    >
                      Nomor HP penerima
                    </label>
                    <input
                      id="tablet-recipient-phone"
                      type="tel"
                      required
                      placeholder="0812-xxxx-xxxx"
                      value={recipientPhone}
                      aria-invalid={Boolean(
                        phoneTouched && recipientPhoneError
                      )}
                      onChange={(e) => {
                        setPhoneTouched(true)
                        setRecipientPhone(e.target.value)
                      }}
                      onBlur={() => setPhoneTouched(true)}
                      className={[
                        'w-full h-11 rounded-xl border bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]',
                        phoneTouched && recipientPhoneError
                          ? 'border-[var(--border-warning)]'
                          : 'border-[var(--border-default)]',
                      ].join(' ')}
                    />
                    {phoneTouched && recipientPhoneError ? (
                      <p
                        role="alert"
                        className="text-[11px] leading-snug text-[var(--text-primary)] font-medium"
                      >
                        {recipientPhoneError}
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* Baris 2: Lokasi pengiriman */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="tablet-delivery-location"
                    className="block text-xs text-[var(--text-secondary)]"
                  >
                    Lokasi pengiriman
                  </label>
                  <select
                    id="tablet-delivery-location"
                    required
                    disabled={loadingInit || locations.length === 0}
                    value={deliveryLocationId}
                    onChange={handleLocationChange}
                    className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)] disabled:opacity-50"
                  >
                    {locations.map((loc) => (
                      <option
                        key={`tablet-loc-${loc.location_id}`}
                        value={loc.location_id}
                      >
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Baris 3: Tanggal kirim */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="tablet-checkout-delivery-date"
                    className="block text-xs text-[var(--text-secondary)]"
                  >
                    {isPreOrder ? 'Tanggal kirim yang diminta' : 'Tanggal kirim'}
                  </label>
                  <input
                    id="tablet-checkout-delivery-date"
                    type="date"
                    required
                    min={todayStr || undefined}
                    value={selectedDeliveryDate}
                    onChange={(e) => setSelectedDeliveryDate(e.target.value)}
                    className="w-full h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                  />
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    {isPreOrder
                      ? 'Jadwal akhir ditentukan setelah negosiasi.'
                      : 'Tanggal kirim mengikuti lead time kategori produk; tanggal yang terlalu dekat ditolak dengan penjelasan.'}
                  </p>
                </div>
              </section>
            </div>

            {/* Kolom Kanan (5/12): Ringkasan, Simulasi, Pratinjau WA (PRE_ORDER), 2 Tombol */}
            <div className="col-span-5 space-y-4">
              {/* Kartu Ringkasan */}
              <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Ringkasan
                </h2>

                {mobileSelectedSubtotals.length === 0 ? (
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Belum ada item dipilih</span>
                    <span className="tabular-nums">Rp0</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {mobileSelectedSubtotals.map((item) => (
                      <div
                        key={`tablet-co-sum-${item.catalog_key}`}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-[var(--text-secondary)] truncate">
                          Subtotal {formatWeight(item.qty_kg)}{' '}
                          {formatShortProductLabel(item)}
                        </span>
                        <span className="font-medium text-[var(--text-primary)] tabular-nums shrink-0">
                          {formatRupiah(item.subtotal)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-3 rounded-xl bg-[var(--bg-subtle)] px-4 py-3.5 flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[var(--text-primary)]">
                    {isPreOrder ? 'Perkiraan' : 'Total'}
                  </span>
                  <span className="text-xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                    {formatRupiah(mobileSelectedGrandTotal)}
                  </span>
                </div>
              </section>

              {/* Banner Simulasi Monokrom */}
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3.5 space-y-2">
                <div className="flex justify-center">
                  <Badge
                    variant="outline"
                    uppercase
                    className="text-[10px] text-[var(--text-primary)]"
                  >
                    PEMBAYARAN DISIMULASIKAN
                  </Badge>
                </div>
                <p className="text-xs leading-snug text-[var(--text-primary)]">
                  Tidak ada transaksi uang sungguhan. Ini prototipe untuk
                  demonstrasi.
                </p>
              </div>

              {/* Khusus PRE_ORDER: Kartu Pratinjau Pesan WhatsApp */}
              {isPreOrder ? (
                <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    Pratinjau pesan WhatsApp
                  </h2>
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 text-xs leading-relaxed text-[var(--text-primary)]">
                    {mobileWhatsappPreviewText}
                  </div>
                </section>
              ) : null}

              {/* 2 Tombol Lebar Penuh Bertumpuk */}
              <div className="space-y-2.5">
                <Button
                  type="submit"
                  variant="primary"
                  fullWidth
                  loading={submitting}
                  disabled={loadingInit || mobileSelectedItems.length === 0}
                  className="rounded-xl py-3 text-sm font-semibold"
                >
                  {isPreOrder ? 'Kirim Pengajuan' : 'Buat Pesanan'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  fullWidth
                  onClick={handleMobileCheckoutBack}
                  className="rounded-xl py-3 text-sm font-semibold"
                >
                  Kembali
                </Button>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* ==================== TAMPILAN DESKTOP (>= lg) — IDENTIK ==================== */}
      <form
        onSubmit={(event) => handleSubmitOrder(event, cartItems, false)}
        className="hidden lg:block space-y-6"
      >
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
                            min="0.01"
                            step="0.01"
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
                      min="0.01"
                      step="0.01"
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
                  aria-invalid={Boolean(phoneTouched && recipientPhoneError)}
                  onChange={(e) => {
                    setPhoneTouched(true)
                    setRecipientPhone(e.target.value)
                  }}
                  onBlur={() => setPhoneTouched(true)}
                  className={[
                    'w-full rounded-[var(--radius-md)] border bg-[var(--bg-surface)] px-3 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]',
                    phoneTouched && recipientPhoneError
                      ? 'border-[var(--border-warning)]'
                      : 'border-[var(--border-default)]',
                  ].join(' ')}
                />
                {phoneTouched && recipientPhoneError ? (
                  <p
                    role="alert"
                    className="text-[11px] leading-snug text-[var(--text-primary)] font-medium"
                  >
                    {recipientPhoneError}
                  </p>
                ) : null}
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
    </>
  )
}
