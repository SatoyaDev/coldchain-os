import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react'

import { roundWeight } from '../utils/formatters'

const CartContext = createContext(null)

function normalizeKg(value) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) {
    return 0
  }
  return roundWeight(num)
}

/**
 * Context keranjang ringan untuk alur Pembeli (E-Katalog -> Checkout).
 * Menyimpan daftar item yang dipilih dan tanggal kirim tersinkronisasi.
 */
export function CartProvider({ children }) {
  const [cartItems, setCartItems] = useState([])
  const [selectedDeliveryDate, setSelectedDeliveryDate] = useState('')

  const addItem = useCallback((product, qtyKg) => {
    const validQty = normalizeKg(qtyKg)
    if (!product || validQty <= 0) {
      return
    }

    const catalogKey =
      product.catalog_key || product.product_id || product.category_code
    if (!catalogKey) {
      return
    }

    setCartItems((prev) => {
      const existingIndex = prev.findIndex(
        (item) => item.catalog_key === catalogKey
      )
      if (existingIndex >= 0) {
        return prev.map((item, idx) =>
          idx === existingIndex
            ? {
                ...item,
                title: product.title || item.title,
                price_per_kg: Number(product.price_per_kg ?? item.price_per_kg),
                available_kg: Number(
                  product.available_stock_kg ??
                    product.available_kg ??
                    item.available_kg
                ),
                qty_kg: normalizeKg(item.qty_kg + validQty),
              }
            : item
        )
      }

      return [
        ...prev,
        {
          catalog_key: catalogKey,
          product_id: product.product_id || catalogKey,
          category_code: product.category_code || '',
          category: product.tier || product.category || 'PREMIUM',
          grade: product.grade || 'A',
          title: product.title || 'Stroberi Bedugul',
          price_per_kg: Number(product.price_per_kg || 0),
          qty_kg: validQty,
          available_kg: Number(
            product.available_stock_kg ?? product.available_kg ?? 0
          ),
        },
      ]
    })
  }, [])

  const updateQty = useCallback((catalogKey, nextQtyKg) => {
    const validQty = normalizeKg(nextQtyKg)
    if (validQty <= 0) {
      setCartItems((prev) =>
        prev.filter((item) => item.catalog_key !== catalogKey)
      )
      return
    }

    setCartItems((prev) =>
      prev.map((item) =>
        item.catalog_key === catalogKey ? { ...item, qty_kg: validQty } : item
      )
    )
  }, [])

  const removeItem = useCallback((catalogKey) => {
    setCartItems((prev) =>
      prev.filter((item) => item.catalog_key !== catalogKey)
    )
  }, [])

  const syncCatalogPricesAndStock = useCallback((catalogProducts) => {
    if (!Array.isArray(catalogProducts) || catalogProducts.length === 0) {
      return
    }
    const byId = new Map(catalogProducts.map((p) => [p.product_id, p]))
    setCartItems((prev) => {
      if (prev.length === 0) {
        return prev
      }
      let changed = false
      const updated = prev.map((item) => {
        const latest = byId.get(item.product_id || item.catalog_key)
        if (!latest) {
          return item
        }
        const nextPrice = Number(latest.price_per_kg ?? item.price_per_kg)
        const nextAvail = Number(
          latest.available_stock_kg ?? item.available_kg ?? 0
        )
        if (
          nextPrice !== item.price_per_kg ||
          nextAvail !== item.available_kg
        ) {
          changed = true
          return {
            ...item,
            price_per_kg: nextPrice,
            available_kg: nextAvail,
          }
        }
        return item
      })
      return changed ? updated : prev
    })
  }, [])

  const clearCart = useCallback(() => {
    setCartItems([])
  }, [])

  const totalItemCount = cartItems.length

  const value = useMemo(
    () => ({
      cartItems,
      selectedDeliveryDate,
      setSelectedDeliveryDate,
      addItem,
      updateQty,
      removeItem,
      syncCatalogPricesAndStock,
      clearCart,
      totalItemCount,
    }),
    [
      cartItems,
      selectedDeliveryDate,
      addItem,
      updateQty,
      removeItem,
      syncCatalogPricesAndStock,
      clearCart,
      totalItemCount,
    ]
  )

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) {
    throw new Error('useCart harus digunakan di dalam CartProvider.')
  }
  return ctx
}
