import { useLocation } from 'react-router-dom'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'

/**
 * Halaman placeholder monokrom rapi untuk irisan UI-2 s.d. UI-5
 * agar tidak pernah terjadi 404 saat navigasi dari Beranda/Navbar.
 */
export default function PlaceholderPage({
  sectionLabel = 'Pengelola Hub',
  title,
  description,
  sliceTag = 'UI Berikutnya',
  backTo = '/hub',
  backLabel = 'Kembali ke Beranda',
}) {
  const location = useLocation()
  const queryString = location.search

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            {sectionLabel}
          </p>
          <h1 className="mt-0.5 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            {title}
          </h1>
        </div>
        <Badge uppercase>{sliceTag}</Badge>
      </header>

      <section className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-dashed)] bg-[var(--bg-subtle)]/40 p-6 sm:p-8 space-y-4">
        <div className="space-y-1.5">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            Halaman dalam antrean pengerjaan ({sliceTag})
          </p>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)] max-w-2xl">
            {description ||
              `Rute ${location.pathname} sudah terdaftar pada mode wireframe monokrom dan siap diisi pada irisan pengerjaan berikutnya.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
          <Badge variant="outline">{location.pathname}</Badge>
          {queryString ? (
            <Badge variant="outline">Query: {queryString}</Badge>
          ) : null}
        </div>

        <div className="pt-2">
          <Button variant="secondary" size="sm" to={backTo}>
            {backLabel}
          </Button>
        </div>
      </section>
    </div>
  )
}
