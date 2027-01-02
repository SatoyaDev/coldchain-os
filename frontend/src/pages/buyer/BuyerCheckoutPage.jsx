import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  Loader2,
  Minus,
  Plus,
} from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { useCart } from '../../context/CartContext'
import { useInbox } from '../../context/InboxContext'
import { useSuccessToast } from '../../context/SuccessToastContext'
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
import SimulatedPaymentBar from '../../components/buyer/SimulatedPaymentBar'
import BerrySlateDatePicker from '../../components/ui/BerrySlateDatePicker'
import FadeUp from '../../components/ui/FadeUp'
import {
  DEFAULT_LOCATION_CONTACTS,
  formatCatalogDisplayTitle,
  formatMobileCatalogTitle,
  formatShortDayMonth,
  formatShortProductLabel,
  inferBuyerType,
  roundKgValue,
} from '../../components/buyer/buyerHelpers'
import { getCatalogProductImage } from '../../components/buyer/catalogImages'

const BUYER_TYPE_LABELS = {
  DAPUR_MBG: 'Dapur MBG',
  HOTEL_RITEL: 'Hotel / Ritel',
  KAFE_BAKERY: 'Kafe / Bakery',
  LAINNYA: 'Lainnya',
}

/**
 * Menggabungkan item dengan product_id yang sama agar payload POST /api/orders
 * tidak pernah mengirim duplikat product_id (anti-400).
 */
function aggregateOrderItems(items) {
  const byProductId = new Map()
  ;(items || []).forEach((item) => {
    const productId = item?.product_id || item?.catalog_key
    const qty = roundWeight(item?.qty_kg)
    if (!productId || qty <= 0) {
      return
    }
    const prevQty = byProductId.get(productId) || 0
    byProductId.set(productId, roundWeight(prevQty + qty))
  })
  return Array.from(byProductId.entries()).map(([product_id, qty_kg]) => ({
    product_id,
    qty_kg,
  }))
}

const PRE_ORDER_STEP_KG = 5

/**
 * Menghitung jumlah awal Pre-Order (> stok tersedia) dalam kelipatan 5 kg
 * (mis. stok 25 kg -> 30 kg sesuai desain Figma 2036:6906 & 2157:324).
 */
function getDefaultPreOrderQty(availableStockKg) {
  const avail = Math.max(0, Number(availableStockKg || 0))
  return roundKgValue(Math.max(PRE_ORDER_STEP_KG, Math.floor(avail / PRE_ORDER_STEP_KG) * PRE_ORDER_STEP_KG + PRE_ORDER_STEP_KG))
}

function buildPreOrderItemFromCatalog(product, qtyKg) {
  const productKey = product.product_id || product.catalog_key
  return {
    catalog_key: productKey,
    product_id: productKey,
    category_code: product.category_code || '',
    category: 'PREMIUM',
    grade: product.grade || 'A',
    title: product.title || 'Stroberi Bedugul',
    price_per_kg: Number(product.price_per_kg || 0),
    qty_kg: roundKgValue(qtyKg),
    available_kg: Number(
      product.available_stock_kg ?? product.available_kg ?? 0
    ),
    min_lead_time_days: Number(product.min_lead_time_days ?? 2),
  }
}

/**
 * Halaman Checkout Pembeli (REGULER & PRE_ORDER) bertema Berry Slate.
 * Disinkronkan dengan frame Figma 2036:6784 / 2157:235 (Checkout Reguler)
 * dan revisi Nana 2036:6906 / 2157:324 (Checkout Pre-Order radio Grade A/B + stepper).
 */
