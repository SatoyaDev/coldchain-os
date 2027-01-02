import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ShoppingCart } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import { useCart } from '../../context/CartContext'
import { useRoleHistory } from '../../hooks/useRoleHistory'
import BrandLogo from '../ui/BrandLogo'
import InboxBell from '../ui/InboxBell'
import RoleBackButton from '../ui/RoleBackButton'
import DemoControlModal from './DemoControlModal'

const BUYER_NAV_ITEMS = [
  { label: 'Katalog', to: '/pembeli/katalog' },
  { label: 'Pesanan Saya', to: '/pembeli/pesanan' },
]

/**
 * Layout Berry Slate untuk rute Pembeli (/pembeli/*).
 * Mobile (< md): top header 2 baris konsisten di semua layar (Figma 2157:76, 2157:156, 2157:236, 2157:325, 2157:408).
 * Tablet & Desktop (>= md): top navbar 1 baris (Figma desktop high-fi).
 */
export default function BuyerLayout() {
  const { setRole, closeDemoControl } = useAppData()
  const { totalItemCount } = useCart()
  const location = useLocation()
  const navigate = useNavigate()
  const { canGoBack, goBack } = useRoleHistory('/pembeli')

  const isDesktopFocusRoute =
    location.pathname === '/pembeli/checkout' ||
    location.pathname.startsWith('/pembeli/checkout/') ||
    location.pathname === '/pembeli/keranjang' ||
    location.pathname.startsWith('/pembeli/keranjang/')

  const mainClassName = isDesktopFocusRoute
    ? 'flex-1 mx-auto w-full max-w-6xl px-4 py-4 md:px-12 lg:px-6 md:py-8'
    : 'flex-1 mx-auto w-full max-w-6xl px-4 py-4 md:px-12 lg:px-6 md:pt-8 md:pb-12'

  const handleSwitchRole = () => {
    closeDemoControl()
    setRole(null)
    navigate('/')
  }

  const isCatalogNavActive = (item, routerIsActive) =>
    routerIsActive ||
    (item.to === '/pembeli/katalog' &&
      location.pathname.startsWith('/pembeli/checkout'))

  return (
    <div className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] flex flex-col">
      {/* Top Header 2 Baris Mobile (< md) — tampil di semua halaman Pembeli tanpa bottom nav */}
      <header className="md:hidden sticky top-0 z-30 border-b border-[#E2E8F0] bg-white">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5">
          <Link to="/pembeli/katalog" className="shrink-0">
            <BrandLogo
              iconClassName="w-[20px] h-[20px]"
              textClassName="text-[15px] font-semibold leading-[22px] text-[#141A21]"
            />
          </Link>

          <div className="flex items-center gap-2 shrink-0">
            <InboxBell
              role="buyer"
              buttonClassName="h-[37px] w-[38px] bg-[var(--bg-surface)]"
              iconClassName="w-5 h-5"
            />
            <Link
              to="/pembeli/keranjang"
              aria-label={`Keranjang (${totalItemCount} item)`}
              className="relative inline-flex h-[37px] w-[42px] items-center justify-center rounded-[8px] bg-white text-[#141A21] hover:bg-[#EFF1F4] transition-colors"
            >
              <ShoppingCart className="w-5 h-5" strokeWidth={1.9} />
              {totalItemCount > 0 ? (
                <span className="absolute -top-1 -right-1 inline-flex min-w-[20px] h-[20px] items-center justify-center rounded-full bg-[#004E5E] px-1.5 text-[12px] font-semibold leading-none text-white tabular-nums">
                  {totalItemCount}
                </span>
              ) : null}
            </Link>

            <button
              type="button"
              onClick={handleSwitchRole}
              className="inline-flex h-[32px] min-w-[74px] items-center justify-center rounded-[8px] bg-[#004E5E] hover:bg-[#003A46] px-4 text-[12px] font-semibold leading-[16px] tracking-[0.1px] text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#004E5E]"
            >
              Keluar
            </button>
          </div>
        </div>

        <nav
          aria-label="Navigasi Pembeli Mobile"
          className="flex items-start gap-6 px-4"
        >
          {BUYER_NAV_ITEMS.map((item) => (
            <NavLink
              key={`mobile-tab-${item.to}`}
              to={item.to}
              className="flex flex-col gap-2 pt-2.5 whitespace-nowrap text-[14px] leading-none transition-colors"
            >
              {({ isActive }) => (
                <>
                  <span
                    className={
                      isActive
                        ? 'font-semibold text-[#141A21]'
                        : 'font-medium text-[#44474B]'
                    }
                  >
                    {item.label}
                  </span>
                  <span
                    aria-hidden="true"
                    className={
                      isActive
                        ? 'h-[3px] w-full bg-[#004E5E]'
                        : 'h-[2px] w-full bg-transparent'
                    }
                  />
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </header>

      {/* Top Navbar Tablet & Desktop (>= md) — putih bersih Berry Slate */}
      <header className="hidden md:block sticky top-0 z-30 h-16 border-b border-[#D8DCE2] lg:border-[#E2E8F0] bg-white">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-6 px-9 lg:px-6">
          {/* Tablet (md): Logo + gap 80px + Nav dalam 1 grup kiri; Desktop (lg+): 3 grup tersebar rata */}
          <div className="flex items-center gap-[80px] lg:contents">
            {/* Kiri: Logo Stroberi + TaniBeri */}
            <Link to="/pembeli/katalog" className="shrink-0">
              <BrandLogo
                iconClassName="w-[22px] h-[22px] lg:w-[20px] lg:h-[22px]"
                textClassName="text-[15px] font-semibold leading-[15px] tracking-normal lg:text-[16px] lg:font-bold lg:leading-normal lg:tracking-[-0.015em] text-[#141A21]"
              />
            </Link>

            {/* Tengah (Desktop) / Kiri dekat logo (Tablet): Katalog & Pesanan Saya */}
            <nav
              aria-label="Navigasi Pembeli"
              className="flex items-center gap-6 lg:gap-7"
            >
              {BUYER_NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) => {
                    const active = isCatalogNavActive(item, isActive)
                    return [
                      'inline-flex items-center text-[14px] whitespace-nowrap transition-colors',
                      active
                        ? 'font-semibold text-[#141A21]'
                        : 'font-medium lg:font-normal text-[#44474B] hover:text-[#141A21]',
                    ].join(' ')
                  }}
                >
                  {({ isActive }) => {
                    const active = isCatalogNavActive(item, isActive)
                    return (
                      <span
                        className={
                          active
                            ? 'border-b-[3px] border-[#004E5E] pb-[3px] lg:border-b-2 lg:pb-1'
                            : 'border-b-[3px] border-transparent pb-[3px] lg:border-b-2 lg:pb-1'
                        }
                      >
                        {item.label}
                      </span>
                    )
                  }}
                </NavLink>
              ))}
            </nav>
          </div>

          {/* Kanan: Inbox + Ikon Keranjang + Badge Deep Teal + Tombol Keluar Deep Teal */}
          <div className="flex items-center gap-2.5 lg:gap-3 shrink-0">
            <InboxBell
              role="buyer"
              buttonClassName="h-[37px] w-[40px] lg:h-10 lg:w-10"
              iconClassName="w-5 h-5"
            />
            <Link
              to="/pembeli/keranjang"
              aria-label={`Keranjang (${totalItemCount} item)`}
              className="relative inline-flex h-[37px] w-[45px] lg:h-10 lg:w-10 items-center justify-center rounded-[8px] lg:rounded-lg text-[#141A21] hover:bg-[#EFF1F4] transition-colors"
            >
              <ShoppingCart className="w-5 h-5" strokeWidth={1.9} />
              {totalItemCount > 0 ? (
                <span className="absolute -top-[5px] -right-[5px] lg:top-0.5 lg:right-0 inline-flex min-w-[20px] h-[20px] lg:min-w-[18px] lg:h-[18px] items-center justify-center rounded-full bg-[#004E5E] px-1.5 lg:px-1 font-sans text-[12px] lg:font-mono lg:text-[10px] font-semibold leading-none text-white tabular-nums">
                  {totalItemCount}
                </span>
              ) : null}
            </Link>

            <button
              type="button"
              onClick={handleSwitchRole}
              className="inline-flex h-[32px] min-w-[74px] lg:h-auto lg:min-w-0 items-center justify-center rounded-[8px] lg:rounded-lg bg-[#004E5E] hover:bg-[#003A46] px-4 py-1 lg:px-5 lg:py-2 text-[12px] tracking-[0.1px] lg:text-[13px] lg:tracking-normal font-semibold text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#004E5E]"
            >
              Keluar
            </button>
          </div>
        </div>
      </header>

      <main className={mainClassName}>
        {canGoBack ? (
          <div className="mb-2.5 md:mb-3">
            <RoleBackButton canGoBack={canGoBack} onBack={goBack} />
          </div>
        ) : null}
        <Outlet />
      </main>
      <DemoControlModal variant="buyer" />
    </div>
  )
}
