import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Minus, Plus } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { useCart } from '../../context/CartContext'
import { getCatalog, getEnvironment } from '../../services/api'
import {
  addDaysWita,
  formatHours,
  formatRupiah,
  formatWeight,
  formatWitaDate,
} from '../../utils/formatters'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import SimulatedPaymentBar from '../../components/buyer/SimulatedPaymentBar'
import {
  formatCatalogDisplayTitle,
  formatMobileCatalogTitle,
  formatTierPillLabel,
  roundKgValue,
} from '../../components/buyer/buyerHelpers'

function getDefaultQtyForProduct(product) {
  const avail = Number(product?.available_stock_kg || 0)
  if (avail <= 0) {
    return '0'
  }
  return String(avail < 5 ? roundKgValue(avail) : 5)
}

function getCardDescription(tier) {
  if (tier === 'FLASH_SALE') {
    return 'Harga lebih hemat karena sisa umur lebih singkat; cocok dipakai hari ini.'
  }
  return 'Dipanen terbaru dan disimpan dingin.'
}

/**
 * Halaman E-Katalog Pembeli (rute /pembeli/katalog).
 * Mengikuti tata letak monokrom wireframe Pembeli – E-Katalog.
 */
export default function BuyerCatalogPage() {
  const navigate = useNavigate()
  const { environment, refreshTrigger, setRole, showToast, handleApiError } =
    useAppData()
  const {
    selectedDeliveryDate,
    setSelectedDeliveryDate,
    addItem,
    syncCatalogPricesAndStock,
  } = useCart()

  const [todayStr, setTodayStr] = useState(() =>
    environment?.simulated_now ? addDaysWita(environment.simulated_now, 0) : ''
  )
  const [products, setProducts] = useState([])
  const [loadingCatalog, setLoadingCatalog] = useState(true)
  const [catalogDateError, setCatalogDateError] = useState(null)
  const [qtyInputs, setQtyInputs] = useState({})
  const [useAutoDeliveryDate, setUseAutoDeliveryDate] = useState(true)

  // Ambil environment & pastikan tanggal kirim default sinkron dengan simulated_now (H+2 agar Premium layak jual tampil rapi)
  useEffect(() => {
    let cancelled = false

    async function syncEnvironmentAndCatalog() {
      setLoadingCatalog(true)
      setCatalogDateError(null)
      try {
        const envData = await getEnvironment()
        if (cancelled) {
          return
        }
        const simNow = envData?.simulated_now
        const currentToday = simNow ? addDaysWita(simNow, 0) : ''
        setTodayStr(currentToday)

        const defaultDate = simNow ? addDaysWita(simNow, 2) : ''
        const dateToQuery = useAutoDeliveryDate
          ? selectedDeliveryDate &&
            (!currentToday || selectedDeliveryDate >= currentToday)
            ? selectedDeliveryDate
            : defaultDate
          : selectedDeliveryDate || defaultDate

        if (useAutoDeliveryDate && dateToQuery && dateToQuery !== selectedDeliveryDate) {
          setSelectedDeliveryDate(dateToQuery)
        }

        const catalogData = await getCatalog(
          !useAutoDeliveryDate && dateToQuery
            ? { delivery_date: dateToQuery }
            : {}
        )
        if (cancelled) {
          return
        }

        const list = Array.isArray(catalogData) ? catalogData : []
        setProducts(list)
        syncCatalogPricesAndStock(list)
        setQtyInputs((prev) => {
          const next = {}
          list.forEach((prod) => {
            const avail = Number(prod.available_stock_kg || 0)
            const prevNum = Number(prev[prod.product_id])
            if (avail <= 0) {
              next[prod.product_id] = '0'
            } else if (
              prev[prod.product_id] !== undefined &&
              Number.isFinite(prevNum) &&
              prevNum > 0 &&
              prevNum <= avail
            ) {
              next[prod.product_id] = prev[prod.product_id]
            } else {
              next[prod.product_id] = getDefaultQtyForProduct(prod)
            }
          })
          return next
        })
      } catch (error) {
        if (!cancelled) {
          const detail = handleApiError(
            error,
            'Gagal memuat data katalog stroberi.'
          )
          if (error?.status === 400) {
            setCatalogDateError(detail)
          }
        }
      } finally {
        if (!cancelled) {
          setLoadingCatalog(false)
        }
      }
    }

    syncEnvironmentAndCatalog()
    return () => {
      cancelled = true
    }
  }, [
    refreshTrigger,
    selectedDeliveryDate,
    useAutoDeliveryDate,
    setSelectedDeliveryDate,
    syncCatalogPricesAndStock,
    handleApiError,
  ])

  const mobileDateOptions = useMemo(() => {
    if (!todayStr) {
      return []
    }
    const opts = []
    for (let offset = 0; offset <= 7; offset += 1) {
      const dateStr = addDaysWita(todayStr, offset)
      if (!dateStr) {
        continue
      }
      const suffix =
        offset === 0 ? ' (Hari ini)' : offset === 1 ? ' (Besok)' : ''
      opts.push({
        value: dateStr,
        label: `${formatWitaDate(dateStr)}${suffix}`,
      })
    }
    if (
      selectedDeliveryDate &&
      !opts.some((opt) => opt.value === selectedDeliveryDate)
    ) {
      opts.push({
        value: selectedDeliveryDate,
        label: formatWitaDate(selectedDeliveryDate),
      })
    }
    return opts
  }, [todayStr, selectedDeliveryDate])

  const handleDateChange = (event) => {
    const nextDate = event.target.value
    setCatalogDateError(null)
    if (!nextDate) {
      setUseAutoDeliveryDate(true)
      return
    }
    setUseAutoDeliveryDate(false)
    setSelectedDeliveryDate(nextDate)
  }

  const handleResetToValidDate = () => {
    setCatalogDateError(null)
    setUseAutoDeliveryDate(true)
    if (todayStr) {
      setSelectedDeliveryDate(addDaysWita(todayStr, 2))
    }
  }

  const isLeadTimeUnmetForProduct = (product) => {
    if (useAutoDeliveryDate || !selectedDeliveryDate || !todayStr) {
      return false
    }
    const leadDays = Number(product?.min_lead_time_days || 0)
    if (leadDays <= 0) {
      return false
    }
    const earliest = addDaysWita(todayStr, leadDays)
    return Boolean(earliest) && selectedDeliveryDate < earliest
  }

  const handleMobileDateChange = (event) => {
    const nextVal = event.target.value
    if (nextVal === 'AUTO') {
      setUseAutoDeliveryDate(true)
      return
    }
    setUseAutoDeliveryDate(false)
    setSelectedDeliveryDate(nextVal)
  }

  const handleStepQty = (product, delta) => {
    const avail = Number(product.available_stock_kg || 0)
    if (avail <= 0) {
      return
    }
    const current = Number(qtyInputs[product.product_id])
    const base = Number.isFinite(current) && current > 0 ? current : 0
    const nextRaw = roundKgValue(base + delta)
    const minVal = avail < 1 ? avail : 1
    const clamped = Math.min(avail, Math.max(minVal, nextRaw))
    setQtyInputs((prev) => ({
      ...prev,
      [product.product_id]: String(clamped),
    }))
  }

  const handleQtyInputChange = (productId, rawValue) => {
    setQtyInputs((prev) => ({
      ...prev,
      [productId]: rawValue,
    }))
  }

  const handleAddToCart = (product) => {
    const avail = Number(product.available_stock_kg || 0)
    const canPreOrder = product.preorder_allowed ?? product.tier === 'PREMIUM'
    if (avail <= 0) {
      showToast(
        canPreOrder
          ? 'Stok tidak tersedia untuk tanggal kirim ini. Ajukan lewat Pre-Order.'
          : 'Stok Flash Sale habis untuk tanggal kirim ini.',
        'error'
      )
      return
    }

    const parsedQty = roundKgValue(qtyInputs[product.product_id])
    if (parsedQty <= 0) {
      showToast('Masukkan jumlah berat (kg) yang valid lebih dari 0.', 'error')
      return
    }

    if (parsedQty > avail) {
      showToast(
        canPreOrder
          ? `Jumlah melebihi stok tersedia (${formatWeight(
              avail
            )}). Kurangi jumlah atau ajukan Pre-Order.`
          : `Jumlah melebihi stok Flash Sale tersedia (${formatWeight(
              avail
            )}). Kurangi jumlah pesanan.`,
        'error'
      )
      return
    }

    addItem(product, parsedQty)
    showToast(
      `${formatWeight(parsedQty)} ${formatCatalogDisplayTitle(
        product
      )} ditambahkan ke keranjang.`,
      'success'
    )
  }

  const handleBackToRoleSelect = () => {
    setRole(null)
    navigate('/')
  }

  return (
    <>
      {/* Tampilan Mobile (< md) — Wireframe Monokrom 390px */}
      <div className="md:hidden space-y-4">
        {/* Filter Tanggal Kirim 1 baris + teks bantu */}
        <section aria-label="Filter tanggal kirim" className="space-y-2">
          <div className="flex items-center gap-3">
            <label
              htmlFor="mobile-catalog-delivery-date"
              className="text-sm text-[var(--text-secondary)] whitespace-nowrap shrink-0"
            >
              Tanggal kirim
            </label>
            <select
              id="mobile-catalog-delivery-date"
              value={useAutoDeliveryDate ? 'AUTO' : selectedDeliveryDate}
              onChange={handleMobileDateChange}
              className="flex-1 min-w-0 h-11 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
            >
              <option value="AUTO">Otomatis per produk</option>
              {mobileDateOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Stok yang tampil layak jual pada tanggal kirim. Lead time mengikuti
            kategori.
          </p>

          {catalogDateError ? (
            <div
              role="alert"
              className="rounded-xl border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[var(--text-primary)]"
            >
              <span>{catalogDateError}</span>
              <button
                type="button"
                onClick={handleResetToValidDate}
                className="font-semibold underline shrink-0"
              >
                Reset
              </button>
            </div>
          ) : null}
        </section>

        {/* Grid 2 Kolom Kartu Produk Mobile */}
        {loadingCatalog && products.length === 0 ? (
          <div className="grid grid-cols-2 gap-3">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 space-y-2.5"
              >
                <div className="w-full aspect-[16/10] rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)]" />
                <div className="h-5 w-16 rounded-[var(--radius-pill)] bg-[var(--bg-subtle)]" />
                <div className="h-4 w-4/5 rounded-[var(--radius-sm)] bg-[var(--bg-subtle)]" />
                <div className="h-5 w-2/3 rounded-[var(--radius-sm)] bg-[var(--bg-subtle)]" />
                <div className="h-9 w-full rounded-xl bg-[var(--bg-subtle)]" />
              </div>
            ))}
          </div>
        ) : (
          <section
            aria-label="Daftar produk stroberi mobile"
            className="grid grid-cols-2 gap-3"
          >
            {products.map((product) => {
              const availKg = Number(product.available_stock_kg || 0)
              const isOutOfStock = availKg <= 0
              const canPreOrder =
                product.preorder_allowed ?? product.tier === 'PREMIUM'
              const leadTimeUnmet = isLeadTimeUnmetForProduct(product)
              const mobileTitle = formatMobileCatalogTitle(product)
              const shelfLifeText =
                product.min_remaining_shelf_life_hours !== null &&
                product.min_remaining_shelf_life_hours !== undefined
                  ? formatHours(
                      Math.round(product.min_remaining_shelf_life_hours)
                    )
                  : '-'

              return (
                <article
                  key={product.product_id}
                  className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 flex flex-col justify-between gap-2.5"
                >
                  <div className="space-y-2">
                    {/* Kotak Placeholder Monokrom */}
                    <div className="w-full aspect-[16/10] rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] flex items-center justify-center text-[11px] text-[var(--text-secondary)]">
                      Foto produk
                    </div>

                    {/* Pill Kategori */}
                    <div>
                      <Badge
                        variant="neutral"
                        className="text-[10px] px-2.5 py-0.5"
                      >
                        {formatTierPillLabel(product.tier)}
                      </Badge>
                    </div>

                    {/* Judul Ringkas & Harga */}
                    <div className="space-y-0.5">
                      <h2 className="text-[13px] font-bold leading-snug text-[var(--text-primary)]">
                        {mobileTitle}
                      </h2>
                      <p className="text-[15px] font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                        {formatRupiah(product.price_per_kg)} / kg
                      </p>
                    </div>

                    {/* Subteks Stok & Kesegaran */}
                    <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
                      {isOutOfStock
                        ? leadTimeUnmet
                          ? `Tidak tersedia untuk tanggal ini (lead time H+${product.min_lead_time_days}).`
                          : canPreOrder
                            ? 'Stok habis untuk tanggal ini.'
                            : 'Stok Flash Sale habis untuk tanggal ini.'
                        : `Stok ${formatWeight(availKg)} · segar ± ${shelfLifeText}`}
                    </p>
                  </div>

                  {/* Tombol Primer + Keranjang */}
                  <div className="space-y-1.5">
                    <Button
                      variant="primary"
                      size="sm"
                      fullWidth
                      disabled={isOutOfStock}
                      onClick={() => handleAddToCart(product)}
                      className="rounded-xl py-2.5 text-xs font-semibold"
                    >
                      {isOutOfStock ? 'Stok Habis' : '+ Keranjang'}
                    </Button>

                    {isOutOfStock && canPreOrder ? (
                      <p className="text-[11px] text-[var(--text-secondary)] leading-snug text-center">
                        <Link
                          to="/pembeli/checkout?mode=PRE_ORDER"
                          className="underline font-medium text-[var(--text-primary)]"
                        >
                          Ajukan Pre-Order
                        </Link>
                      </p>
                    ) : null}
                  </div>
                </article>
              )
            })}
          </section>
        )}

        {/* Kartu Banner Pre-Order Mobile */}
        <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Butuh jumlah besar?
            </h2>
            <p className="text-xs leading-snug text-[var(--text-secondary)]">
              Ajukan pre-order, negosiasi via WhatsApp.
            </p>
          </div>

          <Button
            variant="secondary"
            size="sm"
            to="/pembeli/checkout?mode=PRE_ORDER"
            className="rounded-xl px-4 py-2.5 text-xs font-semibold shrink-0"
          >
            Pre-Order
          </Button>
        </section>
      </div>

      {/* Tampilan Tablet (md sampai < lg) — Wireframe Monokrom 834px */}
      <div className="hidden md:block lg:hidden space-y-5">
        {/* Header 1 Baris + Subteks Lead Time */}
        <header className="space-y-2">
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                Pembeli
              </p>
              <h1 className="mt-0.5 text-[28px] font-bold tracking-tight leading-tight text-[var(--text-primary)]">
                E-Katalog Stroberi Bedugul
              </h1>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <label
                htmlFor="tablet-catalog-delivery-date"
                className="text-sm text-[var(--text-secondary)] whitespace-nowrap"
              >
                Tanggal kirim
              </label>
              <select
                id="tablet-catalog-delivery-date"
                value={useAutoDeliveryDate ? 'AUTO' : selectedDeliveryDate}
                onChange={handleMobileDateChange}
                className="h-10 min-w-[196px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
              >
                <option value="AUTO">Otomatis per produk</option>
                {mobileDateOptions.map((opt) => (
                  <option key={`tablet-${opt.value}`} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Stok yang tampil hanya yang masih layak jual pada tanggal kirim
            pilihan Anda. Lead time mengikuti kategori produk.
          </p>

          {catalogDateError ? (
            <div
              role="alert"
              className="rounded-xl border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-[var(--text-primary)]"
            >
              <span>{catalogDateError}</span>
              <button
                type="button"
                onClick={handleResetToValidDate}
                className="font-semibold underline shrink-0"
              >
                Kembali ke tanggal valid
              </button>
            </div>
          ) : null}
        </header>

        {/* Banner Simulasi Monokrom */}
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 space-y-1.5">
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
            Tidak ada transaksi uang sungguhan. Ini prototipe untuk demonstrasi.
          </p>
        </div>

        {/* Grid 2 Kolom Kartu Produk Tablet */}
        {loadingCatalog && products.length === 0 ? (
          <div className="grid grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={`tablet-cat-skeleton-${idx}`}
                className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3"
              >
                <div className="w-full aspect-[16/9] rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)]" />
                <div className="h-5 w-20 rounded-[var(--radius-pill)] bg-[var(--bg-subtle)]" />
                <div className="h-4 w-3/4 rounded-[var(--radius-sm)] bg-[var(--bg-subtle)]" />
                <div className="h-6 w-1/2 rounded-[var(--radius-sm)] bg-[var(--bg-subtle)]" />
                <div className="h-10 w-full rounded-xl bg-[var(--bg-subtle)]" />
              </div>
            ))}
          </div>
        ) : (
          <section
            aria-label="Daftar produk stroberi tablet"
            className="grid grid-cols-2 gap-4"
          >
            {products.map((product) => {
              const availKg = Number(product.available_stock_kg || 0)
              const isOutOfStock = availKg <= 0
              const displayTitle = formatCatalogDisplayTitle(product)
              const shelfLifeText =
                product.min_remaining_shelf_life_hours !== null &&
                product.min_remaining_shelf_life_hours !== undefined
                  ? formatHours(
                      Math.round(product.min_remaining_shelf_life_hours)
                    )
                  : '-'

              return (
                <article
                  key={`tablet-${product.product_id}`}
                  className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 flex flex-col justify-between"
                >
                  <div>
                    {/* Kotak Placeholder Monokrom */}
                    <div className="w-full aspect-[16/9] rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] flex items-center justify-center text-xs text-[var(--text-secondary)]">
                      Foto produk
                    </div>

                    {/* Pill Kategori */}
                    <div className="mt-3.5">
                      <Badge variant="neutral">
                        {formatTierPillLabel(product.tier)}
                      </Badge>
                    </div>

                    {/* Nama Produk & Harga */}
                    <h2 className="mt-2.5 text-[15px] font-bold text-[var(--text-primary)]">
                      {displayTitle}
                    </h2>
                    <p className="mt-1 text-xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                      {formatRupiah(product.price_per_kg)} / kg
                    </p>

                    {/* Baris 2 Sisi Stok & Kesegaran */}
                    <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                      <span>Stok {formatWeight(availKg)}</span>
                      <span>Segar ± {shelfLifeText}</span>
                    </div>

                    {/* Deskripsi Singkat */}
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)] min-h-[2.25rem]">
                      {getCardDescription(product.tier)}
                    </p>
                  </div>

                  {/* Baris Bawah Sejajar: Stepper Kiri + Tombol Primer Kanan */}
                  <div className="mt-3.5 space-y-2">
                    <div className="flex items-center gap-2.5">
                      <div className="inline-flex items-center h-10 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-1 shrink-0">
                        <button
                          type="button"
                          disabled={isOutOfStock}
                          onClick={() => handleStepQty(product, -1)}
                          aria-label={`Kurangi jumlah ${displayTitle}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>

                        <div className="flex items-center px-1">
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            inputMode="decimal"
                            disabled={isOutOfStock}
                            aria-label={`Jumlah kg ${displayTitle} tablet`}
                            value={qtyInputs[product.product_id] ?? ''}
                            onChange={(e) =>
                              handleQtyInputChange(
                                product.product_id,
                                e.target.value
                              )
                            }
                            className="w-10 bg-transparent text-center text-sm font-medium text-[var(--text-primary)] focus:outline-none disabled:opacity-50 tabular-nums"
                          />
                          <span className="text-xs text-[var(--text-secondary)] pr-0.5">
                            kg
                          </span>
                        </div>

                        <button
                          type="button"
                          disabled={isOutOfStock}
                          onClick={() => handleStepQty(product, 1)}
                          aria-label={`Tambah jumlah ${displayTitle}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <Button
                        variant="primary"
                        disabled={isOutOfStock}
                        onClick={() => handleAddToCart(product)}
                        className="flex-1 h-10 rounded-xl text-sm font-semibold px-3"
                      >
                        {isOutOfStock ? 'Stok Habis' : '+ Keranjang'}
                      </Button>
                    </div>

                    {isOutOfStock ? (
                      (product.preorder_allowed ??
                      product.tier === 'PREMIUM') ? (
                        <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                          {isLeadTimeUnmetForProduct(product)
                            ? `Tidak tersedia untuk tanggal ini (lead time minimal H+${product.min_lead_time_days}). `
                            : 'Stok habis untuk tanggal ini. '}
                          <Link
                            to="/pembeli/checkout?mode=PRE_ORDER"
                            className="underline font-medium text-[var(--text-primary)]"
                          >
                            Ajukan Pre-Order
                          </Link>
                        </p>
                      ) : (
                        <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                          Stok Flash Sale habis untuk tanggal ini.
                        </p>
                      )
                    ) : null}
                  </div>
                </article>
              )
            })}
          </section>
        )}

        {/* Banner Pre-Order Penuh di Bawah Grid */}
        <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-5 py-4 flex items-center justify-between gap-4">
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Butuh jumlah besar atau stok tidak cukup?
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Ajukan Pre-Order; pengelola hub akan menghubungi Anda untuk
              negosiasi harga dan jadwal.
            </p>
          </div>

          <Button
            variant="secondary"
            size="sm"
            to="/pembeli/checkout?mode=PRE_ORDER"
            className="rounded-xl px-5 py-2.5 text-xs font-semibold shrink-0"
          >
            Ajukan Pre-Order
          </Button>
        </section>

        {/* Baris Aksi Bawah: Kembali ke Pilih Peran (kiri) & Lanjut ke Checkout (kanan) */}
        <div className="flex items-center justify-between gap-4 pt-1">
          <Button
            variant="secondary"
            size="sm"
            onClick={handleBackToRoleSelect}
            className="rounded-xl px-5 py-2.5 text-xs font-semibold"
          >
            Kembali ke Pilih Peran
          </Button>

          <Button
            variant="primary"
            size="sm"
            to="/pembeli/checkout"
            className="rounded-xl px-5 py-2.5 text-xs font-semibold"
          >
            Lanjut ke Checkout
          </Button>
        </div>
      </div>

      {/* Tampilan Desktop (>= lg) — identik tanpa perubahan */}
      <div className="hidden lg:block space-y-6">
      {/* Header Halaman + Pemilih Tanggal Kirim */}
      <header className="space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Pembeli
            </p>
            <h1 className="mt-0.5 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
              E-Katalog Stroberi Bedugul
            </h1>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-auto">
            <label
              htmlFor="catalog-delivery-date"
              className="text-xs sm:text-sm text-[var(--text-secondary)] whitespace-nowrap"
            >
              Tanggal kirim
            </label>
            <input
              id="catalog-delivery-date"
              type="date"
              min={todayStr || undefined}
              value={selectedDeliveryDate}
              onChange={handleDateChange}
              className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
            />
          </div>
        </div>

        <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
          Stok yang tampil hanya yang masih layak jual pada tanggal kirim
          pilihan Anda. Lead time mengikuti kategori produk.
        </p>

        {catalogDateError ? (
          <div
            role="alert"
            className="rounded-[var(--radius-md)] border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-4 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm text-[var(--text-primary)]"
          >
            <span>{catalogDateError}</span>
            <button
              type="button"
              onClick={handleResetToValidDate}
              className="font-semibold underline shrink-0"
            >
              Kembali ke tanggal valid
            </button>
          </div>
        ) : null}
      </header>

      {/* Bar Info Pembayaran Disimulasikan */}
      <SimulatedPaymentBar />

      {/* Grid 4 Kolom Kartu Produk */}
      {loadingCatalog && products.length === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3"
            >
              <div className="h-36 rounded-[var(--radius-md)] bg-[var(--bg-subtle)]" />
              <div className="h-5 w-20 rounded-[var(--radius-pill)] bg-[var(--bg-subtle)]" />
              <div className="h-4 w-3/4 rounded-[var(--radius-sm)] bg-[var(--bg-subtle)]" />
              <div className="h-6 w-1/2 rounded-[var(--radius-sm)] bg-[var(--bg-subtle)]" />
            </div>
          ))}
        </div>
      ) : (
        <section
          aria-label="Daftar produk stroberi"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5"
        >
          {products.map((product) => {
            const availKg = Number(product.available_stock_kg || 0)
            const isOutOfStock = availKg <= 0
            const displayTitle = formatCatalogDisplayTitle(product)
            const shelfLifeText =
              product.min_remaining_shelf_life_hours !== null &&
              product.min_remaining_shelf_life_hours !== undefined
                ? formatHours(Math.round(product.min_remaining_shelf_life_hours))
                : '-'

            return (
              <article
                key={product.product_id}
                className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 flex flex-col justify-between"
              >
                <div>
                  {/* Placeholder Foto Produk */}
                  <div className="h-36 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] flex items-center justify-center text-xs text-[var(--text-secondary)]">
                    foto produk
                  </div>

                  {/* Pill Kategori */}
                  <div className="mt-4">
                    <Badge variant="neutral">
                      {formatTierPillLabel(product.tier)}
                    </Badge>
                  </div>

                  {/* Judul & Harga */}
                  <h2 className="mt-2.5 text-sm font-bold text-[var(--text-primary)]">
                    {displayTitle}
                  </h2>
                  <p className="mt-1 text-lg font-bold tracking-tight text-[var(--text-primary)]">
                    {formatRupiah(product.price_per_kg)} / kg
                  </p>

                  {/* Metadata Stok & Kesegaran */}
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                    <span>Stok {formatWeight(availKg)}</span>
                    <span>Segar ± {shelfLifeText}</span>
                  </div>

                  {/* Deskripsi Singkat */}
                  <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)] min-h-[2.5rem]">
                    {getCardDescription(product.tier)}
                  </p>
                </div>

                <div className="mt-4 space-y-3">
                  {/* Stepper Jumlah */}
                  <div className="inline-flex items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-1">
                    <button
                      type="button"
                      disabled={isOutOfStock}
                      onClick={() => handleStepQty(product, -1)}
                      aria-label={`Kurangi jumlah ${displayTitle}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>

                    <div className="flex items-center px-1.5">
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        inputMode="decimal"
                        disabled={isOutOfStock}
                        aria-label={`Jumlah kg ${displayTitle}`}
                        value={qtyInputs[product.product_id] ?? ''}
                        onChange={(e) =>
                          handleQtyInputChange(
                            product.product_id,
                            e.target.value
                          )
                        }
                        className="w-12 bg-transparent text-center text-sm font-medium text-[var(--text-primary)] focus:outline-none disabled:opacity-50"
                      />
                      <span className="text-xs text-[var(--text-secondary)]">
                        kg
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={isOutOfStock}
                      onClick={() => handleStepQty(product, 1)}
                      aria-label={`Tambah jumlah ${displayTitle}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Tombol Tambah ke Keranjang */}
                  <Button
                    variant="primary"
                    fullWidth
                    disabled={isOutOfStock}
                    onClick={() => handleAddToCart(product)}
                  >
                    {isOutOfStock ? 'Stok Habis' : 'Tambah ke Keranjang'}
                  </Button>

                  {isOutOfStock ? (
                    (product.preorder_allowed ?? product.tier === 'PREMIUM') ? (
                      <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                        {isLeadTimeUnmetForProduct(product)
                          ? `Tidak tersedia untuk tanggal ini (lead time minimal H+${product.min_lead_time_days}). `
                          : 'Stok habis untuk tanggal ini. '}
                        <Link
                          to="/pembeli/checkout?mode=PRE_ORDER"
                          className="underline font-medium text-[var(--text-primary)]"
                        >
                          Ajukan Pre-Order
                        </Link>
                      </p>
                    ) : (
                      <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                        Stok Flash Sale habis untuk tanggal ini.
                      </p>
                    )
                  ) : null}
                </div>
              </article>
            )
          })}
        </section>
      )}

      {/* Kartu Bawah: Ajukan Pre-Order */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
            Butuh jumlah besar atau stok tidak cukup?
          </h2>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            Ajukan Pre-Order, lalu negosiasi harga dan jadwal langsung dengan
            pengelola hub lewat WhatsApp.
          </p>
        </div>

        <Button
          variant="secondary"
          to="/pembeli/checkout?mode=PRE_ORDER"
          className="shrink-0"
        >
          Ajukan Pre-Order
        </Button>
      </section>
      </div>
    </>
  )
}
