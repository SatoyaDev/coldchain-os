import { Suspense, lazy } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppDataProvider } from './context/AppDataContext'
import BuyerLayout from './components/layout/BuyerLayout'
import HubLayout from './components/layout/HubLayout'
import ErrorToast from './components/ui/ErrorToast'
import RoleSelectPage from './pages/RoleSelectPage'
import PlaceholderPage from './pages/PlaceholderPage'
import HubDashboardPage from './pages/hub/HubDashboardPage'
import HubSetoranPage from './pages/hub/HubSetoranPage'
import HubStokPage from './pages/hub/HubStokPage'

const HubRencanaPage = lazy(() => import('./pages/hub/HubRencanaPage'))
const HubOperasionalPage = lazy(() => import('./pages/hub/HubOperasionalPage'))
const HubDampakPage = lazy(() => import('./pages/hub/HubDampakPage'))
const HubNegosiasiPage = lazy(() => import('./pages/hub/HubNegosiasiPage'))

function App() {
  return (
    <AppDataProvider>
      <BrowserRouter>
        <Routes>
          {/* Layar Awal – Pilih Peran */}
          <Route path="/" element={<RoleSelectPage />} />

          {/* Area Pengelola Hub */}
          <Route path="/hub" element={<HubLayout />}>
            <Route index element={<HubDashboardPage />} />
            <Route path="setoran" element={<HubSetoranPage />} />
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
                <PlaceholderPage
                  sectionLabel="Pembeli"
                  title="Katalog Stroberi"
                  sliceTag="UI-5"
                  description="E-katalog 4 kategori stroberi (Premium & Flash Sale Grade A/B), transparansi kesegaran, checkout reguler, dan pengajuan pre-order."
                  backTo="/"
                  backLabel="Kembali ke Pilih Peran"
                />
              }
            />
            <Route
              path="pesanan"
              element={
                <PlaceholderPage
                  sectionLabel="Pembeli"
                  title="Pesanan Saya"
                  sliceTag="UI-5"
                  description="Lacak status pengiriman pesanan Anda secara real-time dan lakukan konfirmasi barang diterima."
                  backTo="/pembeli/katalog"
                  backLabel="Kembali ke Katalog"
                />
              }
            />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>

        <ErrorToast />
      </BrowserRouter>
    </AppDataProvider>
  )
}

export default App
