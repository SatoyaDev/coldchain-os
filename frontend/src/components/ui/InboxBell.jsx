import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  ClipboardList,
  Inbox,
  Package,
  Truck,
} from 'lucide-react'
import { useInbox } from '../../context/InboxContext'
import { formatWitaTime } from '../../utils/formatters'

const VIEWPORT_MARGIN = 12
const PANEL_DESKTOP_WIDTH = 380
const MOBILE_BREAKPOINT = 640

function formatNotificationTime(item, simulatedNowIso, nowMs) {
  if (item.source === 'activity' && item.recordedAtMs) {
    const diffSec = Math.max(0, Math.floor((nowMs - item.recordedAtMs) / 1000))
    if (diffSec < 60) {
      return 'Baru saja'
    }
    const diffMin = Math.floor(diffSec / 60)
    if (diffMin < 60) {
      return `${diffMin} mnt lalu`
    }
    const diffHours = Math.floor(diffMin / 60)
    if (diffHours < 24) {
      return `${diffHours} jam lalu`
    }
    return formatWitaTime(item.timestamp)
  }

  if (!item.timestamp) {
    return ''
  }

  const targetMs = new Date(item.timestamp).getTime()
  const refMs = simulatedNowIso ? new Date(simulatedNowIso).getTime() : nowMs
  if (!Number.isFinite(targetMs)) {
    return ''
  }

  if (Number.isFinite(refMs)) {
    const diffMin = Math.floor((refMs - targetMs) / 60000)
    if (diffMin >= 0 && diffMin < 2) {
      return 'Baru saja'
    }
    if (diffMin >= 2 && diffMin < 60) {
      return `${diffMin} mnt lalu`
    }
    const diffHours = Math.floor(diffMin / 60)
    if (diffHours >= 1 && diffHours < 24) {
      return `${diffHours} jam lalu`
    }
    const diffDays = Math.floor(diffHours / 24)
    if (diffDays >= 1 && diffDays <= 7) {
      return `${diffDays} hari lalu`
    }
  }

  return formatWitaTime(item.timestamp)
}

function getNotificationMeta(type) {
  switch (type) {
    case 'alert':
      return {
        Icon: AlertTriangle,
        badgeClass: 'bg-[var(--berry-soft)] text-[var(--berry)]',
      }
    case 'warning':
      return {
        Icon: AlertTriangle,
        badgeClass:
          'bg-[var(--warn-bg)] text-[var(--warn-text)] border border-[var(--warn-border)]/70',
      }
    case 'success':
      return {
        Icon: CheckCircle2,
        badgeClass: 'bg-[var(--info-bg)] text-[var(--teal)]',
      }
    case 'plan':
      return {
        Icon: Truck,
        badgeClass: 'bg-[var(--info-bg)] text-[var(--teal)]',
      }
    case 'order':
      return {
        Icon: ClipboardList,
        badgeClass: 'bg-[var(--bg-subtle)] text-[var(--teal)]',
      }
    case 'stock':
      return {
        Icon: Package,
        badgeClass: 'bg-[var(--bg-subtle)] text-[var(--text-primary)]',
      }
    default:
      return {
        Icon: Bell,
        badgeClass: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
      }
  }
}

/**
 * Tombol lonceng + panel Inbox Aktivitas responsif (Desktop popover / Mobile full-width safe panel).
 * Seluruh warna & animasi menggunakan token CSS terpusat di index.css.
 */
