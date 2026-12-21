import { useNavigate } from 'react-router-dom'
import { useAppData } from '../context/AppDataContext'
import Button from '../components/ui/Button'

/**
 * Layar Awal – Pilih Peran (rute `/`).
 * Tanpa autentikasi/password sesuai kontrak API v5.0.
 */
export default function RoleSelectPage() {
  const { setRole } = useAppData()
  const navigate = useNavigate()

  const handleSelectHub = () => {
    setRole('HUB')
    navigate('/hub')
  }

  const handleSelectBuyer = () => {
    setRole('PEMBELI')
    navigate('/pembeli/katalog')
  }

  return (
    <div className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] flex flex-col items-center justify-center px-4 sm:px-6 py-12">
      <div className="w-full max-w-3xl flex flex-col items-center">
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)] text-center">
          ColdChain OS
        </h1>

        <div className="mt-10 w-full grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Kartu Pengelola Hub */}
          <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 sm:p-7 flex flex-col justify-between">
            <div>
              <div className="w-14 h-14 rounded-[var(--radius-lg)] bg-[var(--bg-subtle)] flex items-center justify-center text-xs font-medium text-[var(--text-secondary)] select-none">
                ikon
              </div>

              <h2 className="mt-5 text-xl font-bold text-[var(--text-primary)]">
                Pengelola Hub
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                Pantau stok dan umur simpan, putuskan alokasi dan harga, setujui
                rencana pengiriman.
              </p>
            </div>

            <div className="mt-6">
              <Button variant="primary" fullWidth onClick={handleSelectHub}>
                Masuk sebagai Pengelola Hub
              </Button>
            </div>
          </section>

          {/* Kartu Pembeli */}
          <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 sm:p-7 flex flex-col justify-between">
            <div>
              <div className="w-14 h-14 rounded-[var(--radius-lg)] bg-[var(--bg-subtle)] flex items-center justify-center text-xs font-medium text-[var(--text-secondary)] select-none">
                ikon
              </div>

              <h2 className="mt-5 text-xl font-bold text-[var(--text-primary)]">
                Pembeli
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                Lihat e-katalog stroberi, pesan langsung atau ajukan pre-order,
                pantau pesanan.
              </p>
            </div>

            <div className="mt-6">
              <Button variant="primary" fullWidth onClick={handleSelectBuyer}>
                Masuk sebagai Pembeli
              </Button>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
