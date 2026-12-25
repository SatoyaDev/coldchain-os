import { useNavigate } from 'react-router-dom'
import { useAppData } from '../context/AppDataContext'
import AiBadge from '../components/ui/AiBadge'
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
    <div className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)]">
      {/* Tampilan Mobile (< md) persis wireframe Layar Awal – Login */}
      <div className="md:hidden min-h-screen flex flex-col">
        <header className="min-h-[38vh] rounded-b-[28px] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] px-6 pt-10 pb-8 flex flex-col justify-start">
          <h1 className="text-[32px] font-bold tracking-tight leading-tight">
            ColdChain OS
          </h1>
        </header>

        <main className="flex-1 px-6 pt-8 pb-10 flex flex-col gap-5">
          {/* Kartu Pengelola Hub Mobile */}
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center text-[11px] font-medium text-[var(--text-secondary)] shrink-0 select-none">
                ikon
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[var(--text-primary)] leading-snug">
                  Pengelola Hub
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  Pantau stok, putuskan alokasi dan harga, setujui rencana
                  pengiriman.
                </p>
              </div>
            </div>

            <Button
              variant="primary"
              fullWidth
              onClick={handleSelectHub}
              className="rounded-xl py-3 text-sm font-semibold"
            >
              Masuk sebagai Pengelola Hub
            </Button>
          </section>

          {/* Kartu Pembeli Mobile */}
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center text-[11px] font-medium text-[var(--text-secondary)] shrink-0 select-none">
                ikon
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[var(--text-primary)] leading-snug">
                  Pembeli
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  Lihat e-katalog, pesan langsung atau ajukan pre-order.
                </p>
              </div>
            </div>

            <Button
              variant="primary"
              fullWidth
              onClick={handleSelectBuyer}
              className="rounded-xl py-3 text-sm font-semibold"
            >
              Masuk sebagai Pembeli
            </Button>
          </section>
        </main>
      </div>

      {/* Tampilan Tablet (md..<lg) & Desktop (>=lg) */}
      <div className="hidden md:flex min-h-screen flex-col items-center justify-center px-8 lg:px-6 py-12">
        <div className="w-full max-w-3xl flex flex-col items-center">
          <h1 className="text-4xl font-bold tracking-tight text-[var(--text-primary)] text-center">
            ColdChain OS
          </h1>

          {/* Pill AI khusus Tablet (md..<lg) */}
          <div className="mt-4 lg:hidden">
            <AiBadge />
          </div>

          <div className="mt-9 lg:mt-10 w-full grid grid-cols-2 gap-6 items-start lg:items-stretch">
            {/* Kartu Pengelola Hub */}
            <section className="rounded-2xl lg:rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 lg:p-7 flex flex-col justify-between">
              <div>
                <div className="w-14 h-14 rounded-xl lg:rounded-[var(--radius-lg)] bg-[var(--bg-subtle)] border border-[var(--border-default)] lg:border-0 flex items-center justify-center text-xs font-medium text-[var(--text-secondary)] select-none">
                  ikon
                </div>

                <h2 className="mt-4 lg:mt-5 text-xl font-bold text-[var(--text-primary)]">
                  Pengelola Hub
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  Pantau stok dan umur simpan, putuskan alokasi dan harga,
                  setujui rencana pengiriman.
                </p>
              </div>

              <div className="mt-6">
                <Button
                  variant="primary"
                  fullWidth
                  onClick={handleSelectHub}
                  className="rounded-xl py-3 font-semibold lg:rounded-[var(--radius-md)] lg:py-2.5 lg:font-medium"
                >
                  Masuk sebagai Pengelola Hub
                </Button>
              </div>
            </section>

            {/* Kartu Pembeli */}
            <section className="rounded-2xl lg:rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 lg:p-7 flex flex-col justify-between">
              <div>
                <div className="w-14 h-14 rounded-xl lg:rounded-[var(--radius-lg)] bg-[var(--bg-subtle)] border border-[var(--border-default)] lg:border-0 flex items-center justify-center text-xs font-medium text-[var(--text-secondary)] select-none">
                  ikon
                </div>

                <h2 className="mt-4 lg:mt-5 text-xl font-bold text-[var(--text-primary)]">
                  Pembeli
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  Lihat e-katalog stroberi, pesan langsung atau ajukan
                  pre-order, pantau pesanan.
                </p>
              </div>

              <div className="mt-6">
                <Button
                  variant="primary"
                  fullWidth
                  onClick={handleSelectBuyer}
                  className="rounded-xl py-3 font-semibold lg:rounded-[var(--radius-md)] lg:py-2.5 lg:font-medium"
                >
                  Masuk sebagai Pembeli
                </Button>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}
