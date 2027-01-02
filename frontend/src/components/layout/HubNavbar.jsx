import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAppData } from '../../context/AppDataContext'
import BrandLogo from '../ui/BrandLogo'
import InboxBell from '../ui/InboxBell'

const HUB_NAV_ITEMS = [
  {
    label: 'Beranda',
    to: '/hub',
    end: true,
    extraPaths: ['/hub/negosiasi'],
  },
  {
    label: 'Input Setoran',
    to: '/hub/input-setoran',
    matchPaths: ['/hub/input-setoran', '/hub/setoran'],
    end: false,
  },
  { label: 'Stok', to: '/hub/stok', end: false },
  { label: 'Rencana', to: '/hub/rencana', end: false },
  { label: 'Operasional', to: '/hub/operasional', end: false },
  { label: 'Kas & Dampak', to: '/hub/dampak', end: false },
]

export default function HubNavbar() {
  const { openDemoControl, setRole } = useAppData()
  const navigate = useNavigate()
  const location = useLocation()

  const handleSwitchRole = () => {
    setRole(null)
    navigate('/')
  }

  const handleOpenDemo = () => {
    openDemoControl()
  }

  const isNavItemActive = (item, routerIsActive) => {
    if (Array.isArray(item.matchPaths)) {
      return item.matchPaths.some(
        (prefix) =>
          location.pathname === prefix ||
          location.pathname.startsWith(`${prefix}/`)
      )
    }
    if (Array.isArray(item.extraPaths)) {
      const matchedExtra = item.extraPaths.some(
        (prefix) =>
          location.pathname === prefix ||
          location.pathname.startsWith(`${prefix}/`)
      )
      if (matchedExtra) {
        return true
      }
    }
    return routerIsActive
  }

  return (
    <>
      {/* Mobile App Shell Header 2 Baris (< md) sesuai Figma High-Fi (2128:120) */}
      <header className="md:hidden sticky top-0 z-30 border-b border-[#D8DCE2] bg-white">
        <div className="flex h-14 items-center justify-between gap-3 px-4">
          <Link to="/hub" className="shrink-0">
            <BrandLogo
              iconClassName="w-[19px] h-[21px]"
              textClassName="text-[16px] font-bold tracking-[-0.015em] text-[#141A21]"
            />
          </Link>

          <div className="flex items-center gap-2 shrink-0">
            <InboxBell
              role="hub"
              buttonClassName="h-8 w-8 border border-[var(--border)] bg-[var(--bg-surface)]"
              iconClassName="w-[17px] h-[17px]"
            />
            <button
              type="button"
              onClick={handleOpenDemo}
              className="h-8 rounded-lg bg-[#004E5E] hover:bg-[#003A46] px-2.5 text-[12px] font-semibold tracking-[0.1px] text-white transition-colors whitespace-nowrap"
            >
              Mode Demo
            </button>
            <button
              type="button"
              onClick={handleSwitchRole}
              className="h-8 rounded-lg bg-[#004E5E] hover:bg-[#003A46] px-3 text-[12px] font-semibold tracking-[0.1px] text-white transition-colors whitespace-nowrap"
            >
              Keluar
            </button>
          </div>
        </div>

        <nav
          aria-label="Navigasi Mobile Pengelola Hub"
          className="border-t border-[#D8DCE2] flex items-center gap-5 overflow-x-auto no-scrollbar px-4"
        >
          {HUB_NAV_ITEMS.map((item) => (
            <NavLink
              key={`mobile-${item.to}`}
              to={item.to}
              end={item.end}
              className={({ isActive }) => {
                const active = isNavItemActive(item, isActive)
                return [
                  'relative inline-flex h-12 items-center text-[13px] whitespace-nowrap shrink-0 transition-colors',
                  active
                    ? 'font-semibold text-[#141A21]'
                    : 'font-medium text-[#44474B] hover:text-[#141A21]',
                ].join(' ')
              }}
            >
              {({ isActive }) => {
                const active = isNavItemActive(item, isActive)
                return (
                  <>
                    <span>{item.label}</span>
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-full bg-[#004E5E]"
                      />
                    ) : null}
                  </>
                )
              }}
            </NavLink>
          ))}
        </nav>
      </header>

      {/* Top Navbar Tablet 1 Baris (md sampai < lg) sesuai Figma High-Fi (2187:77) */}
      <header className="hidden md:block lg:hidden sticky top-0 z-30 h-16 border-b border-[#D8DCE2] bg-white">
        <div className="flex h-full w-full items-center justify-between gap-2 px-4">
          <Link to="/hub" className="shrink-0">
            <BrandLogo
              iconClassName="w-[19px] h-[21px]"
              textClassName="text-[15px] font-bold tracking-[-0.015em] text-[#141A21]"
            />
          </Link>

          <nav
            aria-label="Navigasi Tablet Pengelola Hub"
            className="min-w-0 flex items-center gap-3 overflow-x-auto no-scrollbar px-4 py-1"
          >
            {HUB_NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => {
                  const active = isNavItemActive(item, isActive)
                  return [
                    'inline-flex items-center text-[12.5px] whitespace-nowrap shrink-0 transition-colors',
                    active
                      ? 'font-semibold text-[#141A21]'
                      : 'font-medium text-[#44474B] hover:text-[#141A21]',
                  ].join(' ')
                }}
              >
                {({ isActive }) => {
                  const active = isNavItemActive(item, isActive)
                  return (
                    <span
                      className={
                        active
                          ? 'underline decoration-[#004E5E] decoration-[3px] underline-offset-[5px]'
                          : ''
                      }
                    >
                      {item.label}
                    </span>
                  )
                }}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <InboxBell
              role="hub"
              buttonClassName="h-8 w-8 border border-[var(--border)] bg-[var(--bg-surface)]"
              iconClassName="w-[17px] h-[17px]"
            />
            <button
              type="button"
              onClick={handleOpenDemo}
              className="h-8 rounded-lg bg-[#004E5E] hover:bg-[#003A46] px-3 text-[12px] font-semibold tracking-[0.1px] text-white transition-colors whitespace-nowrap"
            >
              Mode Demo
            </button>
            <button
              type="button"
              onClick={handleSwitchRole}
              className="h-8 rounded-lg bg-[#004E5E] hover:bg-[#003A46] px-3.5 text-[12px] font-semibold tracking-[0.1px] text-white transition-colors whitespace-nowrap"
            >
              Keluar
            </button>
          </div>
        </div>
      </header>

      {/* Top Navbar Desktop (>= lg) sesuai Pengelola — Beranda (Berry Slate) */}
      <header className="hidden lg:block sticky top-0 z-30 h-16 border-b border-[#D8DCE2] bg-white">
        <div className="mx-auto flex h-full max-w-[1240px] items-center justify-between gap-6 px-6">
          {/* Kiri: BerryMark + TaniBeri satu baris bersih */}
          <Link to="/hub" className="shrink-0">
            <BrandLogo
              iconClassName="w-[20px] h-[22px]"
              textClassName="text-[16px] font-bold tracking-[-0.015em] text-[#141A21]"
            />
          </Link>

          {/* Tengah: 6 tautan menu */}
          <nav
            aria-label="Navigasi Pengelola Hub"
            className="flex items-center gap-7"
          >
            {HUB_NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => {
                  const active = isNavItemActive(item, isActive)
                  return [
                    'inline-flex items-center text-[14px] transition-colors whitespace-nowrap',
                    active
                      ? 'font-semibold text-[#141A21]'
                      : 'font-medium text-[#44474B] hover:text-[#141A21]',
                  ].join(' ')
                }}
              >
                {({ isActive }) => {
                  const active = isNavItemActive(item, isActive)
                  return (
                    <span
                      className={
                        active
                          ? 'underline decoration-[#004E5E] decoration-[3px] underline-offset-[5px]'
                          : ''
                      }
                    >
                      {item.label}
                    </span>
                  )
                }}
              </NavLink>
            ))}
          </nav>

          {/* Kanan: Inbox + Mode Demo + Keluar (#004E5E) konsisten di semua halaman Pengelola */}
          <div className="flex items-center gap-2.5 shrink-0">
            <InboxBell
              role="hub"
              buttonClassName="h-9 w-9 border border-[var(--border)] bg-[var(--bg-surface)]"
              iconClassName="w-[18px] h-[18px]"
            />
            <button
              type="button"
              onClick={handleOpenDemo}
              className="rounded-lg border border-[#D8DCE2] bg-white px-3.5 py-2 text-[12px] font-semibold tracking-[0.1px] text-[#141A21] hover:bg-[#EFF1F4] transition-colors"
            >
              Mode Demo
            </button>
            <button
              type="button"
              onClick={handleSwitchRole}
              className="rounded-lg bg-[#004E5E] hover:bg-[#003A46] px-4 py-2 text-[12px] font-semibold tracking-[0.1px] text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#004E5E]"
            >
              Keluar
            </button>
          </div>
        </div>
      </header>
    </>
  )
}
