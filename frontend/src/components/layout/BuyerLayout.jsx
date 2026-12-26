import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ShoppingCart } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { useCart } from '../../context/CartContext'
import Button from '../ui/Button'

const BUYER_NAV_ITEMS = [
  { label: 'Katalog', to: '/pembeli/katalog' },
  { label: 'Pesanan Saya', to: '/pembeli/pesanan' },
]

const MOBILE_BUYER_BOTTOM_NAV_ITEMS = [
  { label: 'Katalog', to: '/pembeli/katalog' },
  { label: 'Pesanan', to: '/pembeli/pesanan' },
]

/**
 * Layout monokrom untuk rute Pembeli (/pembeli/*) sesuai wireframe Komponen.
 */
export default function BuyerLayout() {
  const { setRole, orders } = useAppData()
  const { totalItemCount } = useCart()
  const location = useLocation()
  const navigate = useNavigate()

  const isMobileFocusRoute =
    location.pathname === '/pembeli/checkout' ||
    location.pathname.startsWith('/pembeli/checkout/') ||
    location.pathname === '/pembeli/keranjang' ||
    location.pathname.startsWith('/pembeli/keranjang/')

  const isOrdersRoute =
    location.pathname === '/pembeli/pesanan' ||
    location.pathname.startsWith('/pembeli/pesanan/')

  const mobilePageTitle = isOrdersRoute ? 'Pesanan Saya' : 'E-Katalog'
  const activeOrderCount = Array.isArray(orders)
    ? orders.filter((order) => order?.delivery_status !== 'DIBATALKAN').length
    : 0
  const mobilePageSubtitle = isOrdersRoute
    ? `${activeOrderCount} pesanan aktif`
    : 'Stroberi Bedugul'

  const mainClassName = isMobileFocusRoute
    ? 'flex-1 mx-auto w-full max-w-6xl px-0 py-0 md:px-6 md:py-7'
    : 'flex-1 mx-auto w-full max-w-6xl px-4 pt-4 pb-24 md:px-6 md:pt-7 md:pb-8'

  const handleSwitchRole = () => {
    setRole(null)
    navigate('/')
  }

  return (
    <div className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] flex flex-col">
      {/* Top Bar Mobile (< md), tersembunyi pada rute layar fokus Keranjang & Checkout */}
      {!isMobileFocusRoute ? (
        <header className="md:hidden sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
          <div className="flex h-16 items-center justify-between gap-3 px-4">
            <div className="min-w-0 leading-tight">
              <span className="block text-[18px] font-bold tracking-tight text-[var(--text-primary)] truncate">
                {mobilePageTitle}
              </span>
              <span className="block text-[11px] text-[var(--text-secondary)] truncate">
                {mobilePageSubtitle}
              </span>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <Link
                to="/pembeli/checkout?view=cart"
                aria-label={`Keranjang (${totalItemCount} item)`}
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
              >
                <ShoppingCart className="w-5 h-5" />
                {totalItemCount > 0 ? (
                  <span className="absolute top-0.5 right-0 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-[var(--radius-pill)] bg-[var(--btn-primary-bg)] px-1 text-[10px] font-bold leading-none text-[var(--btn-primary-text)]">
                    {totalItemCount}
                  </span>
                ) : null}
              </Link>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleSwitchRole}
                className="px-3.5 py-2 text-xs font-semibold rounded-lg"
              >
                Keluar
              </Button>
            </div>
          </div>
        </header>
      ) : null}

      {/* Top Navbar Tablet (md sampai < lg) — 1 baris sticky */}
      <header className="hidden md:block lg:hidden sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="px-6">
          <div className="flex h-16 items-center justify-between gap-4">
            <Link to="/pembeli/katalog" className="shrink-0 leading-tight">
              <span className="block text-lg font-bold tracking-tight text-[var(--text-primary)]">
                ColdChain OS
              </span>
              <span className="block text-xs text-[var(--text-secondary)]">
                E-Katalog Pembeli
              </span>
            </Link>

            <nav
              aria-label="Navigasi Tablet Pembeli"
              className="flex items-center gap-6 h-full"
            >
              {BUYER_NAV_ITEMS.map((item) => (
                <NavLink
                  key={`tablet-${item.to}`}
                  to={item.to}
                  className={({ isActive }) => {
                    const active =
                      isActive ||
                      (item.to === '/pembeli/katalog' &&
                        (location.pathname.startsWith('/pembeli/checkout') ||
                          location.pathname.startsWith('/pembeli/keranjang')))
                    return [
                      'inline-flex items-center h-full px-2 text-sm whitespace-nowrap transition-colors border-b-2 -mb-px',
                      active
                        ? 'border-[var(--text-primary)] font-semibold text-[var(--text-primary)]'
                        : 'border-transparent font-normal text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    ].join(' ')
                  }}
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>

            <div className="flex items-center gap-3 shrink-0">
              <Link
                to="/pembeli/checkout?view=cart"
                aria-label={`Keranjang (${totalItemCount} item)`}
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
              >
                <ShoppingCart className="w-5 h-5" />
                {totalItemCount > 0 ? (
                  <span className="absolute top-0.5 right-0 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-[var(--radius-pill)] bg-[var(--btn-primary-bg)] px-1 text-[10px] font-bold leading-none text-[var(--btn-primary-text)]">
                    {totalItemCount}
                  </span>
                ) : null}
              </Link>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleSwitchRole}
                className="rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Keluar
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* Top Navbar Desktop (>= lg) — identik tanpa perubahan */}
      <header className="hidden lg:block sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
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

      <main className={mainClassName}>
        <Outlet />
      </main>

      {/* Bottom Navigation Bar Mobile (< md), tersembunyi pada rute layar fokus Keranjang & Checkout */}
      {!isMobileFocusRoute ? (
        <nav
          aria-label="Navigasi Bawah Pembeli"
          className="fixed bottom-0 inset-x-0 z-30 md:hidden border-t border-[var(--border-default)] bg-[var(--bg-surface)]"
        >
          <div className="grid grid-cols-2 h-[68px]">
            {MOBILE_BUYER_BOTTOM_NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className="flex flex-col items-center justify-center gap-1 px-2 py-1.5 text-center"
              >
                {({ isActive }) => (
                  <>
                    <span
                      aria-hidden="true"
                      className={[
                        'w-6 h-6 rounded-md transition-colors',
                        isActive
                          ? 'bg-[var(--text-primary)] border border-[var(--text-primary)]'
                          : 'bg-[var(--bg-surface)] border border-[var(--border-dashed)]',
                      ].join(' ')}
                    />
                    <span
                      className={[
                        'text-[11px] leading-tight truncate max-w-full',
                        isActive
                          ? 'font-bold text-[var(--text-primary)]'
                          : 'font-medium text-[var(--text-secondary)]',
                      ].join(' ')}
                    >
                      {item.label}
                    </span>
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      ) : null}
    </div>
  )
}
