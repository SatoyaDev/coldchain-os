import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppDataProvider } from './context/AppDataContext'
import BuyerLayout from './components/layout/BuyerLayout'
import HubLayout from './components/layout/HubLayout'
import ErrorToast from './components/ui/ErrorToast'
import RoleSelectPage from './pages/RoleSelectPage'
import PlaceholderPage from './pages/PlaceholderPage'
import HubDashboardPage from './pages/hub/HubDashboardPage'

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
            <Route
              path="setoran"
              element={
                <PlaceholderPage
                  sectionLabel="Pengelola Hub"
                  title="Input Setoran"
                  sliceTag="UI-2"
                  description="Alur input setoran tiga langkah (setoran petani, penentuan harga per grade + persetujuan WA, serta keputusan rekomendasi alokasi AI)."
                />
              }
            />
            <Route
              path="stok"
              element={
                <PlaceholderPage
                  sectionLabel="Pengelola Hub"
                  title="Stok"
                  sliceTag="UI-2"
                  description="Pemantauan seluruh batch stroberi, umur simpan dua fase, harga manual/otomatis, advisory batas simpan hub, dan penjualan offline."
                />
              }
            />
            <Route
              path="rencana"
              element={
                <PlaceholderPage
                  sectionLabel="Pengelola Hub"
                  title="Rencana Pengiriman"
                  sliceTag="UI-3"
                  description="Tinjau rencana pengiriman dua arah dari AI, log tool calls, setujui/tolak dengan alasan, atau susun ulang dengan instruksi."
                />
              }
            />
            <Route
              path="operasional"
              element={
                <PlaceholderPage
                  sectionLabel="Pengelola Hub"
                  title="Operasional"
                  sliceTag="UI-3"
                  description="Kelola 4 sub-menu operasional (Harus Disiapkan, Menunggu Dikirim, Sedang Dikirim, Terselesaikan), timbang ulang susut, dan berangkatkan armada."
                />
              }
            />
            <Route
              path="dampak"
              element={
                <PlaceholderPage
                  sectionLabel="Pengelola Hub"
                  title="Kas & Dampak"
                  sliceTag="UI-4"
                  description="Nota petani per penjualan selesai, pencatatan kas kelompok tani, dan ringkasan dampak pengurangan susut pangan."
                />
              }
            />
            <Route
              path="negosiasi"
              element={
                <PlaceholderPage
                  sectionLabel="Pengelola Hub"
                  title="Negosiasi Pre-Order"
                  sliceTag="UI-4"
                  description="Daftar pengajuan pre-order Premium, tautan draf WhatsApp pembeli, dan formulir pencatatan kesepakatan multi-item."
                />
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
