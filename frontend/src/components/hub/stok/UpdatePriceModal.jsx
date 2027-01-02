import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Info } from 'lucide-react'
import { useInbox } from '../../../context/InboxContext'
import { useSuccessToast } from '../../../context/SuccessToastContext'
import { updateBatchPrice } from '../../../services/api'
import {
  formatRupiah,
  getUpdatePriceDisabledReason,
  roundHalfUp,
} from '../../../utils/formatters'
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

function formatSignedRupiah(amount) {
  if (amount === null || amount === undefined) {
    return '—'
  }
  const numeric = Number(amount)
  if (!Number.isFinite(numeric)) {
    return '—'
  }
  const rounded = roundHalfUp(numeric)
  if (rounded > 0) {
    return `+${formatRupiah(rounded)}`
  }
  if (rounded < 0) {
    return formatRupiah(rounded)
  }
  return 'Rp0'
}

function getCategorySubtitle(batch) {
  if (batch.category === 'FLASH_SALE') {
    return `Flash Sale ${batch.grade}`
  }
  if (batch.category === 'PREMIUM') {
    return `Premium ${batch.grade}`
  }
  return `Grade ${batch.grade}`
}

/**
 * Modal Ubah Harga bertema Berry Slate (BR-01, BR-09, BR-18, BR-21):
 * - Harga jual baru tidak boleh di bawah harga dasar petani (floor).
 * - Tanpa konfirmasi petani wajib (hak petani tetap floor x seluruh setoran).
 * - Menampilkan referensi harga aman minimum, proyeksi margin kas per kg setoran,
 *   dan jadwal 2 tier flash sale otomatis.
 */
