import { Outlet } from 'react-router-dom'
import DemoControlModal from './DemoControlModal'
import HubNavbar from './HubNavbar'

export default function HubLayout() {
  return (
    <div className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] flex flex-col">
      <HubNavbar />
      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-7">
        <Outlet />
      </main>
      <DemoControlModal />
    </div>
  )
}
