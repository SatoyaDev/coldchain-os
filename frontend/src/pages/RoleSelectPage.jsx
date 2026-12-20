import { useNavigate } from 'react-router-dom'
import { ShoppingBag, Warehouse } from 'lucide-react'
import { useAppData } from '../context/AppDataContext'
import AiBadge from '../components/ui/AiBadge'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'

const FOOTER_PILLS = [
  'Tanpa login',
  'Data demo (dummy)',
  'Pembayaran disimulasikan',
]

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
      <div className="w-full max-w-3xl flex flex-col items-center text-center">
        {/* Header */}
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)]">
          ColdChain OS
        </h1>
        <p className="mt-3 text-sm sm:text-base text-[var(--text-secondary)] max-w-xl">
          Rantai dingin stroberi Bedugul: AI merekomendasikan, Anda memutuskan.
        </p>

        {/* AI Badge putus-putus */}
        <div className="mt-5">
          <AiBadge />
        </div>

        {/* Dua Kartu Peran Berdampingan */}
        <div className="mt-10 w-full grid grid-cols-1 md:grid-cols-2 gap-6 text-left">
          {/* Kartu Pengelola Hub */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 sm:p-7 flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-[var(--radius-lg)] bg-[var(--bg-subtle)] border border-[var(--border-default)] flex items-center justify-center text-[var(--text-primary)]">
                <Warehouse className="w-5 h-5" strokeWidth={1.75} />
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
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 sm:p-7 flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-[var(--radius-lg)] bg-[var(--bg-subtle)] border border-[var(--border-default)] flex items-center justify-center text-[var(--text-primary)]">
                <ShoppingBag className="w-5 h-5" strokeWidth={1.75} />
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

        {/* Tiga Pill Keterangan */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-2.5">
          {FOOTER_PILLS.map((label) => (
            <Badge key={label} variant="neutral" className="px-3 py-1.5 text-xs">
              {label}
            </Badge>
          ))}
        </div>
      </div>
    </div>
  )
}
