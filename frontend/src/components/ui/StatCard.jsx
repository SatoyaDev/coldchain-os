/**
 * Kartu metrik KPI monokrom sesuai wireframe Beranda & Komponen.
 */
export default function StatCard({
  label,
  value,
  subtext,
  alertText = null,
  className = '',
}) {
  return (
    <div
      className={[
        'rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-5 py-4 flex flex-col justify-between',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <p className="text-xs font-medium text-[var(--text-secondary)]">
        {label}
      </p>
      <p className="mt-2 text-2xl sm:text-[26px] font-bold tracking-tight text-[var(--text-primary)] leading-tight">
        {value}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[var(--text-secondary)]">
        <span>{subtext}</span>
        {alertText ? (
          <span className="font-semibold text-[var(--text-primary)]">
            · {alertText}
          </span>
        ) : null}
      </div>
    </div>
  )
}
