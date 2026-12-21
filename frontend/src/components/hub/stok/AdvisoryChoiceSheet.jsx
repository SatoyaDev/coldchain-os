import { useEffect, useState } from 'react'
import { MATURITY_LABELS, formatWeight } from '../../../utils/formatters'
import AiBadge from '../../ui/AiBadge'
import Badge from '../../ui/Badge'
import Button from '../../ui/Button'

/**
 * Bottom sheet Pilihan Advisory khusus mobile (< md), persis wireframe
 * "Stok – Pilihan Advisory (sheet)".
 */
export default function AdvisoryChoiceSheet({
  batch,
  busy = false,
  onClose,
  onConfirmMoveToColdStorage,
  onConfirmDismiss,
  onOpenOfflineSale,
}) {
  const [selectedChoice, setSelectedChoice] = useState('COLD_STORAGE')

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !busy) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, busy])

  if (!batch) {
    return null
  }

  const maturityLabel =
    MATURITY_LABELS[batch.maturity_level] || batch.maturity_level
  const canOfflineSale = Number(batch.available_kg || 0) > 0

  const handleConfirm = async () => {
    if (busy) {
      return
    }
    if (selectedChoice === 'COLD_STORAGE') {
      const ok = await onConfirmMoveToColdStorage(batch)
      if (ok) {
        onClose()
      }
      return
    }
    if (selectedChoice === 'DISMISS') {
      onConfirmDismiss(batch)
      onClose()
      return
    }
    if (selectedChoice === 'OFFLINE_SALE') {
      onClose()
      onOpenOfflineSale(batch)
    }
  }

  const options = [
    {
      id: 'COLD_STORAGE',
      title: 'Pindahkan ke Cold Storage',
      badge: 'DISARANKAN AI',
      description: 'Sisa umur tetap panjang, tetap layak jual.',
      disabled: false,
    },
    {
      id: 'DISMISS',
      title: 'Biarkan',
      badge: null,
      description: 'Tetap di hub; bisa tidak layak jual setelah batas.',
      disabled: false,
    },
    {
      id: 'OFFLINE_SALE',
      title: 'Catat Penjualan Offline',
      badge: null,
      description:
        'Catat kg yang sudah terjual langsung di luar aplikasi (mis. di pasar) agar stok sistem sesuai.',
      disabled: !canOfflineSale,
    },
  ]

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-[var(--text-primary)]/45 md:hidden"
      onClick={() => {
        if (!busy) {
          onClose()
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="advisory-choice-sheet-title"
    >
      <div
        className="w-full max-h-[90vh] overflow-y-auto rounded-t-3xl bg-[var(--bg-surface)] px-5 pt-3 pb-6 space-y-3.5"
        onClick={(event) => event.stopPropagation()}
      >
        <div
          aria-hidden="true"
          className="mx-auto h-1 w-10 rounded-full bg-[var(--border-default)]"
        />

        <h2
          id="advisory-choice-sheet-title"
          className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
        >
          Advisory: {batch.batch_id}
        </h2>

        <AiBadge />

        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          {formatWeight(batch.available_kg)} {maturityLabel} sudah 4 jam di hub.
          Anda yang memutuskan; sistem tidak memindahkan otomatis.
        </p>

        <div
          className="space-y-2.5"
          role="radiogroup"
          aria-label="Pilihan tindakan advisory"
        >
          {options.map((option) => {
            const isSelected = selectedChoice === option.id
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={busy || option.disabled}
                onClick={() => setSelectedChoice(option.id)}
                className={[
                  'w-full flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors',
                  option.disabled ? 'opacity-50 cursor-not-allowed' : '',
                  isSelected
                    ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)]',
                ].join(' ')}
              >
                <span
                  aria-hidden="true"
                  className={[
                    'mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 bg-[var(--bg-surface)]',
                    isSelected
                      ? 'border-[var(--text-primary)]'
                      : 'border-[var(--border-dashed)]',
                  ].join(' ')}
                >
                  {isSelected ? (
                    <span className="w-2 h-2 rounded-full bg-[var(--btn-primary-bg)]" />
                  ) : null}
                </span>

                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm font-bold text-[var(--text-primary)] leading-snug">
                    {option.title}
                  </p>
                  {option.badge ? (
                    <div>
                      <Badge
                        uppercase
                        variant="outline"
                        className="bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-primary)] px-2.5 py-0.5"
                      >
                        {option.badge}
                      </Badge>
                    </div>
                  ) : null}
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    {option.description}
                  </p>
                </div>
              </button>
            )
          })}
        </div>

        <div className="space-y-2.5 pt-1">
          <Button
            variant="primary"
            fullWidth
            loading={busy}
            disabled={busy}
            onClick={handleConfirm}
            className="rounded-xl py-3 text-sm font-semibold"
          >
            Konfirmasi Pilihan
          </Button>
          <Button
            variant="secondary"
            fullWidth
            disabled={busy}
            onClick={onClose}
            className="rounded-xl py-3 text-sm font-semibold"
          >
            Batal
          </Button>
        </div>
      </div>
    </div>
  )
}
