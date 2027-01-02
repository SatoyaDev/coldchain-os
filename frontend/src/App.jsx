import { Suspense, lazy } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppDataProvider } from './context/AppDataContext'
import { CartProvider } from './context/CartContext'
import { InboxProvider } from './context/InboxContext'
import { SuccessToastProvider } from './context/SuccessToastContext'
import BuyerLayout from './components/layout/BuyerLayout'
import HubLayout from './components/layout/HubLayout'
import ErrorToast from './components/ui/ErrorToast'
import ResetDemoOverlay from './components/ui/ResetDemoOverlay'
import SuccessToast from './components/ui/SuccessToast'
import RoleSelectPage from './pages/RoleSelectPage'
import HubDashboardPage from './pages/hub/HubDashboardPage'
import HubSetoranPage from './pages/hub/HubSetoranPage'
import HubStokPage from './pages/hub/HubStokPage'

const HubRencanaPage = lazy(() => import('./pages/hub/HubRencanaPage'))
const HubOperasionalPage = lazy(() => import('./pages/hub/HubOperasionalPage'))
const HubDampakPage = lazy(() => import('./pages/hub/HubDampakPage'))
const HubNegosiasiPage = lazy(() => import('./pages/hub/HubNegosiasiPage'))
const BuyerCatalogPage = lazy(() => import('./pages/buyer/BuyerCatalogPage'))
const BuyerCartPage = lazy(() => import('./pages/buyer/BuyerCartPage'))
const BuyerCheckoutPage = lazy(() => import('./pages/buyer/BuyerCheckoutPage'))
const BuyerOrdersPage = lazy(() => import('./pages/buyer/BuyerOrdersPage'))

function App() {
  return (
    <AppDataProvider>
      <InboxProvider>
        <SuccessToastProvider>
          <CartProvider>
            <BrowserRouter>
        <Routes>
          {/* Layar Awal – Pilih Peran */}
          <Route path="/" element={<RoleSelectPage />} />

          {/* Area Pengelola Hub */}
          <Route path="/hub" element={<HubLayout />}>
            <Route index element={<HubDashboardPage />} />
            <Route path="setoran" element={<HubSetoranPage />} />
            <Route path="input-setoran" element={<HubSetoranPage />} />
            <Route path="stok" element={<HubStokPage />} />
            <Route
              path="rencana"
              element={
                <Suspense
                  fallback={
                    <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
                      Memuat halaman Rencana Pengiriman...
                    </div>
                  }
                >
                  <HubRencanaPage />
                </Suspense>
              }
            />
            <Route
              path="operasional"
              element={
                <Suspense
                  fallback={
                    <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
                      Memuat halaman Pesanan &amp; Operasional...
                    </div>
                  }
                >
                  <HubOperasionalPage />
                </Suspense>
              }
            />
            <Route
              path="dampak"
              element={
                <Suspense
                  fallback={
                    <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
                      Memuat halaman Kas Kelompok &amp; Dampak...
                    </div>
                  }
                >
                  <HubDampakPage />
                </Suspense>
              }
            />
            <Route
              path="negosiasi"
              element={
                <Suspense
                  fallback={
                    <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
                      Memuat halaman Negosiasi Pre-Order...
                    </div>
                  }
                >
                  <HubNegosiasiPage />
                </Suspense>
              }
            />
          </Route>

          {/* Area Pembeli */}
          <Route path="/pembeli" element={<BuyerLayout />}>
            <Route
              index
              element={<Navigate to="/pembeli/katalog" replace />}
            />
            <Route
              path="katalog"
              element={
                <Suspense
                  fallback={
                    <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
                      Memuat halaman E-Katalog...
                    </div>
                  }
                >
                  <BuyerCatalogPage />
                </Suspense>
              }
            />
            <Route
              path="keranjang"
              element={
                <Suspense
                  fallback={
                    <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
                      Memuat halaman Keranjang Saya...
                    </div>
                  }
                >
                  <BuyerCartPage />
                </Suspense>
              }
            />
            <Route
              path="checkout"
              element={
                <Suspense
                  fallback={
                    <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
                      Memuat halaman Checkout...
                    </div>
                  }
                >
                  <BuyerCheckoutPage />
                </Suspense>
              }
            />
            <Route
              path="pesanan"
              element={
                <Suspense
                  fallback={
                    <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
                      Memuat halaman Pesanan Saya...
                    </div>
                  }
                >
                  <BuyerOrdersPage />
                </Suspense>
              }
            />
          </Route>

          {/* Alias rute /buyer/* agar sinkron dengan rute kanonis /pembeli/* */}
          <Route
            path="/buyer"
            element={<Navigate to="/pembeli/katalog" replace />}
          />
          <Route
            path="/buyer/katalog"
            element={<Navigate to="/pembeli/katalog" replace />}
          />
          <Route
            path="/buyer/keranjang"
            element={<Navigate to="/pembeli/keranjang" replace />}
          />
          <Route
            path="/buyer/checkout"
            element={<Navigate to="/pembeli/checkout" replace />}
          />
          <Route
            path="/buyer/orders"
            element={<Navigate to="/pembeli/pesanan" replace />}
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>

        <ResetDemoOverlay />
        <ErrorToast />
        <SuccessToast />
      </BrowserRouter>
          </CartProvider>
        </SuccessToastProvider>
      </InboxProvider>
    </AppDataProvider>
  )
}

export default App