export default function InboxBell({
  role = 'hub',
  buttonClassName = '',
  iconClassName = 'w-[18px] h-[18px]',
}) {
  const {
    getNotifications,
    getUnreadCount,
    simulatedNowIso,
    markAsRead,
    markAllAsRead,
  } = useInbox()
  const navigate = useNavigate()
  const location = useLocation()
  const panelId = useId()

  const [open, setOpen] = useState(false)
  const [openedAtMs, setOpenedAtMs] = useState(0)
  const [panelStyle, setPanelStyle] = useState(null)
  const [isMobileViewport, setIsMobileViewport] = useState(false)
  const [lastPathKey, setLastPathKey] = useState(
    `${location.pathname}${location.search}`
  )

  const triggerRef = useRef(null)
  const panelRef = useRef(null)

  const currentPathKey = `${location.pathname}${location.search}`
  if (currentPathKey !== lastPathKey) {
    setLastPathKey(currentPathKey)
    if (open) {
      setOpen(false)
    }
  }

  const notifications = getNotifications(role)
  const unreadCount = getUnreadCount(role)
  const badgeText = unreadCount > 9 ? '9+' : String(unreadCount)

  const updatePanelPosition = useCallback(() => {
    const triggerEl = triggerRef.current
    if (!triggerEl) {
      return
    }
    const rect = triggerEl.getBoundingClientRect()
    const viewportW = window.innerWidth
    const viewportH = window.innerHeight
    const mobile = viewportW < MOBILE_BREAKPOINT
    setIsMobileViewport(mobile)

    const top = Math.max(VIEWPORT_MARGIN, Math.round(rect.bottom + 8))
    const maxHeight = Math.max(
      220,
      Math.min(480, Math.round(viewportH - top - 16))
    )

    if (mobile) {
      setPanelStyle({
        top: `${top}px`,
        left: `${VIEWPORT_MARGIN}px`,
        right: `${VIEWPORT_MARGIN}px`,
        maxHeight: `${maxHeight}px`,
      })
      return
    }

    const panelWidth = Math.min(
      PANEL_DESKTOP_WIDTH,
      viewportW - VIEWPORT_MARGIN * 2
    )
    const idealLeft = rect.right - panelWidth
    const clampedLeft = Math.max(
      VIEWPORT_MARGIN,
      Math.min(idealLeft, viewportW - panelWidth - VIEWPORT_MARGIN)
    )

    setPanelStyle({
      top: `${top}px`,
      left: `${Math.round(clampedLeft)}px`,
      width: `${Math.round(panelWidth)}px`,
      maxHeight: `${maxHeight}px`,
    })
  }, [])

  useLayoutEffect(() => {
    if (!open) {
      return undefined
    }
    updatePanelPosition()
    window.addEventListener('resize', updatePanelPosition)
    window.addEventListener('scroll', updatePanelPosition, true)
    return () => {
      window.removeEventListener('resize', updatePanelPosition)
      window.removeEventListener('scroll', updatePanelPosition, true)
    }
  }, [open, updatePanelPosition])

  useEffect(() => {
    if (!open) {
      return undefined
    }

    const handlePointerDown = (event) => {
      const target = event.target
      if (
        triggerRef.current?.contains(target) ||
        panelRef.current?.contains(target)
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

  const handleToggle = () => {
    setOpen((prev) => {
      const next = !prev
      if (next) {
        setOpenedAtMs(Date.now())
      }
      return next
    })
  }

  const handleItemClick = (item) => {
    markAsRead(item.id)
    setOpen(false)
    if (item.route) {
      navigate(item.route)
    }
  }

  const panelNode =
    open && typeof document !== 'undefined'
      ? createPortal(
          <>
            {isMobileViewport ? (
              <div
                aria-hidden="true"
                onClick={() => setOpen(false)}
                className="fixed inset-0 z-[44] bg-[var(--text-primary)]/25"
              />
            ) : null}

            <div
              ref={panelRef}
              id={panelId}
              role="dialog"
              aria-label="Inbox Aktivitas"
              style={panelStyle || undefined}
              className="tb-popover-enter fixed z-[45] flex flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--bg-surface)] shadow-xl"
            >
              {/* Header Panel */}
              <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-surface)] px-4 py-3">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                    Inbox Aktivitas
                  </h2>
                  {unreadCount > 0 ? (
                    <span className="inline-flex items-center justify-center rounded-full bg-[var(--berry)] px-2 py-0.5 font-mono text-[11px] font-semibold leading-none text-[var(--btn-primary-text)] tabular-nums shrink-0">
                      {badgeText}
                    </span>
                  ) : null}
                </div>

                <button
                  type="button"
                  disabled={unreadCount === 0}
                  onClick={() => markAllAsRead(role)}
                  className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1 text-[11.5px] font-semibold text-[var(--teal)] hover:bg-[var(--bg-subtle)] transition-colors disabled:opacity-45 disabled:cursor-not-allowed shrink-0 whitespace-nowrap"
                >
                  <CheckCheck aria-hidden="true" className="w-3.5 h-3.5" />
                  <span>Tandai semua dibaca</span>
                </button>
              </div>

              {/* Daftar Notifikasi */}
              <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--border)]/70">
                {notifications.length === 0 ? (
                  <div className="px-5 py-10 text-center space-y-2">
                    <div className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                      <Inbox aria-hidden="true" className="w-5 h-5" />
                    </div>
                    <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                      Belum ada aktivitas baru
                    </p>
                    <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                      Notifikasi pesanan, stok, dan tindakan Anda akan muncul di
                      sini.
                    </p>
                  </div>
                ) : (
                  notifications.map((item) => {
                    const { Icon, badgeClass } = getNotificationMeta(item.type)
                    const timeLabel = formatNotificationTime(
                      item,
                      simulatedNowIso,
                      openedAtMs
                    )
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleItemClick(item)}
                        className={[
                          'w-full text-left px-4 py-3 flex items-start gap-3 transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--teal)]',
                          item.isRead
                            ? 'bg-[var(--bg-surface)]'
                            : 'bg-[var(--info-bg)]/25',
                        ].join(' ')}
                      >
                        <span
                          aria-hidden="true"
                          className={[
                            'mt-0.5 inline-flex h-8 w-8 items-center justify-center rounded-lg shrink-0',
                            badgeClass,
                          ].join(' ')}
                        >
                          <Icon className="w-4 h-4" strokeWidth={2} />
                        </span>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {!item.isRead ? (
                                <span
                                  aria-label="Belum dibaca"
                                  className="inline-block h-2 w-2 rounded-full bg-[var(--berry)] shrink-0"
                                />
                              ) : null}
                              <span className="text-[11px] font-semibold uppercase tracking-[0.03em] text-[var(--text-secondary)] truncate">
                                {item.categoryLabel || 'Info'}
                              </span>
                            </div>
                            {timeLabel ? (
                              <span className="font-mono text-[10.5px] text-[var(--text-secondary)] shrink-0 whitespace-nowrap tabular-nums">
                                {timeLabel}
                              </span>
                            ) : null}
                          </div>

                          <p
                            className={[
                              'text-[13px] leading-snug text-[var(--text-primary)] break-words',
                              item.isRead ? 'font-medium' : 'font-semibold',
                            ].join(' ')}
                          >
                            {item.title}
                          </p>

                          {item.message ? (
                            <p className="text-[12px] leading-relaxed text-[var(--text-secondary)] break-words line-clamp-2">
                              {item.message}
                            </p>
                          ) : null}
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          </>,
          document.body
        )
      : null

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={
          unreadCount > 0
            ? `Inbox Aktivitas (${unreadCount} belum dibaca)`
            : 'Inbox Aktivitas'
        }
        className={[
          'relative inline-flex items-center justify-center rounded-[var(--radius-md)] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--teal)] shrink-0',
          open ? 'bg-[var(--bg-subtle)] text-[var(--teal)]' : '',
          buttonClassName || 'h-9 w-9',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <Bell aria-hidden="true" className={iconClassName} strokeWidth={1.9} />
        {unreadCount > 0 ? (
          <span
            aria-hidden="true"
            className="absolute -top-1 -right-1 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-[var(--berry)] px-1 font-mono text-[10px] font-semibold leading-none text-[var(--btn-primary-text)] ring-2 ring-[var(--bg-surface)] tabular-nums"
          >
            {badgeText}
          </span>
        ) : null}
      </button>
      {panelNode}
    </>
  )
}
