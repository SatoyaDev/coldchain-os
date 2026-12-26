import Badge from '../ui/Badge'

/**
 * Banner peringatan kapasitas cold storage dari field top-level `capacity_warning`
 * pada respons GET /api/environment (§5.8). Teks ditampilkan apa adanya tanpa diurai.
 */
export default function CapacityWarningBanner({ message, className = '' }) {
  if (typeof message !== 'string' || !message.trim()) {
    return null
  }

  return (
    <div
      role="alert"
      className={[
        'rounded-xl lg:rounded-[var(--radius-lg)] border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] px-4 py-3 flex items-start sm:items-center gap-3',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Badge
        variant="outline"
        uppercase
        className="bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-primary)] shrink-0 mt-0.5 sm:mt-0"
      >
        PERINGATAN KAPASITAS
      </Badge>
      <p className="text-xs sm:text-sm leading-relaxed text-[var(--text-primary)]">
        {message}
      </p>
    </div>
  )
}
