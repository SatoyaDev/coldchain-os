import { useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Menu, X } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import Button from '../ui/Button'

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

const MOBILE_BOTTOM_NAV_ITEMS = [
  {
    label: 'Beranda',
    to: '/hub',
    end: true,
    extraPaths: ['/hub/negosiasi'],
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  const isMobileFocusRoute =
    location.pathname === '/hub/input-setoran' ||
    location.pathname.startsWith('/hub/input-setoran/') ||
    location.pathname === '/hub/setoran' ||
    location.pathname.startsWith('/hub/setoran/') ||
    location.pathname === '/hub/negosiasi' ||
    location.pathname.startsWith('/hub/negosiasi/')

  const handleSwitchRole = () => {
    setRole(null)
    setMobileMenuOpen(false)
    navigate('/')
  }

  const handleOpenDemo = () => {
    setMobileMenuOpen(false)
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
      {/* Top Bar Mobile (< md), tersembunyi di halaman layar fokus (Input Setoran & Negosiasi) */}
      {!isMobileFocusRoute ? (
        <header className="md:hidden sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
          <div className="flex h-16 items-center justify-between gap-3 px-4">
            <Link to="/hub" className="shrink-0 leading-tight">
              <span className="block text-[18px] font-bold tracking-tight text-[var(--text-primary)]">
                ColdChain OS
              </span>
              <span className="block text-[11px] text-[var(--text-secondary)]">
                Hub Stroberi Bedugul
              </span>
            </Link>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="secondary"
                size="sm"
                onClick={handleOpenDemo}
                className="px-3.5 py-2 text-xs font-semibold rounded-lg"
              >
                Demo
              </Button>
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

      {/* Top Navbar Desktop (>= md) — identik tanpa perubahan */}
      <header className="hidden md:block sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex h-16 items-center justify-between gap-4">
            {/* Kiri: Brand & Subjudul */}
            <Link to="/hub" className="shrink-0 leading-tight">
              <span className="block text-base font-bold tracking-tight text-[var(--text-primary)]">
                ColdChain OS
              </span>
              <span className="block text-[11px] text-[var(--text-secondary)]">
                Hub Stroberi Bedugul
              </span>
            </Link>

            {/* Tengah: 6 Tab Navigasi Desktop */}
            <nav
              aria-label="Navigasi Pengelola Hub"
              className="hidden lg:flex items-center gap-1 h-full"
            >
              {HUB_NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => {
                    const active = isNavItemActive(item, isActive)
                    return [
                      'relative inline-flex items-center h-full px-3 text-sm transition-colors whitespace-nowrap',
                      active
                        ? 'font-semibold text-[var(--text-primary)] after:content-[""] after:absolute after:left-1 after:right-1 after:bottom-0 after:h-[2px] after:bg-[var(--text-primary)]'
                        : 'font-normal text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    ].join(' ')
                  }}
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>

            {/* Kanan: 2 Tombol Outline Desktop */}
            <div className="hidden lg:flex items-center gap-2 shrink-0">
              <Button variant="secondary" size="sm" onClick={handleOpenDemo}>
                Demo
              </Button>
              <Button variant="secondary" size="sm" onClick={handleSwitchRole}>
                Keluar
              </Button>
            </div>

            {/* Toggle Menu Tablet (md..lg) */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Tutup menu' : 'Buka menu'}
              className="lg:hidden inline-flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-default)] p-2 text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              {mobileMenuOpen ? (
                <X className="w-5 h-5" />
              ) : (
                <Menu className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>

        {/* Menu Drawer Tablet (md..lg) */}
        {mobileMenuOpen ? (
          <div className="lg:hidden border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 space-y-3">
            <nav
              aria-label="Navigasi Mobile Pengelola Hub"
              className="flex flex-col gap-1"
            >
              {HUB_NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) => {
                    const active = isNavItemActive(item, isActive)
                    return [
                      'rounded-[var(--radius-md)] px-3 py-2 text-sm transition-colors',
                      active
                        ? 'bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]',
                    ].join(' ')
                  }}
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>

            <div className="pt-2 border-t border-[var(--border-default)] flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                onClick={handleOpenDemo}
              >
                Demo
              </Button>
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                onClick={handleSwitchRole}
              >
                Keluar
              </Button>
            </div>
          </div>
        ) : null}
      </header>

      {/* Bottom Navigation Bar Mobile (< md), tersembunyi di halaman layar fokus (Input Setoran & Negosiasi) */}
      {!isMobileFocusRoute ? (
        <nav
          aria-label="Navigasi Bawah Pengelola Hub"
          className="fixed bottom-0 inset-x-0 z-30 md:hidden border-t border-[var(--border-default)] bg-[var(--bg-surface)]"
        >
          <div className="grid grid-cols-5 h-[68px]">
            {MOBILE_BOTTOM_NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className="flex flex-col items-center justify-center gap-1 px-1 py-1.5 text-center"
              >
                {({ isActive }) => {
                  const active = isNavItemActive(item, isActive)
                  return (
                    <>
                      <span
                        aria-hidden="true"
                        className={[
                          'w-6 h-6 rounded-md transition-colors',
                          active
                            ? 'bg-[var(--btn-primary-bg)] border border-[var(--btn-primary-bg)]'
                            : 'bg-[var(--bg-surface)] border border-[var(--border-dashed)]',
                        ].join(' ')}
                      />
                      <span
                        className={[
                          'text-[10px] leading-tight truncate max-w-full',
                          active
                            ? 'font-bold text-[var(--text-primary)]'
                            : 'font-medium text-[var(--text-secondary)]',
                        ].join(' ')}
                      >
                        {item.label}
                      </span>
                    </>
                  )
                }}
              </NavLink>
            ))}
          </div>
        </nav>
      ) : null}
    </>
  )
}
