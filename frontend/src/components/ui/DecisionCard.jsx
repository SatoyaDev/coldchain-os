import AiBadge from './AiBadge'
import Badge from './Badge'

/**
 * Kartu keputusan Beranda Pengelola Hub:
 * - variant="ai": bingkai garis putus-putus (--border-dashed) + AiBadge
 * - variant="task": bingkai garis solid (--border-default) untuk tugas pengelola
 */
export default function DecisionCard({
  variant = 'task',
  title,
  badge,
  description,
  actions,
  className = '',
}) {
  const isAi = variant === 'ai'

  return (
    <article
      className={[
        'rounded-[var(--radius-lg)] p-5 bg-[var(--bg-surface)] flex flex-col justify-between gap-4',
        isAi
          ? 'border border-dashed border-[var(--border-dashed)] bg-[var(--bg-subtle)]/35'
          : 'border border-[var(--border-default)]',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="space-y-3">
        {isAi ? <AiBadge /> : null}

        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-bold text-[var(--text-primary)] leading-snug">
            {title}
          </h3>
          {badge ? (
            <Badge uppercase className="shrink-0">
              {badge}
            </Badge>
          ) : null}
        </div>

        <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
          {description}
        </p>
      </div>

      {actions ? (
        <div className="pt-1 flex flex-wrap items-center justify-end gap-2.5">
          {actions}
        </div>
      ) : null}
    </article>
  )
}