export default function UpdatePriceModal({
  batch,
  onClose,
  onSaved,
  showToast,
  handleApiError,
}) {
  const { showSuccessToast } = useSuccessToast()
  const { pushActivity } = useInbox()
  const [priceDigits, setPriceDigits] = useState(
    String(batch?.recommended_price_per_kg ?? '')
  )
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

  const scheduleDesc = useMemo(() => {
    if (!Array.isArray(batch?.flash_sale_schedule)) {
      return []
    }
    return [...batch.flash_sale_schedule].sort(
      (a, b) => Number(b.max_hours) - Number(a.max_hours)
    )
  }, [batch])

  if (!batch) {
    return null
  }

  const disabledReason = getUpdatePriceDisabledReason(batch)
  const isPriceUpdateAllowed = disabledReason === null
  const parsedPrice = parseRupiahDigits(priceDigits)
  const floorPrice = Number(batch.floor_price_per_kg || 0)
  const hasUpperBound =
    batch.upper_bound_price_per_kg !== null &&
    batch.upper_bound_price_per_kg !== undefined &&
    Number.isFinite(Number(batch.upper_bound_price_per_kg))
  const upperBoundPrice = hasUpperBound
    ? Number(batch.upper_bound_price_per_kg)
    : null
  const hasHubMargin =
    batch.hub_net_margin_per_kg !== null &&
    batch.hub_net_margin_per_kg !== undefined &&
    Number.isFinite(Number(batch.hub_net_margin_per_kg))
  const hubMargin = hasHubMargin ? Number(batch.hub_net_margin_per_kg) : null
  const isManualSource = batch.price_source === 'MANUAL'

  const isBelowFloor = parsedPrice !== null && parsedPrice < floorPrice
  const isBelowSafe =
    parsedPrice !== null &&
    !isBelowFloor &&
    upperBoundPrice !== null &&
    parsedPrice < upperBoundPrice

  const marginColorClass =
    hubMargin === null
      ? 'text-[#141A21]'
      : hubMargin < 0
        ? 'text-[#AE2D3F]'
        : hubMargin > 0
          ? 'text-[#1E7E34]'
          : 'text-[#141A21]'

  const handleSubmit = async (event) => {
    event.preventDefault()

    if (!isPriceUpdateAllowed) {
      showToast(disabledReason, 'error')
      return
    }
    if (!parsedPrice || parsedPrice <= 0) {
      showToast(
        'Harga jual baru per kg harus berupa angka bulat positif.',
        'error'
      )
      return
    }
    if (isBelowFloor) {
      showToast(
        `Harga jual tidak boleh di bawah harga dasar petani (${formatRupiah(floorPrice)}).`,
        'error'
      )
      return
    }

    setSaving(true)
    try {
      await updateBatchPrice(batch.batch_id, {
        price_per_kg: parsedPrice,
      })
      await onSaved()
      onClose()
      showSuccessToast({
        title: 'Perubahan Harga Berhasil Disimpan',
        description:
          'Harga jual batch telah diperbarui dan berlaku pada e-katalog.',
        details: [
          { label: 'Kode batch', value: batch.batch_id, mono: true },
          {
            label: 'Harga jual baru',
            value: `${formatRupiah(parsedPrice)} / kg`,
            mono: true,
            divider: true,
          },
        ],
      })
      pushActivity({
        role: 'hub',
        type: 'stock',
        categoryLabel: 'Ubah Harga',
        title: `Harga ${batch.batch_id} diubah ke ${formatRupiah(parsedPrice)}/kg`,
        message: `Harga jual baru untuk batch ${batch.farmer_name} telah diterapkan di katalog.`,
        route: '/hub/stok',
      })
    } catch (error) {
      handleApiError(error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141A21]/50 p-4 overflow-y-auto"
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
        className="max-w-[540px] w-full max-h-[90vh] overflow-y-auto bg-white rounded-2xl p-5 sm:p-7 shadow-2xl space-y-5 my-auto"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <header>
          <div className="flex items-center justify-between gap-2">
            <h2
              id="update-price-modal-title"
              className="font-display font-semibold text-[24px] md:text-[26px] leading-tight tracking-[-0.01em] text-[#141A21]"
            >
              Ubah Harga
            </h2>
            {isManualSource ? (
              <span className="inline-flex items-center rounded-md bg-[#EFF1F4] px-2.5 py-1 text-[11px] font-semibold text-[#44474B] shrink-0">
                Harga Manual
              </span>
            ) : null}
          </div>
          <p className="mt-1 font-mono text-[12px] leading-relaxed md:leading-normal text-[#44474B]">
            <span className="block md:inline">{batch.batch_id}</span>
            <span className="hidden md:inline"> · </span>
            <span className="block md:inline">{batch.farmer_name}</span>
            <span className="hidden md:inline"> · </span>
            <span className="block md:inline">
              {getCategorySubtitle(batch)}
            </span>
          </p>
        </header>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Input read-only Harga saat ini / kg */}
          <div className="space-y-1.5">
            <label
              htmlFor="current-price-per-kg"
              className="block text-[12px] font-medium text-[#44474B]"
            >
              Harga saat ini / kg
            </label>
            <input
              id="current-price-per-kg"
              type="text"
              readOnly
              value={formatRupiah(batch.recommended_price_per_kg)}
              className="w-full h-[42px] rounded-lg border border-[#D8DCE2] bg-[#EFF1F4] md:bg-white px-3.5 text-[13.5px] font-mono text-[#141A21] focus:outline-none"
            />
          </div>

          {/* Input Harga baru / kg */}
          <div className="space-y-1.5">
            <label
              htmlFor="new-price-per-kg"
              className="block text-[12px] font-medium text-[#44474B]"
            >
              Harga baru / kg
            </label>
            <div
              className={[
                'flex items-center h-[42px] rounded-lg border bg-[#EFF1F4] md:bg-white px-3.5 focus-within:border-[#004E5E] transition-colors',
                isBelowFloor
                  ? 'border-[#AE2D3F]'
                  : isBelowSafe
                    ? 'border-[#D9A043]'
                    : 'border-[#D8DCE2]',
              ].join(' ')}
            >
              <span className="font-mono text-[13.5px] font-medium text-[#141A21] select-none">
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
                className="w-full bg-transparent font-mono text-[13.5px] text-[#141A21] focus:outline-none"
              />
            </div>
          </div>

          {/* Kotak peringatan batas bawah / harga aman minimum */}
          {isBelowFloor ? (
            <div
              role="alert"
              className="rounded-lg border border-[#AE2D3F]/40 bg-[#FDEAE9] px-4 py-3 flex items-start gap-2.5 text-[12.5px] font-medium text-[#AE2D3F] leading-snug"
            >
              <AlertTriangle
                aria-hidden="true"
                className="w-4 h-4 shrink-0 text-[#AE2D3F] mt-0.5"
              />
              <span>
                Harga jual tidak boleh di bawah harga dasar petani (
                {formatRupiah(floorPrice)}).
              </span>
            </div>
          ) : isBelowSafe ? (
            <div
              role="note"
              className="rounded-lg border border-[#E0C68C] bg-[#FEF3C7] px-4 py-3 flex items-start gap-2.5 text-[12.5px] font-medium text-[#78350F] leading-snug"
            >
              <AlertTriangle
                aria-hidden="true"
                className="w-4 h-4 shrink-0 text-[#B45309] mt-0.5"
              />
              <span>
                Harga baru di bawah harga aman minimum (
                {formatRupiah(upperBoundPrice)}); kas hub berpotensi rugi. Tetap
                bisa disimpan selama tidak di bawah harga dasar{' '}
                {formatRupiah(floorPrice)}.
              </span>
            </div>
          ) : (
            <div
              role="note"
              className="rounded-lg border border-[#D8DCE2] bg-[#EFF1F4] px-4 py-3 flex items-start gap-2.5 text-[12.5px] text-[#44474B] leading-snug"
            >
              <Info
                aria-hidden="true"
                className="w-4 h-4 shrink-0 text-[#004E5E] mt-0.5"
              />
              <span>
                Batas bawah mutlak:{' '}
                <strong className="font-semibold text-[#141A21]">
                  {formatRupiah(floorPrice)} / kg
                </strong>
                . Hak petani tetap dibayar sebesar harga dasar untuk seluruh
                setoran.
              </span>
            </div>
          )}

          {/* Ringkasan Referensi Harga Aman & Proyeksi Margin Kas (BR-09, BR-18) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-[#D8DCE2] bg-white p-3.5 space-y-1">
              <p className="text-[11.5px] font-medium text-[#44474B]">
                Harga aman minimum
              </p>
              <p className="font-mono text-[15px] font-bold text-[#004E5E]">
                {upperBoundPrice !== null
                  ? `${formatRupiah(upperBoundPrice)} / kg`
                  : '—'}
              </p>
              <p className="text-[11px] leading-snug text-[#44474B]">
                Acuan agar kas hub tidak rugi (bukan batas keras).
              </p>
            </div>

            <div
              title="Proyeksi margin kas kelompok per kg setoran setelah hak petani penuh, biaya logistik/operasional/simpan, serta prakiraan porsi flash sale dan susut."
              className="rounded-xl border border-[#D8DCE2] bg-white p-3.5 space-y-1"
            >
              <p className="text-[11.5px] font-medium text-[#44474B]">
                Proyeksi margin kas saat ini
              </p>
              <p
                className={[
                  'font-mono text-[15px] font-bold',
                  marginColorClass,
                ].join(' ')}
              >
                {hubMargin !== null
                  ? `${formatSignedRupiah(hubMargin)} / kg`
                  : '—'}
              </p>
              <p className="text-[11px] leading-snug text-[#44474B]">
                Proyeksi kas hub per kg setoran (setelah hak petani penuh,
                biaya, &amp; susut).
              </p>
            </div>
          </div>

          {/* Referensi Jadwal Flash Sale 2 Tier */}
          {scheduleDesc.length > 0 ? (
            <div className="rounded-xl border border-[#D8DCE2] bg-[#F8FAFC] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12px] font-semibold text-[#141A21]">
                  Jadwal flash sale otomatis ({scheduleDesc.length} tier)
                </p>
                <span className="text-[11px] text-[#44474B]">
                  Dasar: {formatRupiah(batch.normal_price_per_kg)}
                </span>
              </div>
              <dl className="divide-y divide-[#E6E9EE] text-[12px]">
                {scheduleDesc.map((tier) => (
                  <div
                    key={tier.max_hours}
                    className="py-1.5 flex items-center justify-between gap-3"
                  >
                    <dt className="text-[#44474B]">
                      Sisa ≤ {tier.max_hours} jam · diskon{' '}
                      {tier.discount_percent}%
                    </dt>
                    <dd className="font-mono font-semibold text-[#141A21] shrink-0">
                      {formatRupiah(tier.price_per_kg)}
                      {tier.is_at_floor_price ? ' (harga dasar)' : ''}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="text-[11.5px] leading-relaxed text-[#44474B]">
                Menyimpan harga manual membuat harga jual bersifat{' '}
                <strong className="font-semibold text-[#141A21]">tetap</strong>{' '}
                dan tidak lagi turun otomatis mengikuti jadwal flash sale.
              </p>
            </div>
          ) : null}

          {!isPriceUpdateAllowed ? (
            <p className="text-xs font-medium text-[#AE2D3F]">
              Harga tidak dapat diubah: {disabledReason}
            </p>
          ) : null}

          {/* Tombol kanan bawah: 2 kolom sejajar di mobile, rata kanan di >= md */}
          <div className="pt-2 grid grid-cols-2 gap-2.5 w-full md:flex md:w-auto md:items-center md:justify-end">
            <Button
              variant="secondary"
              disabled={saving}
              onClick={onClose}
              className="w-full md:w-auto rounded-lg px-5 py-2.5 text-[13px] font-medium"
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={saving}
              loadingText="Menyimpan harga..."
              disabled={
                saving || !isPriceUpdateAllowed || isBelowFloor || !parsedPrice
              }
              className="w-full md:w-auto rounded-lg px-5 py-2.5 text-[13px] font-medium"
            >
              Simpan Harga
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
