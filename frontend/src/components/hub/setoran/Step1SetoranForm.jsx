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
 * saat kosong agar tampilan identik dengan wireframe.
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
 * Persis 5 kolom input + tombol Hapus tanpa kolom nomor HP di UI.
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
  const [expandedRowId, setExpandedRowId] = useState(() => rows[0]?.id ?? null)

  const activeExpandedId = rows.some((row) => row.id === expandedRowId)
    ? expandedRowId
    : (rows[0]?.id ?? null)

  const handleMobileAddRow = () => {
    const createdId = onAddRow()
    if (createdId !== undefined && createdId !== null) {
      setExpandedRowId(createdId)
    }
  }

  const handleMobileNext = () => {
    const firstInvalid = rows.find((row) => {
      const weight = Number(row.weight_kg)
      const hasInvalidDate =
        row.export_handover_date &&
        todayWita &&
        row.export_handover_date < todayWita
      return (
        !String(row.farmer_name || '').trim() ||
        !Number.isFinite(weight) ||
        weight <= 0 ||
        hasInvalidDate
      )
    })
    if (firstInvalid) {
      setExpandedRowId(firstInvalid.id)
    }
    onNext()
  }

  return (
    <>
      {/* Tampilan Mobile (< md) persis wireframe Setoran 1 – Daftar Setoran */}
      <div className="md:hidden space-y-3.5 pb-28">
        <p className="text-xs text-[var(--text-secondary)]">
          Catat petani, grade, kematangan, dan jumlah.
        </p>

        <div className="space-y-3">
          {rows.map((row, index) => {
            const err = rowErrors[row.id] || {}
            const isExpanded = row.id === activeExpandedId
            const hasRowError = Object.keys(err).length > 0

            if (!isExpanded) {
              const maturityLabel =
                MATURITY_LABELS[row.maturity_level] || row.maturity_level
              const weightLabel = row.weight_kg ? `${row.weight_kg} kg` : '0 kg'
              return (
                <section
                  key={row.id}
                  className={[
                    'rounded-2xl border bg-[var(--bg-surface)] px-4 py-3.5 flex items-center justify-between gap-3',
                    hasRowError
                      ? 'border-[var(--border-warning)]'
                      : 'border-[var(--border-default)]',
                  ].join(' ')}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                      Setoran {index + 1} ·{' '}
                      {String(row.farmer_name || '').trim() || 'Belum diisi'}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)] truncate">
                      Grade {row.grade} · {maturityLabel} · {weightLabel}
                    </p>
                    {hasRowError ? (
                      <p className="mt-1 text-[11px] font-medium text-[var(--border-warning)]">
                        Data perlu dilengkapi
                      </p>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    onClick={() => setExpandedRowId(row.id)}
                    className="shrink-0 text-xs font-bold text-[var(--text-primary)] px-2 py-1 rounded-[var(--radius-sm)] hover:bg-[var(--bg-subtle)]"
                  >
                    Ubah
                  </button>
                </section>
              )
            }

            return (
              <section
                key={row.id}
                className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 space-y-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[var(--text-primary)]">
                    Setoran {index + 1}
                  </h2>
                  {rows.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => onRemoveRow(row.id)}
                      className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2 py-1 rounded-[var(--radius-sm)] hover:bg-[var(--bg-subtle)]"
                    >
                      Hapus
                    </button>
                  ) : null}
                </div>

                {/* Nama petani */}
                <div className="space-y-1">
                  <label className="block text-xs text-[var(--text-secondary)]">
                    Nama petani
                  </label>
                  <input
                    type="text"
                    value={row.farmer_name}
                    placeholder={
                      index === 0 ? 'I Wayan Sudarma' : 'Nama petani'
                    }
                    aria-label={`Nama petani setoran ${index + 1}`}
                    onChange={(event) =>
                      onUpdateRow(row.id, 'farmer_name', event.target.value)
                    }
                    className={[
                      'w-full h-[42px] rounded-xl border bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]',
                      err.farmer_name
                        ? 'border-[var(--border-warning)]'
                        : 'border-[var(--border-default)]',
                    ].join(' ')}
                  />
                  {err.farmer_name ? (
                    <p className="text-[11px] font-medium text-[var(--border-warning)]">
                      {err.farmer_name}
                    </p>
                  ) : null}
                </div>

                {/* Baris 2 kolom: Grade + Jumlah (kg) */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs text-[var(--text-secondary)]">
                      Grade
                    </label>
                    <select
                      value={row.grade}
                      aria-label={`Grade setoran ${index + 1}`}
                      onChange={(event) =>
                        onUpdateRow(row.id, 'grade', event.target.value)
                      }
                      className="w-full h-[42px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                    >
                      <option value="A">A</option>
                      <option value="B">B</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs text-[var(--text-secondary)]">
                      Jumlah (kg)
                    </label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={row.weight_kg}
                      placeholder="40"
                      aria-label={`Jumlah kg setoran ${index + 1}`}
                      onChange={(event) =>
                        onUpdateRow(row.id, 'weight_kg', event.target.value)
                      }
                      className={[
                        'w-full h-[42px] rounded-xl border bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:outline-none focus:border-[var(--text-primary)]',
                        err.weight_kg
                          ? 'border-[var(--border-warning)]'
                          : 'border-[var(--border-default)]',
                      ].join(' ')}
                    />
                    {err.weight_kg ? (
                      <p className="text-[11px] font-medium text-[var(--border-warning)]">
                        {err.weight_kg}
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* Tingkat kematangan */}
                <div className="space-y-1">
                  <label className="block text-xs text-[var(--text-secondary)]">
                    Tingkat kematangan
                  </label>
                  <select
                    value={row.maturity_level}
                    aria-label={`Tingkat kematangan setoran ${index + 1}`}
                    onChange={(event) =>
                      onUpdateRow(row.id, 'maturity_level', event.target.value)
                    }
                    className="w-full h-[42px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                  >
                    {MATURITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Tanggal serah ekspor (opsional) */}
                <div className="space-y-1">
                  <label className="block text-xs text-[var(--text-secondary)]">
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
                    <p className="text-[11px] font-medium text-[var(--border-warning)]">
                      {err.export_handover_date}
                    </p>
                  ) : null}
                </div>
              </section>
            )
          })}
        </div>

        {/* Tombol outline lebar penuh + Tambah setoran lain */}
        <Button
          variant="secondary"
          fullWidth
          onClick={handleMobileAddRow}
          className="rounded-xl py-3 text-sm font-semibold"
        >
          + Tambah setoran lain
        </Button>

        {/* Sticky Bottom CTA Mobile */}
        <div className="fixed bottom-0 inset-x-0 z-30 md:hidden border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3">
          <Button
            variant="primary"
            fullWidth
            onClick={handleMobileNext}
            className="rounded-xl py-3 text-sm font-semibold"
          >
            Berikutnya: Harga
          </Button>
        </div>
      </div>

      {/* Tampilan Tablet (md sampai < lg) persis desain Input Setoran 1 tablet */}
      <div className="hidden md:block lg:hidden space-y-5">
        <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
          {/* Header Kartu */}
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Setoran panen petani
            </h2>
            <Badge uppercase>DRAF (BELUM DISIMPAN)</Badge>
          </div>

          {/* Daftar Sub-kartu Setoran N */}
          <div className="space-y-4">
            {rows.map((row, index) => {
              const err = rowErrors[row.id] || {}
              return (
                <div
                  key={row.id}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/35 p-4 space-y-3.5"
                >
                  {/* Judul Setoran N + Tombol Hapus */}
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      Setoran {index + 1}
                    </h3>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={rows.length <= 1}
                      onClick={() => onRemoveRow(row.id)}
                      className="rounded-xl px-4"
                    >
                      Hapus
                    </Button>
                  </div>

                  {/* Baris 1: 3 kolom (Nama petani, Grade, Tingkat kematangan) */}
                  <div className="grid grid-cols-3 gap-3 items-start">
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-[var(--text-secondary)]">
                        Nama petani
                      </label>
                      <input
                        type="text"
                        value={row.farmer_name}
                        placeholder={
                          index === 0 ? 'I Wayan Sudarma' : 'Nama petani'
                        }
                        aria-label={`Nama petani tablet setoran ${index + 1}`}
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
                      {err.farmer_name ? (
                        <p className="text-[11px] font-medium text-[var(--border-warning)]">
                          {err.farmer_name}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-[var(--text-secondary)]">
                        Grade
                      </label>
                      <select
                        value={row.grade}
                        aria-label={`Grade tablet setoran ${index + 1}`}
                        onChange={(event) =>
                          onUpdateRow(row.id, 'grade', event.target.value)
                        }
                        className="w-full h-[40px] rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                      >
                        <option value="A">A</option>
                        <option value="B">B</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-[var(--text-secondary)]">
                        Tingkat kematangan
                      </label>
                      <select
                        value={row.maturity_level}
                        aria-label={`Tingkat kematangan tablet setoran ${index + 1}`}
                        onChange={(event) =>
                          onUpdateRow(
                            row.id,
                            'maturity_level',
                            event.target.value
                          )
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
                  </div>

                  {/* Baris 2: 2 kolom (Jumlah kg, Tanggal serah ekspor opsional) */}
                  <div className="grid grid-cols-2 gap-3 items-start">
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-[var(--text-secondary)]">
                        Jumlah (kg)
                      </label>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={row.weight_kg}
                        placeholder="40"
                        aria-label={`Jumlah kg tablet setoran ${index + 1}`}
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
                        <p className="text-[11px] font-medium text-[var(--border-warning)]">
                          {err.weight_kg}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-[var(--text-secondary)]">
                        Tanggal serah ekspor (opsional)
                      </label>
                      <OptionalExportDateInput
                        rowId={`tablet-${index + 1}`}
                        value={row.export_handover_date}
                        minDate={todayWita}
                        onChange={(nextVal) =>
                          onUpdateRow(row.id, 'export_handover_date', nextVal)
                        }
                      />
                      {err.export_handover_date ? (
                        <p className="text-[11px] font-medium text-[var(--border-warning)]">
                          {err.export_handover_date}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Tombol Lebar Penuh + Tambah setoran lain */}
          <Button
            variant="secondary"
            fullWidth
            onClick={onAddRow}
            className="rounded-xl py-2.5 text-sm font-semibold"
          >
            + Tambah setoran lain
          </Button>

          {/* Catatan Kaki di Dalam Kartu */}
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Tingkat kematangan: Sangat Matang · Matang · Cukup Matang (siap
            ekspor). Kematangan menjadi dasar umur simpan awal. Alokasi
            diputuskan di langkah 3.
          </p>
        </section>

        {/* Baris Aksi Bawah Tablet: Batalkan kiri, Berikutnya: Harga kanan */}
        <div className="flex items-center justify-between gap-3">
          <Button
            variant="secondary"
            onClick={onCancel}
            className="rounded-xl px-5"
          >
            Batalkan
          </Button>
          <Button
            variant="primary"
            onClick={onNext}
            className="rounded-xl px-5"
          >
            Berikutnya: Harga
          </Button>
        </div>
      </div>

      {/* Tampilan Desktop (>= lg) — identik tanpa perubahan */}
      <div className="hidden lg:block space-y-5">
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-5">
          {/* Header Kartu */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Setoran panen petani
            </h2>
            <Badge uppercase>DRAF (BELUM DISIMPAN)</Badge>
          </div>

          {/* Header Kolom Desktop (Persis 5 Kolom + Aksi) */}
          <div className="hidden lg:grid lg:grid-cols-[minmax(0,1.45fr)_96px_minmax(0,1.35fr)_116px_minmax(0,1.4fr)_84px] gap-3 text-xs font-medium text-[var(--text-secondary)]">
            <span>Nama petani</span>
            <span>Grade</span>
            <span>Tingkat kematangan</span>
            <span>Jumlah (kg)</span>
            <span>Tanggal serah ekspor (opsional)</span>
            <span className="sr-only">Aksi</span>
          </div>

          {/* Baris Setoran */}
          <div className="space-y-3">
            {rows.map((row, index) => {
              const err = rowErrors[row.id] || {}
              return (
                <div
                  key={row.id}
                  className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_96px_minmax(0,1.35fr)_116px_minmax(0,1.4fr)_84px] gap-3 items-start pb-3.5 lg:pb-0 border-b lg:border-b-0 border-[var(--border-default)] last:border-b-0 last:pb-0"
                >
                  {/* Kolom 1: Nama petani */}
                  <div className="space-y-1">
                    <label className="block lg:hidden text-xs font-medium text-[var(--text-secondary)]">
                      Nama petani
                    </label>
                    <input
                      type="text"
                      value={row.farmer_name}
                      placeholder={
                        index === 0 ? 'I Wayan Sudarma' : 'Nama petani'
                      }
                      aria-label={`Nama petani baris ${index + 1}`}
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
                    {err.farmer_name ? (
                      <p className="text-[11px] font-medium text-[var(--text-primary)]">
                        {err.farmer_name}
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
                        onUpdateRow(
                          row.id,
                          'maturity_level',
                          event.target.value
                        )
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
                      min="0.01"
                      step="0.01"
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

          {/* Tombol Tambah Setoran & Catatan Bawah */}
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

        {/* Footer Kanan Bawah */}
        <div className="flex items-center justify-end gap-3">
          <Button variant="secondary" onClick={onCancel}>
            Batalkan
          </Button>
          <Button variant="primary" onClick={onNext}>
            Berikutnya
          </Button>
        </div>
      </div>
    </>
  )
}
