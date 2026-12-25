/**
 * Penanda AI sesuai wireframe: pill gelap "AI" + teks
 * "AI merekomendasikan, Anda memutuskan" dalam bingkai garis putus-putus.
 */
export default function AiBadge({
  text = 'AI merekomendasikan, Anda memutuskan',
  className = '',
}) {
  return (
    <div
      className={[
        'inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-dashed border-[var(--border-dashed)] bg-[var(--bg-surface)] px-2.5 py-1.5',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <span className="inline-flex items-center justify-center rounded-[var(--radius-sm)] bg-[var(--btn-primary-bg)] px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-[var(--btn-primary-text)] leading-none">
        AI
      </span>
      <span className="text-xs font-medium text-[var(--text-primary)]">
        {text}
      </span>
    </div>
  )
}
