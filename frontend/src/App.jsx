import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import LoginPage from './pages/LoginPage'

function HubPlaceholderPage() {
  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-md overflow-hidden">
        <div className="bg-[#0F172A] text-white px-6 py-5">
          <h1 className="text-xl font-bold">Dasbor Pengelola</h1>
          <p className="mt-1 text-sm text-slate-300">
            Halaman sementara untuk rute /hub
          </p>
        </div>
        <div className="p-6">
          <p className="text-sm text-slate-600">
            Anda berhasil masuk sebagai <strong>Pengelola</strong>.
          </p>
          <Link
            to="/"
            className="mt-6 inline-block w-full rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-semibold py-3 px-4 text-center transition-colors"
          >
            Kembali ke Halaman Login
          </Link>
        </div>
      </div>
    </div>
  )
}

function CatalogPlaceholderPage() {
  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-md overflow-hidden">
        <div className="bg-[#0F172A] text-white px-6 py-5">
          <h1 className="text-xl font-bold">Katalog Pembeli</h1>
          <p className="mt-1 text-sm text-slate-300">
            Halaman sementara untuk rute /katalog
          </p>
        </div>
        <div className="p-6">
          <p className="text-sm text-slate-600">
            Anda berhasil masuk sebagai <strong>Pembeli</strong>.
          </p>
          <Link
            to="/"
            className="mt-6 inline-block w-full rounded-xl bg-white hover:bg-slate-100 text-[#0F172A] font-semibold py-3 px-4 text-center border-2 border-[#0F172A] transition-colors"
          >
            Kembali ke Halaman Login
          </Link>
        </div>
      </div>
    </div>
  )
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LoginPage />} />
        <Route path="/hub" element={<HubPlaceholderPage />} />
        <Route path="/katalog" element={<CatalogPlaceholderPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
