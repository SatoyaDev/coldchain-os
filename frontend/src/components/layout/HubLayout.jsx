import { Outlet, useLocation } from 'react-router-dom'
import DemoControlModal from './DemoControlModal'
import HubNavbar from './HubNavbar'

export default function HubLayout() {
  const location = useLocation()
  const isSetoranFocusRoute =
    location.pathname === '/hub/input-setoran' ||
    location.pathname.startsWith('/hub/input-setoran/') ||
    location.pathname === '/hub/setoran' ||
    location.pathname.startsWith('/hub/setoran/')
  const isNegosiasiFocusRoute =
    location.pathname === '/hub/negosiasi' ||
    location.pathname.startsWith('/hub/negosiasi/')

  const mainClassName = isSetoranFocusRoute
    ? 'flex-1 mx-auto w-full max-w-6xl px-0 py-0 md:px-6 md:py-7'
    : isNegosiasiFocusRoute
      ? 'flex-1 mx-auto w-full max-w-6xl px-0 py-0 md:px-6 md:pt-7 md:pb-8'
      : 'flex-1 mx-auto w-full max-w-6xl px-4 pt-4 pb-24 md:px-6 md:pt-7 md:pb-8'

  return (
    <div className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] flex flex-col">
      <HubNavbar />
      <main className={mainClassName}>
        <Outlet />
      </main>
      <DemoControlModal />
    </div>
  )
}
