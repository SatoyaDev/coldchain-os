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

export default function HubNavbar() {
  const { openDemoControl, setRole } = useAppData()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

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
    <header className="sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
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

          {/* Toggle Menu Mobile */}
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

      {/* Menu Mobile */}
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
  )
}
