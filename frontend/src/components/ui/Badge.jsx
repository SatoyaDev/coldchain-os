/**
 * Pill / badge label monokrom netral sesuai wireframe Komponen.
 */
export default function Badge({
  children,
  variant = 'neutral',
  uppercase = false,
  className = '',
}) {
  const variantClasses =
    variant === 'dark'
      ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
      : variant === 'outline'
        ? 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-default)]'
        : 'bg-[var(--badge-bg)] text-[var(--badge-text)]'

  return (
    <span
      className={[
        'inline-flex items-center justify-center rounded-[var(--radius-pill)] px-2.5 py-1 text-[11px] font-semibold tracking-wide whitespace-nowrap',
        uppercase ? 'uppercase' : '',
        variantClasses,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </span>
  )
}
