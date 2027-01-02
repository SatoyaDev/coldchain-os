import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { HelpCircle } from 'lucide-react'

const OPEN_EVENT_NAME = 'taniberi:info-tooltip-open'
const VIEWPORT_MARGIN = 12
const OFFSET_PX = 8

/**
 * Tombol ikon tanda tanya (?) kontekstual yang reusable dan aman di semua perangkat.
 * - Klik/tap untuk buka/tutup (ramah iPhone/iPad) + dukungan keyboard (Enter/Space/Escape).
 * - Hanya 1 InfoTooltip terbuka pada satu waktu di seluruh halaman.
 * - Dirender lewat React Portal ke document.body dengan clamp koordinat viewport
 *   sehingga tidak pernah terpotong overflow-hidden maupun meluber keluar layar 393px.
 */
export default function InfoTooltip({
  title = '',
  content,
  label = '',
  className = '',
  iconClassName = 'w-[15px] h-[15px]',
}) {
  const tooltipId = useId()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef(null)
  const popoverRef = useRef(null)
  const arrowRef = useRef(null)

  const positionPopover = useCallback(() => {
    const triggerEl = triggerRef.current
    const popoverEl = popoverRef.current
    if (!triggerEl || !popoverEl) {
      return
    }

    const triggerRect = triggerEl.getBoundingClientRect()
    const viewportW = window.innerWidth
    const viewportH = window.innerHeight

    const maxWidth = Math.min(288, viewportW - VIEWPORT_MARGIN * 2)
    popoverEl.style.maxWidth = `${maxWidth}px`

    const popRect = popoverEl.getBoundingClientRect()
    const popW = popRect.width || maxWidth
    const popH = popRect.height || 80

    const triggerCenterX = triggerRect.left + triggerRect.width / 2
    const rawLeft = triggerCenterX - popW / 2
    const clampedLeft = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rawLeft, viewportW - popW - VIEWPORT_MARGIN)
    )

    const spaceBelow = viewportH - triggerRect.bottom - VIEWPORT_MARGIN
    const spaceAbove = triggerRect.top - VIEWPORT_MARGIN
    const placeBelow =
      spaceBelow >= popH + OFFSET_PX || spaceBelow >= spaceAbove

    let top
    if (placeBelow) {
      top = Math.min(
        triggerRect.bottom + OFFSET_PX,
        Math.max(VIEWPORT_MARGIN, viewportH - popH - VIEWPORT_MARGIN)
      )
    } else {
      top = Math.max(VIEWPORT_MARGIN, triggerRect.top - popH - OFFSET_PX)
    }

    popoverEl.style.left = `${Math.round(clampedLeft)}px`
    popoverEl.style.top = `${Math.round(top)}px`
    popoverEl.style.visibility = 'visible'

    if (arrowRef.current) {
      const arrowX = Math.max(
        14,
        Math.min(triggerCenterX - clampedLeft, popW - 14)
      )
      arrowRef.current.style.left = `${Math.round(arrowX)}px`
      arrowRef.current.dataset.placement = placeBelow ? 'bottom' : 'top'
    }
  }, [])

  // Tutup otomatis jika InfoTooltip lain dibuka
  useEffect(() => {
    const handleOtherOpen = (event) => {
      if (event?.detail?.id !== tooltipId) {
        setOpen(false)
      }
    }
    window.addEventListener(OPEN_EVENT_NAME, handleOtherOpen)
    return () => window.removeEventListener(OPEN_EVENT_NAME, handleOtherOpen)
  }, [tooltipId])

  useLayoutEffect(() => {
    if (!open) {
      return undefined
    }
    positionPopover()
    window.addEventListener('resize', positionPopover)
    window.addEventListener('scroll', positionPopover, true)
    return () => {
      window.removeEventListener('resize', positionPopover)
      window.removeEventListener('scroll', positionPopover, true)
    }
  }, [open, positionPopover])

  useEffect(() => {
    if (!open) {
      return undefined
    }

    const handlePointerDown = (event) => {
      const target = event.target
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return
      }
      setOpen(false)
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  if (!content) {
    return null
  }

  const ariaLabel =
    label || (title ? `Penjelasan tentang ${title}` : 'Penjelasan tambahan')

  const handleToggle = (event) => {
    event.stopPropagation()
    setOpen((prev) => {
      const next = !prev
      if (next) {
        window.dispatchEvent(
          new CustomEvent(OPEN_EVENT_NAME, { detail: { id: tooltipId } })
        )
      }
      return next
    })
  }

  const popoverNode =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            id={tooltipId}
            role="tooltip"
            style={{ visibility: 'hidden' }}
            onClick={(event) => event.stopPropagation()}
            className="tb-popover-enter fixed z-[46] w-max rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-left shadow-lg"
          >
            <span
              ref={arrowRef}
              aria-hidden="true"
              data-placement="bottom"
              className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 rotate-45 border-[var(--border)] bg-[var(--bg-surface)] data-[placement=bottom]:-top-[6px] data-[placement=bottom]:border-t data-[placement=bottom]:border-l data-[placement=top]:-bottom-[6px] data-[placement=top]:border-b data-[placement=top]:border-r"
            />
            {title ? (
              <p className="text-[12px] font-semibold leading-snug text-[var(--text-primary)] mb-1">
                {title}
              </p>
            ) : null}
            <p className="text-[12px] font-normal leading-relaxed text-[var(--text-secondary)]">
              {content}
            </p>
          </div>,
          document.body
        )
      : null

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={open ? tooltipId : undefined}
        className={[
          'inline-flex items-center justify-center rounded-full p-0.5 transition-colors align-middle shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--teal)]',
          open
            ? 'bg-[var(--info-bg)] text-[var(--teal)]'
            : 'text-[var(--text-secondary)]/75 hover:bg-[var(--bg-subtle)] hover:text-[var(--teal)]',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <HelpCircle
          aria-hidden="true"
          className={iconClassName}
          strokeWidth={2}
        />
      </button>
      {popoverNode}
    </>
  )
}
