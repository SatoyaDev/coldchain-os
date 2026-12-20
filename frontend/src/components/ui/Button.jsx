import { Link } from 'react-router-dom'

/**
 * Tombol dasar mode wireframe monokrom:
 * - primary: solid gelap (--btn-primary-bg / --btn-primary-text)
 * - secondary: outline putih (--bg-surface / --text-primary / --border-default)
 */
export default function Button({
  children,
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  to,
  href,
  target,
  rel,
  type = 'button',
  disabled = false,
  loading = false,
  className = '',
  onClick,
  ...rest
}) {
  const isDisabled = disabled || loading

  const baseClasses = [
    'inline-flex items-center justify-center gap-2 font-medium transition-colors select-none',
    'rounded-[var(--radius-md)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text-primary)]',
    size === 'sm' ? 'px-3.5 py-2 text-xs' : 'px-4 py-2.5 text-sm',
    fullWidth ? 'w-full' : '',
    isDisabled ? 'opacity-50 cursor-not-allowed' : '',
  ]

  const variantClasses =
    variant === 'secondary'
      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
      : variant === 'outline'
        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-default)] hover:bg-[var(--bg-subtle)] hover:border-[var(--border-dashed)]'
        : 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border border-[var(--btn-primary-bg)] hover:opacity-90'

  const combined = [...baseClasses, variantClasses, className]
    .filter(Boolean)
    .join(' ')

  if (to && !isDisabled) {
    return (
      <Link to={to} className={combined} onClick={onClick} {...rest}>
        {children}
      </Link>
    )
  }

  if (href && !isDisabled) {
    return (
      <a
        href={href}
        target={target}
        rel={rel || (target === '_blank' ? 'noopener noreferrer' : undefined)}
        className={combined}
        onClick={onClick}
        {...rest}
      >
        {children}
      </a>
    )
  }

  return (
    <button
      type={type}
      disabled={isDisabled}
      onClick={onClick}
      className={combined}
      {...rest}
    >
      {loading ? 'Memproses...' : children}
    </button>
  )
}
