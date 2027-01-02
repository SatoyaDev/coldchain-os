import Button from '../../ui/Button'
import InfoTooltip from '../../ui/InfoTooltip'
import { formatRupiah, formatWeight } from '../../../utils/formatters'

/**
 * Panel "Kendaraan sewa" pada halaman Rencana Pengiriman (Berry Slate).
 * Menampilkan daftar perbandingan armada untuk rencana draf atau daftar armada read-only.
 */
export default function VehicleOptionsCard({
  options = [],
  peakLoadKg = null,
  isReadOnly = false,
  loading = false,
  errorMessage = null,
  busy = false,
  onOpenDetail,
  onUseVehicle,
}) {
  const hasPeakLoad =
    peakLoadKg !== null &&
    peakLoadKg !== undefined &&
    Number.isFinite(Number(peakLoadKg))

  const subtitleText = isReadOnly
    ? hasPeakLoad
      ? `Armada untuk rencana ini (puncak ${formatWeight(peakLoadKg)}). Rencana sudah dikunci.`
      : 'Armada untuk rencana ini. Rencana sudah dikunci.'
    : hasPeakLoad
      ? `Perkiraan biaya untuk rute dan muatan rencana ini (puncak ${formatWeight(peakLoadKg)}).`
      : 'Perkiraan biaya untuk rute dan muatan rencana ini.'

  return (
    <section
      aria-label="Kendaraan sewa"
      className="rounded-2xl border border-[#E2E8F0] bg-white p-4 md:p-5 space-y-3.5"
    >
      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <h2 className="font-display font-semibold text-[18px] leading-snug text-[#141A21]">
            Kendaraan sewa
          </h2>
          <InfoTooltip
            title="Perbandingan Armada Sewa"
            content="Bandingkan total biaya, biaya per kg, kapasitas angkut, dan ketersediaan box termal tiap armada. Anda dapat mengganti armada sebelum rencana disetujui."
          />
        </div>
        <p className="text-xs leading-relaxed text-[#44474B]">{subtitleText}</p>
      </div>

      {loading && options.length === 0 ? (
        <div className="space-y-2.5" aria-busy="true">
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-4 text-xs text-[#44474B]">
            Memuat perbandingan armada sewa...
          </div>
        </div>
      ) : errorMessage && options.length === 0 ? (
        <div className="rounded-xl border border-[#E0C68C] bg-[#FFF5DB] px-3.5 py-3 text-xs leading-relaxed text-[#8C5705]">
          {errorMessage}
        </div>
      ) : options.length === 0 ? (
        <p className="text-xs leading-relaxed text-[#44474B]">
          Informasi armada sewa belum tersedia.
        </p>
      ) : (
        <div className="space-y-3">
          {options.map((option) => {
            const vehicle = option?.vehicle
            if (!vehicle) {
              return null
            }

            const isCurrent = Boolean(option.is_current)
            const isAvailable = option.is_available !== false
            const isReadOnlyOther = Boolean(option.is_read_only_other)
            const unassignedItems = Array.isArray(option.unassigned_items)
              ? option.unassigned_items
              : []
            const hasUnassigned = !isReadOnlyOther && unassignedItems.length > 0
            const hasEstimate =
              !isReadOnlyOther &&
              isAvailable &&
              option.total_cost !== null &&
              option.total_cost !== undefined &&
              Number(option.carried_kg || 0) > 0

            const showUseButton = !isReadOnly && !isCurrent
            const canUse = hasEstimate && !busy

            return (
              <div
                key={vehicle.vehicle_id}
                className={[
                  'rounded-xl p-3.5 space-y-2.5 transition-colors',
                  isCurrent
                    ? 'border-[1.5px] border-[#004E5E] bg-white'
                    : !isAvailable && !isReadOnlyOther
                      ? 'border border-[#E2E8F0] bg-[#F8FAFC] opacity-85'
                      : 'border border-[#E2E8F0] bg-white',
                ].join(' ')}
              >
                {/* Header Kartu: Kiri (Kode + Jenis), Kanan (Total Biaya + Biaya/kg atau Tarif) */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-[11px] font-medium leading-tight text-[#44474B]">
                      {vehicle.vehicle_id}
                    </p>
                    <p className="mt-0.5 text-[14px] font-semibold leading-snug text-[#141A21] break-words">
                      {vehicle.vehicle_type}
                    </p>
                  </div>

                  <div className="shrink-0 text-right tabular-nums">
                    {isReadOnlyOther ? (
                      <>
                        <p className="font-mono text-[12px] font-semibold leading-snug text-[#141A21]">
                          {formatRupiah(vehicle.base_fee)}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] leading-tight text-[#44474B]">
                          + {formatRupiah(vehicle.per_km_fee)}/km
                        </p>
                      </>
                    ) : !isAvailable ? (
                      <>
                        <p className="font-mono text-[13px] font-semibold leading-snug text-[#64748B]">
                          -
                        </p>
                        <p className="mt-0.5 text-[11px] leading-tight text-[#64748B]">
                          Tidak tersedia
                        </p>
                      </>
                    ) : !hasEstimate ? (
                      <>
                        <p className="font-mono text-[13px] font-semibold leading-snug text-[#64748B]">
                          -
                        </p>
                        <p className="mt-0.5 text-[11px] leading-tight text-[#92400E]">
                          Tidak mencukupi
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="font-mono text-[14px] font-bold leading-snug text-[#141A21]">
                          {formatRupiah(option.total_cost)}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] leading-tight text-[#44474B]">
                          {formatRupiah(option.cost_per_kg)} / kg
                        </p>
                      </>
                    )}
                  </div>
                </div>

                {/* Deretan Badge: Kapasitas, Box Termal, Status Aktif / Ketersediaan */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center rounded-md bg-[#F1F5F9] px-2 py-0.5 font-mono text-[11px] font-medium text-[#141A21]">
                    {formatWeight(vehicle.capacity_kg)}
                  </span>

                  {vehicle.has_thermal_box ? (
                    <span className="inline-flex items-center rounded-md bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-medium text-[#166534]">
                      Box termal
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-md bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-medium text-[#92400E]">
                      Tanpa box termal
                    </span>
                  )}

                  {isCurrent ? (
                    <span className="inline-flex items-center rounded-md bg-[#E0F4F8] px-2 py-0.5 text-[11px] font-semibold text-[#004E5E]">
                      Dipakai rencana ini
                    </span>
                  ) : null}

                  {!isAvailable && !isReadOnlyOther ? (
                    <span className="inline-flex items-center rounded-md bg-[#F1F5F9] border border-[#CBD5E1] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                      Tidak tersedia
                    </span>
                  ) : null}
                </div>

                {/* Peringatan ringkas bila sebagian/seluruh muatan tidak terangkut */}
                {hasUnassigned ? (
                  <div className="rounded-lg border border-[#E0C68C] bg-[#FFF5DB] px-2.5 py-1.5 text-[11.5px] leading-snug text-[#8C5705]">
                    <span className="font-semibold">
                      {unassignedItems.length} muatan tidak terangkut
                    </span>
                    {Number(option.carried_kg || 0) > 0
                      ? ` · terangkut ${formatWeight(option.carried_kg)}.`
                      : ' · kapasitas tidak mencukupi.'}
                  </div>
                ) : null}

                {/* Baris Aksi: Detail & Pakai armada ini */}
                <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => onOpenDetail?.(option)}
                    className="rounded-lg px-3 py-1.5 text-xs font-semibold border-[#D8DCE2] whitespace-nowrap"
                  >
                    Detail
                  </Button>

                  {showUseButton ? (
                    <Button
                      variant="teal"
                      size="sm"
                      disabled={!canUse}
                      onClick={() => onUseVehicle?.(option)}
                      className="rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap"
                    >
                      Pakai armada ini
                    </Button>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
