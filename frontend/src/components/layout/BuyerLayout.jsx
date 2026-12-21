import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ShoppingCart } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { useCart } from '../../context/CartContext'
import Button from '../ui/Button'

const BUYER_NAV_ITEMS = [
  { label: 'Katalog', to: '/pembeli/katalog' },
  { label: 'Pesanan Saya', to: '/pembeli/pesanan' },
]

/**
 * Layout monokrom untuk rute Pembeli (/pembeli/*) sesuai wireframe Komponen.
 */
export default function BuyerLayout() {
  const { setRole } = useAppData()
  const { totalItemCount } = useCart()
  const location = useLocation()
  const navigate = useNavigate()

  const handleSwitchRole = () => {
    setRole(null)
    navigate('/')
  }

  return (
    <div className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] flex flex-col">
      <header className="sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex h-16 items-center justify-between gap-4">
            <Link to="/pembeli/katalog" className="shrink-0 leading-tight">
              <span className="block text-base font-bold tracking-tight text-[var(--text-primary)]">
                ColdChain OS
              </span>
              <span className="block text-[11px] text-[var(--text-secondary)]">
                E-Katalog Pembeli
              </span>
            </Link>

            <nav
              aria-label="Navigasi Pembeli"
              className="flex items-center gap-1 h-full"
            >
              {BUYER_NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) => {
                    const active =
                      isActive ||
                      (item.to === '/pembeli/katalog' &&
                        location.pathname.startsWith('/pembeli/checkout'))
                    return [
                      'relative inline-flex items-center h-full px-3 text-sm transition-colors whitespace-nowrap',
                      active
                        ? 'font-semibold text-[var(--text-primary)] after:content-[""] after:absolute after:left-2 after:right-2 after:bottom-0 after:h-[2px] after:bg-[var(--text-primary)]'
                        : 'font-normal text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    ].join(' ')
                  }}
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>

            <div className="flex items-center gap-2.5 shrink-0">
              <Link
                to="/pembeli/checkout"
                aria-label={`Keranjang (${totalItemCount} item)`}
                className="relative inline-flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-default)] p-2 text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
              >
                <ShoppingCart className="w-4 h-4" />
                {totalItemCount > 0 ? (
                  <span className="absolute -top-1.5 -right-1.5 inline-flex min-w-4 h-4 items-center justify-center rounded-[var(--radius-pill)] bg-[var(--btn-primary-bg)] px-1 text-[10px] font-bold leading-none text-[var(--btn-primary-text)]">
                    {totalItemCount}
                  </span>
                ) : null}
              </Link>
              <Button variant="secondary" size="sm" onClick={handleSwitchRole}>
                Ganti Peran
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-7">
        <Outlet />
      </main>
    </div>
  )
}