export default function BuyerCheckoutPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const {
    buyerProfile,
    setBuyerProfile,
    refreshTrigger,
    triggerRefresh,
    showToast,
    handleApiError,
  } = useAppData()
  const { showSuccessToast } = useSuccessToast()
  const { pushActivity } = useInbox()
  const {
    selectedCartItems,
    selectedDeliveryDate,
    setSelectedDeliveryDate,
    syncCatalogPricesAndStock,
    clearSelectedItems,
  } = useCart()

  const isPreOrder =
    String(searchParams.get('mode') || '').toUpperCase() === 'PRE_ORDER'
  const isLegacyCartView =
    String(searchParams.get('view') || '').toLowerCase() === 'cart'
  const cameFromCart =
    String(searchParams.get('from') || '').toLowerCase() === 'cart'
  const prefillProductParam = searchParams.get('product') || ''

  // Alihkan tautan lama ?view=cart ke halaman khusus Keranjang Saya
  useEffect(() => {
    if (isLegacyCartView) {
      navigate('/pembeli/keranjang', { replace: true })
    }
  }, [isLegacyCartView, navigate])

  const [todayStr, setTodayStr] = useState('')
  const [locations, setLocations] = useState([])
  const [catalogProducts, setCatalogProducts] = useState([])
  const [loadingInit, setLoadingInit] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  // State pilihan produk & jumlah khusus mode PRE_ORDER (radio Premium Grade A / Grade B)
  const [selectedPreOrderProductId, setSelectedPreOrderProductId] =
    useState(prefillProductParam || 'CAT-PREM-A')
  const [preOrderQtyKg, setPreOrderQtyKg] = useState(30)
  const preOrderSeededRef = useRef(false)
  const dateManuallyPickedRef = useRef(false)
  const selectedCartItemsRef = useRef(selectedCartItems)
  useEffect(() => {
    selectedCartItemsRef.current = selectedCartItems
  }, [selectedCartItems])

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

        if (isPreOrder && !preOrderSeededRef.current) {
          const premiumList = catalogList
            .filter((p) => p.preorder_allowed ?? p.tier === 'PREMIUM')
            .sort((a, b) =>
              String(a.grade || a.product_id).localeCompare(
                String(b.grade || b.product_id)
              )
            )
          const cartOverStockPremium = cameFromCart
            ? selectedCartItemsRef.current.find((item) => {
                const isPrem =
                  (item.category || '').toUpperCase() === 'PREMIUM'
                if (!isPrem) {
                  return false
                }
                const match = premiumList.find(
                  (p) => p.product_id === (item.product_id || item.catalog_key)
                )
                const avail = Number(
                  match?.available_stock_kg ?? item.available_kg ?? 0
                )
                return Number(item.qty_kg) > avail
              })
            : null

          const preferredId =
            cartOverStockPremium?.product_id ||
            cartOverStockPremium?.catalog_key ||
            prefillProductParam
          const preferred =
            premiumList.find((p) => p.product_id === preferredId) ||
            premiumList[0]

          if (preferred) {
            preOrderSeededRef.current = true
            const avail = Number(preferred.available_stock_kg || 0)
            const defaultPreOrderKg = getDefaultPreOrderQty(avail)
            const initialQty =
              cartOverStockPremium &&
              Number(cartOverStockPremium.qty_kg) > avail
                ? roundKgValue(cartOverStockPremium.qty_kg)
                : defaultPreOrderKg
            setSelectedPreOrderProductId(preferred.product_id)
            setPreOrderQtyKg(initialQty)
          }
        }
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
    isPreOrder,
    cameFromCart,
    prefillProductParam,
    syncCatalogPricesAndStock,
    handleApiError,
  ])

  const catalogById = useMemo(() => {
    const map = new Map()
    catalogProducts.forEach((p) => {
      map.set(p.product_id, p)
    })
    return map
  }, [catalogProducts])

  // Produk Premium untuk pengajuan Pre-Order (BR-16), diurutkan Grade A lalu Grade B
  const preOrderSelectableProducts = useMemo(
    () =>
      catalogProducts
        .filter((p) => p.preorder_allowed ?? p.tier === 'PREMIUM')
        .sort((a, b) =>
          String(a.grade || a.product_id).localeCompare(
            String(b.grade || b.product_id)
          )
        ),
    [catalogProducts]
  )

  const selectedPreOrderProduct = useMemo(
    () =>
      preOrderSelectableProducts.find(
        (p) => p.product_id === selectedPreOrderProductId
      ) ||
      preOrderSelectableProducts[0] ||
      null,
    [preOrderSelectableProducts, selectedPreOrderProductId]
  )

  const selectedPreOrderAvailStock = Number(
    selectedPreOrderProduct?.available_stock_kg ?? 0
  )

  const activeItems = useMemo(() => {
    if (!isPreOrder) {
      return selectedCartItems
    }
    if (!selectedPreOrderProduct) {
      return []
    }
    return [
      buildPreOrderItemFromCatalog(selectedPreOrderProduct, preOrderQtyKg),
    ]
  }, [isPreOrder, selectedCartItems, selectedPreOrderProduct, preOrderQtyKg])

  // Lead time terpanjang dari item aktif untuk kalender & validasi (BR-17)
  const maxLeadDays = useMemo(() => {
    if (isPreOrder) {
      return 0
    }
    return activeItems.reduce((maxDays, item) => {
      const latest = catalogById.get(item.product_id || item.catalog_key)
      const lead = Number(
        latest?.min_lead_time_days ??
          ((item.category || '').toUpperCase() === 'PREMIUM' ? 2 : 0)
      )
      return Math.max(maxDays, lead)
    }, 0)
  }, [activeItems, catalogById, isPreOrder])

  const recommendedMinDate = useMemo(() => {
    if (!todayStr) {
      return ''
    }
    if (isPreOrder) {
      return todayStr
    }
    return addDaysWita(todayStr, maxLeadDays)
  }, [todayStr, isPreOrder, maxLeadDays])

  // Sinkronkan tanggal kirim otomatis terhadap lead time terbesar di keranjang (BR-17)
  useEffect(() => {
    if (!todayStr) {
      return
    }
    if (isPreOrder) {
      if (!selectedDeliveryDate || selectedDeliveryDate < todayStr) {
        setSelectedDeliveryDate(addDaysWita(todayStr, 2))
      }
      return
    }

    const minAllowed = addDaysWita(todayStr, maxLeadDays)
    if (!selectedDeliveryDate || selectedDeliveryDate < minAllowed) {
      setSelectedDeliveryDate(minAllowed)
      return
    }
    // Jika seluruh item adalah Flash Sale (H+0) dan pengguna belum mengubah tanggal di Checkout,
    // arahkan ke H+0 agar dapat dikirim hari ini sesuai BR-17
    if (
      !dateManuallyPickedRef.current &&
      activeItems.length > 0 &&
      maxLeadDays === 0 &&
      selectedDeliveryDate === addDaysWita(todayStr, 2)
    ) {
      setSelectedDeliveryDate(todayStr)
    }
  }, [
    todayStr,
    isPreOrder,
    maxLeadDays,
    activeItems.length,
    selectedDeliveryDate,
    setSelectedDeliveryDate,
  ])

  const selectedLocation = useMemo(
    () =>
      locations.find((loc) => loc.location_id === deliveryLocationId) || null,
    [locations, deliveryLocationId]
  )

  const buyerTypeDisplay = useMemo(() => {
    if (!selectedLocation) {
      return '-'
    }
    const code = inferBuyerType(selectedLocation)
    return BUYER_TYPE_LABELS[code] || 'Lainnya'
  }, [selectedLocation])

  const calendarFooterHint = useMemo(() => {
    if (isPreOrder) {
      return 'Tanggal final disepakati saat negosiasi'
    }
    if (maxLeadDays > 0 && recommendedMinDate) {
      return `Paling cepat ${formatShortDayMonth(recommendedMinDate)} (H+${maxLeadDays})`
    }
    return 'Bisa dikirim hari ini (H+0)'
  }, [isPreOrder, maxLeadDays, recommendedMinDate])

  const itemSubtotals = useMemo(
    () =>
      activeItems.map((item) => ({
        ...item,
        subtotal: roundHalfUp(Number(item.qty_kg) * Number(item.price_per_kg)),
      })),
    [activeItems]
  )

  const grandTotal = useMemo(
    () => itemSubtotals.reduce((sum, item) => sum + item.subtotal, 0),
    [itemSubtotals]
  )

  // Validasi real-time untuk ditampilkan di UI sebelum submit (anti-400)
  const checkoutValidationError = useMemo(() => {
    if (activeItems.length === 0) {
      return null
    }
    if (isPreOrder) {
      const hasFlashSale = activeItems.some(
        (item) => (item.category || '').toUpperCase() === 'FLASH_SALE'
      )
      if (hasFlashSale) {
        return 'Pre-Order hanya mengizinkan produk Premium. Hapus item Flash Sale dari daftar pengajuan.'
      }
      const exceedsStock = activeItems.some((item) => {
        const latestProd = catalogById.get(item.product_id || item.catalog_key)
        const avail = Number(
          latestProd?.available_stock_kg ?? item.available_kg ?? 0
        )
        return Number(item.qty_kg) > avail
      })
      if (!exceedsStock && catalogProducts.length > 0) {
        return 'Jumlah pengajuan masih dapat dipenuhi stok katalog saat ini. Naikkan jumlah melebihi stok tersedia untuk mengajukan Pre-Order, atau pesan melalui Keranjang Saya.'
      }
      return null
    }

    const overStockFlash = activeItems.find((item) => {
      if ((item.category || '').toUpperCase() !== 'FLASH_SALE') {
        return false
      }
      const latestProd = catalogById.get(item.product_id || item.catalog_key)
      const avail = Number(
        latestProd?.available_stock_kg ?? item.available_kg ?? 0
      )
      return Number(item.qty_kg) > avail
    })
    if (overStockFlash) {
      const latestProd = catalogById.get(
        overStockFlash.product_id || overStockFlash.catalog_key
      )
      const avail = Number(
        latestProd?.available_stock_kg ?? overStockFlash.available_kg ?? 0
      )
      return `Jumlah ${formatCatalogDisplayTitle(
        overStockFlash
      )} melebihi stok Flash Sale tersedia (${formatWeight(
        avail
      )}). Sesuaikan jumlah di Keranjang Saya.`
    }

    const overStockPremium = activeItems.find((item) => {
      if ((item.category || '').toUpperCase() !== 'PREMIUM') {
        return false
      }
      const latestProd = catalogById.get(item.product_id || item.catalog_key)
      const avail = Number(
        latestProd?.available_stock_kg ?? item.available_kg ?? 0
      )
      return Number(item.qty_kg) > avail
    })
    if (overStockPremium) {
      const latestProd = catalogById.get(
        overStockPremium.product_id || overStockPremium.catalog_key
      )
      const avail = Number(
        latestProd?.available_stock_kg ?? overStockPremium.available_kg ?? 0
      )
      return `Stok ${formatCatalogDisplayTitle(
        overStockPremium
      )} saat ini hanya ${formatWeight(
        avail
      )}. Kembali ke Keranjang Saya untuk menyesuaikan jumlah atau lanjutkan sebagai Pre-Order (khusus Premium).`
    }

    if (
      recommendedMinDate &&
      selectedDeliveryDate &&
      selectedDeliveryDate < recommendedMinDate
    ) {
      return `Tanggal kirim minimal ${formatShortDayMonth(
        recommendedMinDate
      )} (H+${maxLeadDays}) mengikuti lead time terbesar item di keranjang.`
    }

    return null
  }, [
    activeItems,
    isPreOrder,
    catalogById,
    catalogProducts.length,
    recommendedMinDate,
    selectedDeliveryDate,
    maxLeadDays,
  ])

  const handleDateChange = (nextDate) => {
    dateManuallyPickedRef.current = true
    setSelectedDeliveryDate(nextDate)
  }

  const handleLocationChange = (event) => {
    const nextLocId = event.target.value
    const prevPreset = DEFAULT_LOCATION_CONTACTS[deliveryLocationId]
    const nextPreset = DEFAULT_LOCATION_CONTACTS[nextLocId]
    setDeliveryLocationId(nextLocId)

    if (nextPreset) {
      if (
        !recipientName.trim() ||
        recipientName === prevPreset?.recipient_name
      ) {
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

  const handleSelectPreOrderProduct = (product) => {
    if (!product) {
      return
    }
    const nextAvail = Number(product.available_stock_kg ?? 0)
    setSelectedPreOrderProductId(product.product_id)
    setPreOrderQtyKg((prevQty) => {
      const current = Number(prevQty || 0)
      if (current > nextAvail) {
        return roundKgValue(current)
      }
      return getDefaultPreOrderQty(nextAvail)
    })
  }

  const handleStepPreOrderQty = (deltaKg) => {
    setPreOrderQtyKg((prevQty) => {
      const next = roundKgValue(Number(prevQty || 0) + deltaKg)
      if (next <= selectedPreOrderAvailStock) {
        return prevQty
      }
      return next
    })
  }

  const canDecrementPreOrderQty =
    roundKgValue(Number(preOrderQtyKg || 0) - PRE_ORDER_STEP_KG) >
    selectedPreOrderAvailStock

  const handleSubmitOrder = async (event) => {
    event.preventDefault()

    if (activeItems.length === 0) {
      showToast(
        isPreOrder
          ? 'Tambahkan minimal satu produk Premium untuk pengajuan Pre-Order.'
          : 'Belum ada item yang dipilih. Buka Keranjang Saya terlebih dahulu.',
        'error'
      )
      return
    }

    if (checkoutValidationError) {
      showToast(checkoutValidationError, 'error', 6500)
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

    const deduplicatedItems = aggregateOrderItems(activeItems)
    if (deduplicatedItems.length === 0) {
      showToast('Tidak ada item valid untuk dikirim.', 'error')
      return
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
        items: deduplicatedItems,
      }

      const createdOrder = await createOrder(payload)

      setBuyerProfile({
        buyer_name: selectedLocation.name,
        recipient_phone: recipientPhone.trim(),
      })

      if (!isPreOrder || cameFromCart) {
        clearSelectedItems(activeItems.map((item) => item.catalog_key))
      }

      await triggerRefresh()

      const orderSummaryDetails = []
      if (createdOrder?.order_id) {
        orderSummaryDetails.push({
          label: isPreOrder ? 'Kode pengajuan' : 'Kode pesanan',
          value: createdOrder.order_id,
          mono: true,
        })
      }
      orderSummaryDetails.push({
        label: 'Tujuan kirim',
        value: selectedLocation.name,
        divider: orderSummaryDetails.length > 0,
      })
      orderSummaryDetails.push({
        label: isPreOrder ? 'Perkiraan total' : 'Total tagihan',
        value: formatRupiah(grandTotal),
        mono: true,
      })

      navigate('/pembeli/pesanan')
      showSuccessToast({
        title: isPreOrder
          ? 'Pengajuan Pre-Order Terkirim'
          : 'Pesanan Berhasil Dibuat',
        description: isPreOrder
          ? 'Pengelola hub akan segera menghubungi Anda lewat WhatsApp untuk menyepakati harga dan jadwal kirim.'
          : 'Pesanan Anda telah diterima dan sedang diproses oleh pengelola hub.',
        details: orderSummaryDetails,
        dismissLabel: 'Oke',
      })
      pushActivity({
        role: 'buyer',
        type: isPreOrder ? 'warning' : 'success',
        categoryLabel: isPreOrder ? 'Pre-Order' : 'Pesanan Baru',
        title: isPreOrder
          ? `Pengajuan pre-order ${createdOrder?.order_id || ''} terkirim`.trim()
          : `Pesanan ${createdOrder?.order_id || ''} berhasil dibuat`.trim(),
        message: `${selectedLocation.name} · ${isPreOrder ? 'perkiraan' : 'total'} ${formatRupiah(grandTotal)}.`,
        route: '/pembeli/pesanan',
      })
    } catch (error) {
      handleApiError(error, 'Gagal memproses pesanan.')
    } finally {
      setSubmitting(false)
    }
  }

  const submitButtonLabel = submitting
    ? isPreOrder
      ? 'Mengirim pengajuan...'
      : 'Memproses pesanan...'
    : isPreOrder
      ? 'Kirim Pengajuan'
      : 'Buat Pesanan'

  return (
    <>
      <form
        onSubmit={handleSubmitOrder}
        className="space-y-[14px] md:space-y-5"
      >
        {/* Header & Breadcrumb (tampil di mobile & desktop sesuai Figma 2157:235 & 2157:324) */}
        <FadeUp>
        <header className="space-y-2 md:space-y-1">
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-1.5 text-[12px] md:text-[13px] leading-normal md:leading-[19px]"
          >
            <Link
              to="/pembeli/keranjang"
              className={
                isPreOrder
                  ? 'text-[#44474B] hover:text-[#141A21] hover:underline'
                  : 'md:font-semibold text-[#44474B] hover:text-[#141A21] hover:underline'
              }
            >
              Keranjang
            </Link>
            <span aria-hidden="true" className="text-[#44474B]">
              ›
            </span>
            <span className="text-[#44474B] md:font-medium md:text-[#141A21]">
              <span className="md:hidden">Check Out</span>
              <span className="hidden md:inline">
                {isPreOrder ? 'Checkout' : 'Check Out'}
              </span>
            </span>
          </nav>

          <h1 className="font-display font-semibold text-[26px] md:text-[34px] leading-tight md:leading-[40px] tracking-[-0.015em] md:tracking-[-0.5px] text-[#141A21]">
            {isPreOrder
              ? 'Pre-Order: Ajukan ke Pengelola'
              : 'Checkout Pesanan'}
          </h1>
        </header>
        </FadeUp>

        <FadeUp delay={60}>
        <div className="space-y-[14px] md:space-y-4">
          {/* Sub-judul Item pesanan di atas grid 2 kolom (sesuai Figma 2036:6784 & 2036:6906) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[16px] md:text-[18px] font-semibold leading-[22px] text-[#141A21]">
              Item pesanan
            </h2>
          </div>

          {checkoutValidationError ? (
            <div
              role="alert"
              className="rounded-[12px] border border-[#AE2D3F]/35 bg-[#FDF2F4] px-4 py-3 flex items-start gap-2.5 text-[13px] leading-[19px] text-[#AE2D3F]"
            >
              <AlertCircle
                aria-hidden="true"
                className="w-4 h-4 mt-0.5 shrink-0"
              />
              <span className="font-medium">{checkoutValidationError}</span>
            </div>
          ) : null}

          {/* Grid 2 Kolom (7/12 kiri, 5/12 kanan di desktop; 1 kolom stack di mobile & tablet) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-[14px] md:gap-4 lg:gap-6 items-start">
            {/* Kolom Kiri: Kartu Item Pesanan + Kartu Data Penerima */}
            <div className="lg:col-span-7 space-y-[14px] md:space-y-4">
              {isPreOrder ? (
                /* Kartu Item Pesanan Mode PRE_ORDER (revisi Figma 2036:6954 & 2157:351) */
                <section className="rounded-[12px] border border-[#D8DCE2] bg-white p-4 md:p-6 space-y-2.5 md:space-y-4">
                  {/* Label + 2 Kartu Radio Pilihan Grade A & Grade B */}
                  <div className="space-y-1.5 md:space-y-2">
                    <p className="text-[12px] font-normal md:font-medium leading-[16px] tracking-[0.1px] text-[#44474B]">
                      Pilih produk
                    </p>

                    {preOrderSelectableProducts.length === 0 ? (
                      <div className="grid grid-cols-2 gap-2 md:gap-3 animate-pulse">
                        <div className="h-[58px] rounded-[8px] bg-[#EFF1F4]" />
                        <div className="h-[58px] rounded-[8px] bg-[#EFF1F4]" />
                      </div>
                    ) : (
                      <div
                        role="radiogroup"
                        aria-label="Pilih produk Premium"
                        className="grid grid-cols-2 gap-2 md:gap-3"
                      >
                        {preOrderSelectableProducts.map((prod) => {
                          const isSelected =
                            selectedPreOrderProduct?.product_id ===
                            prod.product_id
                          return (
                            <button
                              key={prod.product_id}
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              onClick={() => handleSelectPreOrderProduct(prod)}
                              className={[
                                'flex items-center gap-2 md:gap-2.5 rounded-[8px] border p-2.5 md:px-[14px] md:py-[10px] text-left transition-colors',
                                isSelected
                                  ? 'border-[#004E5E] bg-[#E4F0F4]'
                                  : 'border-[#D8DCE2] bg-white hover:border-[#94A3B8]',
                              ].join(' ')}
                            >
                              <span
                                aria-hidden="true"
                                className={[
                                  'inline-flex h-4 w-4 rounded-full shrink-0 transition-colors',
                                  isSelected
                                    ? 'border-[5px] border-[#004E5E] bg-white'
                                    : 'border-[1.5px] border-[#CBD5E1] bg-white',
                                ].join(' ')}
                              />
                              <span className="min-w-0 flex flex-col gap-0.5">
                                <span className="text-[13px] font-semibold leading-snug md:leading-[22px] text-[#141A21] truncate">
                                  {formatMobileCatalogTitle(prod)}
                                </span>
                                <span className="text-[12px] font-normal leading-snug md:leading-[19px] text-[#44474B] tabular-nums">
                                  {formatRupiah(prod.price_per_kg)} / kg
                                </span>
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {/* Baris Produk Terpilih + Stepper Jumlah */}
                  {selectedPreOrderProduct ? (
                    <>
                      <div className="flex items-center justify-between gap-2.5 md:gap-4 pt-0 md:pt-1">
                        <div className="flex items-center gap-2.5 md:gap-4 min-w-0 flex-1">
                          <div className="w-[44px] h-[44px] md:w-[56px] md:h-[56px] rounded-[8px] md:rounded-[12px] overflow-hidden bg-[#E6E9EE] shrink-0">
                            <img
                              src={getCatalogProductImage(
                                selectedPreOrderProduct
                              )}
                              alt={formatCatalogDisplayTitle(
                                selectedPreOrderProduct
                              )}
                              className="w-full h-full object-cover"
                            />
                          </div>

                          <div className="min-w-0 space-y-0.5">
                            <p className="text-[13px] md:text-[15px] font-semibold leading-snug md:leading-[22px] text-[#141A21] truncate">
                              <span className="md:hidden">
                                {formatMobileCatalogTitle(
                                  selectedPreOrderProduct
                                )}
                              </span>
                              <span className="hidden md:inline">
                                {formatCatalogDisplayTitle(
                                  selectedPreOrderProduct
                                )}
                              </span>
                            </p>
                            <p className="text-[12px] md:text-[13px] leading-snug md:leading-[19px] text-[#44474B] tabular-nums">
                              {formatRupiah(
                                selectedPreOrderProduct.price_per_kg
                              )}{' '}
                              / kg
                            </p>
                          </div>
                        </div>

                        <div className="inline-flex items-center gap-1 md:gap-2 rounded-[8px] border border-[#D8DCE2] bg-[#F5F6F8] md:bg-[#EFF1F4] p-1 md:px-[9px] md:py-[5px] shrink-0">
                          <button
                            type="button"
                            disabled={!canDecrementPreOrderQty}
                            onClick={() =>
                              handleStepPreOrderQty(-PRE_ORDER_STEP_KG)
                            }
                            aria-label={`Kurangi jumlah ${formatCatalogDisplayTitle(
                              selectedPreOrderProduct
                            )}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#141A21] hover:bg-white transition-colors disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>

                          <div className="inline-flex items-center justify-center min-w-[48px]">
                            <input
                              type="number"
                              min={Math.max(
                                1,
                                Math.floor(selectedPreOrderAvailStock) + 1
                              )}
                              step="0.01"
                              inputMode="decimal"
                              aria-label={`Jumlah kg ${formatCatalogDisplayTitle(
                                selectedPreOrderProduct
                              )}`}
                              value={preOrderQtyKg}
                              onChange={(e) => {
                                const parsed = roundKgValue(e.target.value)
                                if (parsed > 0) {
                                  setPreOrderQtyKg(parsed)
                                }
                              }}
                              className="w-10 bg-transparent text-center font-mono text-[13px] font-medium md:font-semibold text-[#141A21] focus:outline-none tabular-nums"
                            />
                            <span className="font-mono text-[13px] font-medium md:font-semibold text-[#141A21]">
                              kg
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              handleStepPreOrderQty(PRE_ORDER_STEP_KG)
                            }
                            aria-label={`Tambah jumlah ${formatCatalogDisplayTitle(
                              selectedPreOrderProduct
                            )}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#141A21] hover:bg-white transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <p className="text-[12px] md:text-[13px] leading-snug md:leading-[19px] text-[#44474B]">
                        Stok {formatWeight(selectedPreOrderAvailStock)}{' '}
                        tersedia. Pre-order untuk jumlah di atas stok.
                      </p>
                    </>
                  ) : null}
                </section>
              ) : activeItems.length === 0 ? (
                <section className="rounded-[12px] border border-[#D8DCE2] bg-white p-6 text-center space-y-3">
                  <p className="text-sm text-[#44474B]">
                    Belum ada produk dipilih dari Keranjang Saya.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <Link
                      to="/pembeli/keranjang"
                      className="inline-flex items-center justify-center rounded-[8px] border border-[#D8DCE2] bg-white hover:bg-[#EFF1F4] h-[38px] px-4 text-xs font-semibold text-[#141A21] transition-colors"
                    >
                      Buka Keranjang Saya
                    </Link>
                    <Link
                      to="/pembeli/katalog"
                      className="inline-flex items-center justify-center rounded-[8px] bg-[#AE2D3F] hover:bg-[#932333] h-[38px] px-4 text-xs font-semibold text-white transition-colors"
                    >
                      Kembali ke E-Katalog
                    </Link>
                  </div>
                </section>
              ) : (
                <div className="rounded-[12px] border border-[#D8DCE2] bg-white p-4 space-y-2.5 md:rounded-none md:border-0 md:bg-transparent md:p-0 md:space-y-4">
                  {activeItems.map((item) => {
                    const displayTitle = formatCatalogDisplayTitle(item)
                    const mobileTitle = formatMobileCatalogTitle(item)
                    const productImage = getCatalogProductImage(item)

                    return (
                      <section
                        key={item.catalog_key}
                        className="flex items-center justify-between gap-2.5 md:rounded-[12px] md:border md:border-[#D8DCE2] md:bg-white md:p-6 md:gap-4"
                      >
                        <div className="flex items-center gap-2.5 md:gap-4 min-w-0 flex-1">
                          <div className="w-[44px] h-[44px] md:w-[56px] md:h-[56px] rounded-[8px] md:rounded-[12px] overflow-hidden bg-[#E6E9EE] shrink-0">
                            <img
                              src={productImage}
                              alt={displayTitle}
                              className="w-full h-full object-cover"
                            />
                          </div>

                          <div className="min-w-0 space-y-0.5">
                            <p className="text-[13px] md:text-[15px] font-semibold leading-snug md:leading-[22px] text-[#141A21] truncate">
                              <span className="md:hidden">{mobileTitle}</span>
                              <span className="hidden md:inline">
                                {displayTitle}
                              </span>
                            </p>
                            <p className="text-[12px] md:text-[13px] leading-snug md:leading-[19px] text-[#44474B] tabular-nums">
                              {formatRupiah(item.price_per_kg)} / kg
                            </p>
                          </div>
                        </div>

                        <span className="text-[13px] md:text-[15px] font-semibold leading-snug md:leading-[22px] text-[#141A21] tabular-nums shrink-0">
                          {formatWeight(item.qty_kg)}
                        </span>
                      </section>
                    )
                  })}
                </div>
              )}

              {/* Kartu Data penerima (Grid 2 kolom di >= sm, 1 kolom di mobile) */}
              <section className="rounded-[12px] border border-[#D8DCE2] bg-white p-4 md:p-6 space-y-2.5 md:space-y-4">
                <h2 className="text-[15px] font-semibold leading-[22px] text-[#141A21]">
                  Data penerima
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 md:gap-4">
                  {/* Nama usaha / pembeli */}
                  <div className="space-y-1 md:space-y-1.5">
                    <label
                      htmlFor="buyer-business-name"
                      className="block text-[12px] font-normal md:font-medium leading-[16px] tracking-[0.1px] text-[#44474B]"
                    >
                      Nama usaha / pembeli
                    </label>
                    <input
                      id="buyer-business-name"
                      type="text"
                      readOnly
                      value={selectedLocation?.name || ''}
                      placeholder="Pilih lokasi pengiriman"
                      className="w-full h-11 rounded-[8px] border border-[#D8DCE2] bg-white px-3 md:px-3.5 text-[14px] text-[#141A21] focus:outline-none cursor-default"
                    />
                  </div>

                  {/* Jenis pembeli */}
                  <div className="space-y-1 md:space-y-1.5">
                    <label
                      htmlFor="buyer-business-type"
                      className="block text-[12px] font-normal md:font-medium leading-[16px] tracking-[0.1px] text-[#44474B]"
                    >
                      Jenis pembeli
                    </label>
                    <input
                      id="buyer-business-type"
                      type="text"
                      readOnly
                      value={buyerTypeDisplay}
                      className="w-full h-11 rounded-[8px] border border-[#D8DCE2] bg-white px-3 md:px-3.5 text-[14px] text-[#141A21] focus:outline-none cursor-default"
                    />
                  </div>

                  {/* Nama penerima */}
                  <div className="space-y-1 md:space-y-1.5">
                    <label
                      htmlFor="recipient-name"
                      className="block text-[12px] font-normal md:font-medium leading-[16px] tracking-[0.1px] text-[#44474B]"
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
                      className="w-full h-11 rounded-[8px] border border-[#D8DCE2] bg-white px-3 md:px-3.5 text-[14px] text-[#141A21] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#004E5E] transition-colors"
                    />
                  </div>

                  {/* Nomor HP penerima */}
                  <div className="space-y-1 md:space-y-1.5">
                    <label
                      htmlFor="recipient-phone"
                      className="block text-[12px] font-normal md:font-medium leading-[16px] tracking-[0.1px] text-[#44474B]"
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
                        'w-full h-11 rounded-[8px] border bg-white px-3 md:px-3.5 font-mono text-[14px] text-[#141A21] placeholder:text-[#94A3B8] focus:outline-none transition-colors',
                        phoneTouched && recipientPhoneError
                          ? 'border-[#AE2D3F] ring-1 ring-[#AE2D3F]/20 focus:border-[#AE2D3F]'
                          : 'border-[#D8DCE2] focus:border-[#004E5E]',
                      ].join(' ')}
                    />
                    {phoneTouched && recipientPhoneError ? (
                      <p
                        role="alert"
                        className="text-[11.5px] md:text-[12px] lg:text-[11.5px] leading-snug text-[#AE2D3F] font-medium"
                      >
                        {recipientPhoneError}
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* Lokasi pengiriman */}
                <div className="space-y-1 md:space-y-1.5">
                  <label
                    htmlFor="delivery-location"
                    className="block text-[12px] font-normal md:font-medium leading-[16px] tracking-[0.1px] text-[#44474B]"
                  >
                    Lokasi pengiriman
                  </label>
                  <select
                    id="delivery-location"
                    required
                    disabled={loadingInit || locations.length === 0}
                    value={deliveryLocationId}
                    onChange={handleLocationChange}
                    className="w-full h-11 rounded-[8px] border border-[#D8DCE2] bg-white px-3 md:px-3.5 text-[14px] text-[#141A21] focus:outline-none focus:border-[#004E5E] disabled:opacity-50 transition-colors"
                  >
                    {locations.map((loc) => (
                      <option key={loc.location_id} value={loc.location_id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Tanggal kirim / Tanggal kirim yang diminta */}
                <div className="space-y-1 md:space-y-1.5">
                  <label
                    htmlFor="checkout-delivery-date"
                    className="block text-[12px] font-normal md:font-medium leading-[16px] tracking-[0.1px] text-[#44474B]"
                  >
                    {isPreOrder
                      ? 'Tanggal kirim yang diminta'
                      : 'Tanggal kirim'}
                  </label>
                  <BerrySlateDatePicker
                    id="checkout-delivery-date"
                    value={selectedDeliveryDate}
                    minDate={todayStr}
                    recommendedMinDate={recommendedMinDate}
                    footerHint={calendarFooterHint}
                    popoverPosition="bottom-mobile"
                    triggerClassName="rounded-[8px]"
                    onChange={handleDateChange}
                  />
                  <p className="text-[12px] md:text-[13px] leading-[17px] md:leading-[19px] text-[#44474B]">
                    {isPreOrder
                      ? 'Jadwal akhir ditentukan setelah negosiasi.'
                      : 'Tanggal kirim mengikuti lead time kategori produk; tanggal yang terlalu dekat akan ditolak dengan penjelasan.'}
                  </p>
                </div>
              </section>
            </div>

            {/* Kolom Kanan: Ringkasan, Pembayaran Disimulasikan, Info Pre-Order, Aksi */}
            <div className="lg:col-span-5 space-y-[14px] md:space-y-4">
              {/* Kartu Ringkasan */}
              <section className="rounded-[12px] border border-[#D8DCE2] bg-white p-4 md:p-6 space-y-2.5 md:space-y-4">
                <h2 className="text-[15px] font-semibold leading-[22px] text-[#141A21]">
                  Ringkasan
                </h2>

                {itemSubtotals.length === 0 ? (
                  <div className="flex items-center justify-between text-[13px] md:text-[14px] text-[#44474B]">
                    <span>Belum ada item dipilih</span>
                    <span className="tabular-nums">Rp0</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {!isPreOrder ? (
                      <p className="hidden md:block text-[14px] leading-[21px] text-[#44474B]">
                        Subtotal
                      </p>
                    ) : null}
                    {itemSubtotals.map((item) => (
                      <div
                        key={item.catalog_key}
                        className="flex items-center justify-between gap-3 text-[13px] md:text-[14px] leading-snug md:leading-[21px]"
                      >
                        <span
                          className={
                            isPreOrder
                              ? 'text-[#44474B]'
                              : 'text-[#44474B] md:font-semibold'
                          }
                        >
                          {isPreOrder ? (
                            `Subtotal ${formatWeight(item.qty_kg)} ${formatShortProductLabel(item)}`
                          ) : (
                            <>
                              <span className="md:hidden">
                                {formatMobileCatalogTitle(item)}
                              </span>
                              <span className="hidden md:inline">
                                {formatCatalogDisplayTitle(item)}
                              </span>
                            </>
                          )}
                        </span>
                        <span className="text-[#141A21] tabular-nums shrink-0">
                          {formatRupiah(item.subtotal)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Kotak Sorotan Total */}
                <div className="rounded-[8px] md:rounded-[12px] bg-[#F5F6F8] md:bg-[#EFF1F4] p-3 md:p-4 flex items-center justify-between gap-3">
                  <span className="text-[13px] md:text-[15px] font-semibold leading-[22px] text-[#141A21]">
                    {isPreOrder ? 'Perkiraan (belum final)' : 'Total'}
                  </span>
                  <span className="font-display text-[22px] md:text-[24px] font-semibold leading-none md:leading-[30px] tracking-[-0.25px] text-[#141A21] tabular-nums">
                    {formatRupiah(grandTotal)}
                  </span>
                </div>
              </section>

              {/* Kartu Pembayaran Disimulasikan */}
              <SimulatedPaymentBar />

              {/* Khusus PRE_ORDER: Kartu Info Setelah Pengajuan Dikirim */}
              {isPreOrder ? (
                <section className="rounded-[12px] border border-[#D8DCE2] bg-white p-4 md:p-6 space-y-2">
                  <h2 className="text-[15px] font-semibold leading-[22px] text-[#141A21]">
                    Setelah pengajuan dikirim
                  </h2>
                  <p className="text-[13px] leading-[19px] text-[#44474B]">
                    Harga dan jumlah akan dinegosiasikan. Pengelola hub
                    menghubungi Anda lewat WhatsApp; pantau statusnya di Pesanan
                    Saya.
                  </p>
                </section>
              ) : null}

              {/* Tombol Aksi Mobile Inline (TIDAK sticky sesuai Figma 2157:320-323 & 2157:403-406) */}
              <div className="md:hidden space-y-[14px]">
                <button
                  type="submit"
                  disabled={
                    submitting ||
                    loadingInit ||
                    activeItems.length === 0 ||
                    Boolean(checkoutValidationError)
                  }
                  className="w-full inline-flex items-center justify-center gap-2 rounded-[8px] bg-[#AE2D3F] hover:bg-[#932333] py-[14px] text-[13px] font-semibold leading-none text-white transition-colors disabled:opacity-55 disabled:cursor-not-allowed"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : null}
                  <span>{submitButtonLabel}</span>
                </button>

                <Link
                  to="/pembeli/katalog"
                  className="w-full inline-flex items-center justify-center rounded-[8px] border border-[#D8DCE2] bg-white hover:bg-[#F8FAFC] py-[13px] text-[13px] font-semibold leading-none text-[#141A21] transition-colors"
                >
                  Kembali ke Katalog
                </Link>
              </div>

              {/* Baris Tombol Aksi Kanan Bawah (Desktop >= md) */}
              <div className="hidden md:flex items-center justify-end gap-4 pt-2">
                <Link
                  to="/pembeli/katalog"
                  className="inline-flex items-center justify-center rounded-[8px] border border-[#D8DCE2] bg-white hover:bg-[#F8FAFC] h-[40px] px-6 text-[12px] font-semibold leading-[16px] tracking-[0.1px] text-[#141A21] transition-colors"
                >
                  Kembali ke Katalog
                </Link>

                <button
                  type="submit"
                  disabled={
                    submitting ||
                    loadingInit ||
                    activeItems.length === 0 ||
                    Boolean(checkoutValidationError)
                  }
                  className="inline-flex items-center justify-center gap-2 rounded-[8px] bg-[#AE2D3F] hover:bg-[#932333] h-[40px] px-6 text-[12px] font-semibold leading-[16px] tracking-[0.1px] text-white transition-colors disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#AE2D3F]"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : null}
                  <span>{submitButtonLabel}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
        </FadeUp>
      </form>
    </>
  )
}
