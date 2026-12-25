import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { updateBatchPrice } from '../../../services/api'
import { formatRupiah, getUpdatePriceDisabledReason } from '../../../utils/formatters'
import Badge from '../../ui/Badge'
import Button from '../../ui/Button'

function parseRupiahDigits(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '')
  if (!digits) {
    return null
  }
  const num = Number(digits)
  return Number.isSafeInteger(num) ? num : null
}

function formatDigits(raw) {
  const num = parseRupiahDigits(raw)
  if (num === null) {
    return ''
  }
  return num.toLocaleString('id-ID')
}

/**
 * Modal Ubah Harga monokrom (BR-01 & BR-21):
 * - Harga jual baru tidak boleh di bawah harga dasar petani (floor).
 * - Wajib konfirmasi petani (`farmer_price_confirmed: true`).
 */
export default function UpdatePriceModal({
  batch,
  onClose,
  onSaved,
  showToast,
  handleApiError,
}) {
  const [priceDigits, setPriceDigits] = useState(
    String(batch?.recommended_price_per_kg ?? '')
  )
  const [confirmed, setConfirmed] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, saving])

  if (!batch) {
    return null
  }

  const disabledReason = getUpdatePriceDisabledReason(batch)
  const isPriceUpdateAllowed = disabledReason === null
  const parsedPrice = parseRupiahDigits(priceDigits)
  const isBelowFloor =
    parsedPrice !== null && parsedPrice < Number(batch.floor_price_per_kg || 0)
  const shortBatchId = String(batch.batch_id || '').replace(/^BATCH-/, '')

  const handleSubmit = async (event) => {
    event.preventDefault()

    if (!isPriceUpdateAllowed) {
      showToast(disabledReason, 'error')
      return
    }
    if (!parsedPrice || parsedPrice <= 0) {
      showToast('Harga jual baru per kg harus berupa angka bulat positif.', 'error')
      return
    }
    if (isBelowFloor) {
      showToast(
        `Harga jual tidak boleh di bawah harga dasar petani (${formatRupiah(batch.floor_price_per_kg)}).`,
        'error'
      )
      return
    }
    if (!confirmed) {
      showToast('Perubahan harga belum dikonfirmasi petani.', 'error')
      return
    }

    setSaving(true)
    try {
      await updateBatchPrice(batch.batch_id, {
        price_per_kg: parsedPrice,
        farmer_price_confirmed: true,
      })
      await onSaved()
      showToast(
        `Harga jual ${batch.batch_id} diperbarui menjadi ${formatRupiah(parsedPrice)}/kg.`,
        'success'
      )
      onClose()
    } catch (error) {
      handleApiError(error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {/* Bottom Sheet Mobile (< md) */}
      <div
        className="fixed inset-0 z-50 flex items-end bg-[var(--text-primary)]/45 md:hidden"
        onClick={() => {
          if (!saving) {
            onClose()
          }
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-price-sheet-title"
      >
        <div
          className="w-full max-h-[90vh] overflow-y-auto rounded-t-3xl bg-[var(--bg-surface)] px-5 pt-3 pb-6 space-y-4"
          onClick={(event) => event.stopPropagation()}
        >
          <div
            aria-hidden="true"
            className="mx-auto h-1 w-10 rounded-full bg-[var(--border-default)]"
          />

          <div className="flex items-center justify-between gap-2">
            <div>
              <h2
                id="update-price-sheet-title"
                className="text-lg font-bold tracking-tight text-[var(--text-primary)]"
              >
                Ubah Harga Jual
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {batch.farmer_name}
              </p>
            </div>
            <Badge
              uppercase
              variant="outline"
              className="bg-[var(--badge-bg)] text-[11px] font-bold text-[var(--text-primary)] shrink-0"
            >
              {shortBatchId}
            </Badge>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  Harga jual saat ini
                </span>
                <span className="font-bold text-[var(--text-primary)]">
                  {formatRupiah(batch.recommended_price_per_kg)} / kg
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  Harga dasar petani (batas bawah)
                </span>
                <span className="font-bold text-[var(--text-primary)]">
                  {formatRupiah(batch.floor_price_per_kg)} / kg
                </span>
              </div>
              <div className="pt-0.5">
                <Badge uppercase variant="outline" className="text-[10px]">
                  HARGA DASAR PETANI TERLINDUNGI
                </Badge>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="new-price-per-kg-mobile"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Harga jual baru / kg (minimal{' '}
                {formatRupiah(batch.floor_price_per_kg)})
              </label>
              <div
                className={[
                  'flex items-center h-11 rounded-xl border bg-[var(--bg-surface)] px-3.5 focus-within:border-[var(--text-primary)]',
                  isBelowFloor
                    ? 'border-[var(--border-warning)]'
                    : 'border-[var(--border-default)]',
                ].join(' ')}
              >
                <span className="text-sm font-medium text-[var(--text-secondary)] mr-1.5 select-none">
                  Rp
                </span>
                <input
                  id="new-price-per-kg-mobile"
                  type="text"
                  inputMode="numeric"
                  value={formatDigits(priceDigits)}
                  disabled={saving}
                  onChange={(event) =>
                    setPriceDigits(event.target.value.replace(/\D/g, ''))
                  }
                  className="w-full bg-transparent text-sm text-[var(--text-primary)] focus:outline-none"
                />
              </div>
              {isBelowFloor ? (
                <p className="text-xs font-medium text-[var(--text-primary)]">
                  Harga jual tidak boleh di bawah harga dasar petani (
                  {formatRupiah(batch.floor_price_per_kg)}).
                </p>
              ) : null}
            </div>

            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={saving}
                onChange={(event) => setConfirmed(event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded-[var(--radius-sm)] border border-[var(--border-default)] accent-[var(--text-primary)] cursor-pointer"
              />
              <span className="text-xs font-medium leading-relaxed text-[var(--text-primary)]">
                Perubahan harga sudah dikonfirmasi petani
              </span>
            </label>

            {!isPriceUpdateAllowed ? (
              <p className="text-xs font-medium text-[var(--text-primary)]">
                Harga tidak dapat diubah: {disabledReason}
              </p>
            ) : null}

            <div className="space-y-2.5 pt-1">
              <Button
                type="submit"
                variant="primary"
                fullWidth
                loading={saving}
                disabled={
                  saving ||
                  !isPriceUpdateAllowed ||
                  !confirmed ||
                  isBelowFloor ||
                  !parsedPrice
                }
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Simpan Harga
              </Button>
              <Button
                variant="secondary"
                fullWidth
                disabled={saving}
                onClick={onClose}
                className="rounded-xl py-3 text-sm font-semibold"
              >
                Batal
              </Button>
            </div>
          </form>
        </div>
      </div>

      {/* Modal Tengah Desktop (>= md) — identik tanpa perubahan */}
      <div
        className="hidden md:flex fixed inset-0 z-40 items-center justify-center bg-[var(--text-primary)]/45 p-4"
        onClick={() => {
          if (!saving) {
            onClose()
          }
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-price-modal-title"
      >
      <div
        className="w-full max-w-md rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-default)] px-5 py-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-secondary)]">
              {batch.batch_id} · {batch.farmer_name}
            </p>
            <h2
              id="update-price-modal-title"
              className="mt-0.5 text-lg font-bold text-[var(--text-primary)]"
            >
              Ubah Harga Jual
            </h2>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Tutup modal ubah harga"
            className="rounded-[var(--radius-md)] border border-[var(--border-default)] p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Ringkasan Harga Saat Ini & Floor */}
          <div className="rounded-[var(--radius-md)] bg-[var(--bg-subtle)] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">
                Harga jual saat ini
              </span>
              <span className="font-bold text-[var(--text-primary)]">
                {formatRupiah(batch.recommended_price_per_kg)} / kg
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">
                Harga dasar petani (batas bawah)
              </span>
              <span className="font-bold text-[var(--text-primary)]">
                {formatRupiah(batch.floor_price_per_kg)} / kg
              </span>
            </div>
            <div className="pt-1">
              <Badge uppercase variant="outline" className="text-[10px]">
                HARGA DASAR PETANI TERLINDUNGI
              </Badge>
            </div>
          </div>

          {/* Input Harga Baru */}
          <div className="space-y-1.5">
            <label
              htmlFor="new-price-per-kg"
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Harga jual baru / kg (minimal{' '}
              {formatRupiah(batch.floor_price_per_kg)})
            </label>
            <div
              className={[
                'flex items-center h-[42px] rounded-[var(--radius-md)] border bg-[var(--bg-surface)] px-3 focus-within:border-[var(--text-primary)]',
                isBelowFloor
                  ? 'border-[var(--border-warning)]'
                  : 'border-[var(--border-default)]',
              ].join(' ')}
            >
              <span className="text-sm font-medium text-[var(--text-secondary)] mr-1 select-none">
                Rp
              </span>
              <input
                id="new-price-per-kg"
                type="text"
                inputMode="numeric"
                value={formatDigits(priceDigits)}
                disabled={saving}
                onChange={(event) =>
                  setPriceDigits(event.target.value.replace(/\D/g, ''))
                }
                className="w-full bg-transparent text-sm text-[var(--text-primary)] focus:outline-none"
              />
            </div>
            {isBelowFloor ? (
              <p className="text-xs font-medium text-[var(--text-primary)]">
                Harga jual tidak boleh di bawah harga dasar petani (
                {formatRupiah(batch.floor_price_per_kg)}).
              </p>
            ) : null}
          </div>

          {/* Checkbox Konfirmasi Petani (BR-21) */}
          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={saving}
              onChange={(event) => setConfirmed(event.target.checked)}
              className="mt-0.5 h-4 w-4 rounded-[var(--radius-sm)] border border-[var(--border-default)] accent-[var(--text-primary)] cursor-pointer"
            />
            <span className="text-xs font-medium leading-relaxed text-[var(--text-primary)]">
              Perubahan harga sudah dikonfirmasi petani
            </span>
          </label>

          {!isPriceUpdateAllowed ? (
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Harga tidak dapat diubah: {disabledReason}
            </p>
          ) : null}

          {/* Aksi */}
          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-[var(--border-default)]">
            <Button
              variant="secondary"
              size="sm"
              disabled={saving}
              onClick={onClose}
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={saving}
              disabled={
                saving ||
                !isPriceUpdateAllowed ||
                !confirmed ||
                isBelowFloor ||
                !parsedPrice
              }
            >
              Simpan Harga
            </Button>
          </div>
        </form>
      </div>
    </div>
    </>
  )
}
