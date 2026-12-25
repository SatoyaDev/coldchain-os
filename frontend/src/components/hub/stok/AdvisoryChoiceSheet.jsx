import { useEffect, useState } from 'react'
import {
  MATURITY_LABELS,
  canRecordOfflineSale,
  formatWeight,
} from '../../../utils/formatters'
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
  const canOfflineSale = canRecordOfflineSale(batch)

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
      tabletTitle: 'Biarkan (tunggu pembeli)',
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
    <>
      {/* Bottom Sheet Mobile (< md) — identik tanpa perubahan */}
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

      {/* Modal Terpusat Tablet & Desktop (>= md) persis desain Stok – Pilihan Advisory (modal) */}
      <div
        className="hidden md:flex fixed inset-0 z-50 items-center justify-center bg-[var(--text-primary)]/45 p-6"
        onClick={() => {
          if (!busy) {
            onClose()
          }
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="advisory-choice-modal-title"
      >
        <div
          className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 space-y-4"
          onClick={(event) => event.stopPropagation()}
        >
          {/* Header: Judul + Pill BATAS SIMPAN 4 JAM */}
          <div className="flex items-center justify-between gap-3">
            <h2
              id="advisory-choice-modal-title"
              className="text-xl font-bold tracking-tight text-[var(--text-primary)]"
            >
              Advisory: {batch.batch_id}
            </h2>
            <Badge uppercase className="shrink-0">
              BATAS SIMPAN 4 JAM
            </Badge>
          </div>

          <AiBadge />

          {/* Kotak Subtle Penjelasan */}
          <div className="rounded-xl bg-[var(--bg-subtle)] p-4 space-y-1">
            <p className="text-xs font-bold text-[var(--text-primary)]">
              Kenapa advisory ini muncul?
            </p>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {batch.hub_advisory_message ||
                `Stroberi ${maturityLabel} hanya aman ±4 jam di suhu hub. Lewat batas itu sisa umur turun cepat dan bisa tidak layak jual. Cold Storage menahan penurunannya.`}
            </p>
          </div>

          {/* 3 Kartu Opsi Radio */}
          <div
            className="space-y-2.5"
            role="radiogroup"
            aria-label="Pilihan tindakan advisory"
          >
            {options.map((option) => {
              const isSelected = selectedChoice === option.id
              return (
                <button
                  key={`tablet-${option.id}`}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={busy || option.disabled}
                  onClick={() => setSelectedChoice(option.id)}
                  className={[
                    'w-full flex items-start gap-3 rounded-2xl border p-4 text-left transition-colors',
                    option.disabled ? 'opacity-50 cursor-not-allowed' : '',
                    isSelected
                      ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]/50',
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
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-[var(--text-primary)] leading-snug">
                        {option.tabletTitle || option.title}
                      </p>
                      {option.badge ? (
                        <Badge
                          uppercase
                          variant="outline"
                          className="bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-primary)] px-2.5 py-0.5"
                        >
                          {option.badge}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      {option.description}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>

          {/* Tombol Aksi Rata Kanan */}
          <div className="flex items-center justify-end gap-2.5 pt-1">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={onClose}
              className="rounded-xl px-5"
            >
              Batal
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={busy}
              onClick={handleConfirm}
              className="rounded-xl px-5"
            >
              Konfirmasi Pilihan
            </Button>
          </div>
        </div>
      </div>
    </>
  )
}
