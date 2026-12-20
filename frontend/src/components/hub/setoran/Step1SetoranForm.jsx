import { useState } from 'react'
import { ChevronDown, Plus, X } from 'lucide-react'
import { MATURITY_LABELS } from '../../../utils/formatters'
import Badge from '../../ui/Badge'
import Button from '../../ui/Button'

const MATURITY_OPTIONS = [
  { value: 'SANGAT_MATANG', label: MATURITY_LABELS.SANGAT_MATANG },
  { value: 'CUKUP_MATANG', label: MATURITY_LABELS.CUKUP_MATANG },
  { value: 'SIAP_EKSPOR', label: MATURITY_LABELS.SIAP_EKSPOR },
]

/**
 * Input tanggal opsional yang menampilkan teks "Otomatis dari sistem"
 * saat kosong agar tampilan identik dengan wireframe Figma.
 */
function OptionalExportDateInput({ value, minDate, onChange, rowId }) {
  const [editingDate, setEditingDate] = useState(false)
  const showDateInput = editingDate || Boolean(value)

  if (!showDateInput) {
    return (
      <button
        type="button"
        onClick={() => setEditingDate(true)}
        aria-label={`Tanggal serah ekspor baris ${rowId}`}
        className="w-full h-[40px] flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-left text-sm text-[var(--text-secondary)] hover:border-[var(--border-dashed)] focus:outline-none focus:border-[var(--text-primary)]"
      >
        <span className="truncate">Otomatis dari sistem</span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-70" />
      </button>
    )
  }

  return (
    <div className="relative flex items-center">
      <input
        type="date"
        min={minDate || undefined}
        value={value}
        autoFocus={editingDate && !value}
        onBlur={() => {
          if (!value) {
            setEditingDate(false)
          }
        }}
        onChange={(event) => onChange(event.target.value)}
        aria-label={`Tanggal serah ekspor baris ${rowId}`}
        className="w-full h-[40px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] pl-3 pr-8 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
      />
      {value ? (
        <button
          type="button"
          onClick={() => {
            onChange('')
            setEditingDate(false)
          }}
          title="Kembalikan ke otomatis dari sistem"
          aria-label="Hapus tanggal serah ekspor"
          className="absolute right-2 p-0.5 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      ) : null}
    </div>
  )
}

/**
 * Langkah 1 Input Setoran: Daftar Setoran (disimpan di state FE sebelum Langkah 2).
 */
export default function Step1SetoranForm({
  rows,
  rowErrors,
  todayWita,
  onUpdateRow,
  onAddRow,
  onRemoveRow,
  onCancel,
  onNext,
}) {
  return (
    <div className="space-y-5">
      <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-5">
        {/* Header Kartu */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Setoran panen petani
          </h2>
          <Badge uppercase>DRAF (BELUM DISIMPAN)</Badge>
        </div>

        {/* Header Kolom Desktop */}
        <div className="hidden lg:grid lg:grid-cols-[minmax(0,1.45fr)_90px_minmax(0,1.35fr)_110px_minmax(0,1.35fr)_84px] gap-3 text-xs font-medium text-[var(--text-secondary)]">
          <span>Nama petani</span>
          <span>Grade</span>
          <span>Tingkat kematangan</span>
          <span>Jumlah (kg)</span>
          <span>Tanggal serah ekspor (opsional)</span>
          <span className="sr-only">Aksi</span>
        </div>

        {/* Baris Setoran */}
        <div className="space-y-3.5">
          {rows.map((row, index) => {
            const err = rowErrors[row.id] || {}
            return (
              <div
                key={row.id}
                className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_90px_minmax(0,1.35fr)_110px_minmax(0,1.35fr)_84px] gap-3 items-start pb-3.5 lg:pb-0 border-b lg:border-b-0 border-[var(--border-default)] last:border-b-0 last:pb-0"
              >
                {/* Kolom 1: Nama petani + input ringkas No. WA petani */}
                <div className="space-y-1.5">
                  <label className="block lg:hidden text-xs font-medium text-[var(--text-secondary)]">
                    Nama petani
                  </label>
                  <input
                    type="text"
                    value={row.farmer_name}
                    placeholder={
                      index === 0 ? 'I Wayan Sudarma' : 'Nama petani'
                    }
                    onChange={(event) =>
                      onUpdateRow(row.id, 'farmer_name', event.target.value)
                    }
                    className={[
                      'w-full h-[40px] rounded-[var(--radius-md)] border bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]',
                      err.farmer_name
                        ? 'border-[var(--border-warning)]'
                        : 'border-[var(--border-default)]',
                    ].join(' ')}
                  />
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-[var(--text-secondary)] shrink-0">
                      WA:
                    </span>
                    <input
                      type="text"
                      value={row.farmer_phone}
                      placeholder="081200000101"
                      aria-label={`Nomor WA petani baris ${index + 1}`}
                      onChange={(event) =>
                        onUpdateRow(row.id, 'farmer_phone', event.target.value)
                      }
                      className={[
                        'w-full h-[28px] rounded-[var(--radius-sm)] border bg-[var(--bg-subtle)]/60 px-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:bg-[var(--bg-surface)] focus:border-[var(--text-primary)]',
                        err.farmer_phone
                          ? 'border-[var(--border-warning)]'
                          : 'border-[var(--border-default)]',
                      ].join(' ')}
                    />
                  </div>
                  {err.farmer_name || err.farmer_phone ? (
                    <p className="text-[11px] font-medium text-[var(--text-primary)]">
                      {err.farmer_name || err.farmer_phone}
                    </p>
                  ) : null}
                </div>

                {/* Kolom 2: Grade */}
                <div className="space-y-1">
                  <label className="block lg:hidden text-xs font-medium text-[var(--text-secondary)]">
                    Grade
                  </label>
                  <select
                    value={row.grade}
                    aria-label={`Grade baris ${index + 1}`}
                    onChange={(event) =>
                      onUpdateRow(row.id, 'grade', event.target.value)
                    }
                    className="w-full h-[40px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                  >
                    <option value="A">A</option>
                    <option value="B">B</option>
                  </select>
                </div>

                {/* Kolom 3: Tingkat kematangan */}
                <div className="space-y-1">
                  <label className="block lg:hidden text-xs font-medium text-[var(--text-secondary)]">
                    Tingkat kematangan
                  </label>
                  <select
                    value={row.maturity_level}
                    aria-label={`Tingkat kematangan baris ${index + 1}`}
                    onChange={(event) =>
                      onUpdateRow(row.id, 'maturity_level', event.target.value)
                    }
                    className="w-full h-[40px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                  >
                    {MATURITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Kolom 4: Jumlah (kg) */}
                <div className="space-y-1">
                  <label className="block lg:hidden text-xs font-medium text-[var(--text-secondary)]">
                    Jumlah (kg)
                  </label>
                  <input
                    type="number"
                    min="0.1"
                    step="0.5"
                    value={row.weight_kg}
                    placeholder="40"
                    aria-label={`Jumlah kg baris ${index + 1}`}
                    onChange={(event) =>
                      onUpdateRow(row.id, 'weight_kg', event.target.value)
                    }
                    className={[
                      'w-full h-[40px] rounded-[var(--radius-md)] border bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]',
                      err.weight_kg
                        ? 'border-[var(--border-warning)]'
                        : 'border-[var(--border-default)]',
                    ].join(' ')}
                  />
                  {err.weight_kg ? (
                    <p className="text-[11px] font-medium text-[var(--text-primary)]">
                      {err.weight_kg}
                    </p>
                  ) : null}
                </div>

                {/* Kolom 5: Tanggal serah ekspor (opsional) */}
                <div className="space-y-1">
                  <label className="block lg:hidden text-xs font-medium text-[var(--text-secondary)]">
                    Tanggal serah ekspor (opsional)
                  </label>
                  <OptionalExportDateInput
                    rowId={index + 1}
                    value={row.export_handover_date}
                    minDate={todayWita}
                    onChange={(nextVal) =>
                      onUpdateRow(row.id, 'export_handover_date', nextVal)
                    }
                  />
                  {err.export_handover_date ? (
                    <p className="text-[11px] font-medium text-[var(--text-primary)]">
                      {err.export_handover_date}
                    </p>
                  ) : null}
                </div>

                {/* Kolom 6: Tombol Hapus */}
                <div className="flex lg:justify-end">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={rows.length <= 1}
                    onClick={() => onRemoveRow(row.id)}
                    className="h-[40px] w-full lg:w-[84px]"
                  >
                    Hapus
                  </Button>
                </div>
              </div>
            )
          })}
        </div>

        {/* Tombol Tambah Setoran */}
        <div className="pt-1 space-y-3">
          <Button variant="secondary" size="sm" onClick={onAddRow}>
            <Plus className="w-3.5 h-3.5" />
            Tambah setoran lain
          </Button>

          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Tingkat kematangan: Sangat Matang · Matang · Cukup Matang (siap
            ekspor). Kematangan menjadi dasar umur simpan awal. Alokasi (jual
            langsung, cold storage, ekspor) diputuskan di langkah 3.
          </p>
        </div>
      </section>

      {/* Footer Navigasi Langkah 1 */}
      <div className="flex items-center justify-between gap-3">
        <Button variant="secondary" onClick={onCancel}>
          Batalkan
        </Button>
        <Button variant="primary" onClick={onNext}>
          Berikutnya
        </Button>
      </div>
    </div>
  )
}
