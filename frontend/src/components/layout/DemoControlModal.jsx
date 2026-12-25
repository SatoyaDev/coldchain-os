import { useEffect, useState } from 'react'
import { useAppData } from '../../context/AppDataContext'
import {
  advanceTime,
  resetDemo,
  simulateTemperature,
} from '../../services/api'
import { formatTemp } from '../../utils/formatters'
import Badge from '../ui/Badge'
import Button from '../ui/Button'

const TEMP_PRESETS = [
  { label: 'Optimal', value: 2 },
  { label: 'AC Rusak', value: 10 },
  { label: 'Padam', value: 15 },
]

function getTemperatureStatusLabel(tempC) {
  const num = Number(tempC)
  if (!Number.isFinite(num)) {
    return 'OPTIMAL'
  }
  if (num > 10) {
    return 'KRITIS'
  }
  if (num > 4 || num < 0) {
    return 'WASPADA'
  }
  return 'OPTIMAL'
}

function formatTempDisplay(tempC) {
  const formatted = formatTemp(tempC)
  if (formatted === '-') {
    return '-'
  }
  return formatted.replace('°C', ' °C')
}

/**
 * Format jam simulasi WITA: "Senin, 21 Des 2026 · 11.55 WITA"
 */
function formatDemoWitaClock(isoString) {
  if (!isoString) {
    return '-'
  }
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) {
    return '-'
  }
  const datePart = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Makassar',
  }).format(date)

  const timePart = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Makassar',
  })
    .format(date)
    .replace(':', '.')

  return `${datePart} · ${timePart} WITA`
}

/**
 * Modal tengah 3 kolom Kontrol Demo (suhu cold storage, time-warp, reset data).
 */
export default function DemoControlModal() {
  const {
    environment,
    isDemoControlOpen,
    closeDemoControl,
    triggerRefresh,
    showToast,
    handleApiError,
  } = useAppData()

  const [tempDraft, setTempDraft] = useState(null)
  const [busyAction, setBusyAction] = useState(null)

  const currentCsTemp =
    environment?.cold_storage_simulator?.current_temp_c ?? 2.0
  const displayedTemp = tempDraft !== null ? Number(tempDraft) : Number(currentCsTemp)
  const sliderValue = Math.min(15, Math.max(0, displayedTemp))

  const handleClose = () => {
    setTempDraft(null)
    closeDemoControl()
  }

  useEffect(() => {
    if (!isDemoControlOpen) {
      return undefined
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setTempDraft(null)
        closeDemoControl()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isDemoControlOpen, closeDemoControl])

  if (!isDemoControlOpen) {
    return null
  }

  const isBusy = busyAction !== null
  const tempStatus = getTemperatureStatusLabel(displayedTemp)

  const commitTemperature = async (targetTemp) => {
    const parsed = Number(targetTemp)
    if (!Number.isFinite(parsed) || parsed < -5 || parsed > 40) {
      showToast('Suhu harus antara -5 dan 40 °C.', 'error')
      return
    }
    setBusyAction('temp')
    try {
      await simulateTemperature(parsed)
      await triggerRefresh()
      setTempDraft(null)
      showToast(
        `Suhu cold storage disimulasikan menjadi ${formatTempDisplay(parsed)}.`,
        'success'
      )
    } catch (error) {
      setTempDraft(null)
      handleApiError(error)
    } finally {
      setBusyAction(null)
    }
  }

  const handleSliderCommit = () => {
    if (tempDraft === null || isBusy) {
      return
    }
    const parsed = Number(tempDraft)
    if (parsed === Number(currentCsTemp)) {
      setTempDraft(null)
      return
    }
    commitTemperature(parsed)
  }

  const handleAdvanceTime = async (hoursValue) => {
    const parsedHours = Number(hoursValue)
    if (!Number.isFinite(parsedHours) || parsedHours < 1 || parsedHours > 168) {
      showToast('Jumlah jam simulasi harus antara 1 sampai 168 jam.', 'error')
      return
    }
    setBusyAction(`time-${parsedHours}`)
    try {
      await advanceTime(parsedHours)
      await triggerRefresh()
      showToast(
        `Waktu simulasi dimajukan +${parsedHours} jam. Seluruh data diperbarui.`,
        'success'
      )
    } catch (error) {
      handleApiError(error)
    } finally {
      setBusyAction(null)
    }
  }

  const handleResetDemo = async () => {
    setBusyAction('reset')
    try {
      const result = await resetDemo()
      await triggerRefresh()
      setTempDraft(null)
      showToast(
        result?.message || 'Data demo dikembalikan ke kondisi awal.',
        'success'
      )
    } catch (error) {
      if (error?.status === 403) {
        const detail =
          (typeof error?.detail === 'string' && error.detail.trim()) ||
          (typeof error?.message === 'string' && error.message.trim()) ||
          'Reset data demo dinonaktifkan di server ini.'
        showToast(detail, 'error', 6000)
      } else {
        handleApiError(error)
      }
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end md:items-center justify-center bg-[var(--text-primary)]/45 p-0 md:p-6 overflow-y-auto"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="demo-control-title"
    >
      {/* Bottom Sheet Mobile (< md) persis wireframe Kontrol Demo (sheet) */}
      <div
        className="md:hidden w-full max-h-[90vh] overflow-y-auto rounded-t-3xl border-t border-x border-[var(--border-default)] bg-[var(--bg-surface)] px-4 pt-3 pb-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Drag handle */}
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1 w-10 rounded-[var(--radius-pill)] bg-[var(--border-default)]"
        />

        {/* Header Sheet */}
        <header>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              Kontrol Demo
            </h2>
            <Badge uppercase variant="outline" className="bg-[var(--badge-bg)]">
              DEMO
            </Badge>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
            Kontrol demo berfungsi hanya untuk simulasi saat penilaian oleh
            juri.
          </p>
        </header>

        {/* 3 Kartu Bertumpuk Vertikal */}
        <div className="mt-4 space-y-3.5">
          {/* Kartu 1: Simulasi suhu cold storage */}
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Simulasi suhu cold storage
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Ubah suhu fasilitas untuk melihat kategori dan sisa umur batch
              berubah.
            </p>

            {/* Kotak Suhu Saat Ini */}
            <div className="mt-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/55 px-3.5 py-3">
              <p className="text-xs text-[var(--text-secondary)]">
                Suhu saat ini
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2.5">
                <span className="text-[28px] font-bold tracking-tight text-[var(--text-primary)] leading-none">
                  {formatTempDisplay(displayedTemp)}
                </span>
                <Badge uppercase variant="outline" className="bg-[var(--badge-bg)]">
                  {tempStatus}
                </Badge>
              </div>
            </div>

            {/* Slider 0°C - 15°C */}
            <div className="mt-3.5">
              <input
                aria-label="Slider suhu cold storage mobile"
                type="range"
                min={0}
                max={15}
                step={0.5}
                value={sliderValue}
                disabled={isBusy}
                onChange={(event) => setTempDraft(event.target.value)}
                onPointerUp={handleSliderCommit}
                onKeyUp={handleSliderCommit}
                className="w-full accent-[var(--text-primary)] cursor-pointer"
              />
              <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>0°C</span>
                <span>15°C</span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                Efek perubahan suhu baru terlihat setelah waktu dimajukan.
              </p>
            </div>

            {/* 3 Tombol Preset */}
            <div className="mt-3 grid grid-cols-3 gap-2">
              {TEMP_PRESETS.map((preset) => (
                <Button
                  key={preset.label}
                  variant="secondary"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => {
                    setTempDraft(String(preset.value))
                    commitTemperature(preset.value)
                  }}
                  className="px-2 py-2.5 rounded-xl font-semibold whitespace-nowrap"
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </section>

          {/* Kartu 2: Simulasi waktu (time-warp) */}
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Simulasi waktu (time-warp)
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Majukan jam sistem untuk melihat umur simpan dan perjalanan
              berjalan.
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <Button
                variant="secondary"
                size="sm"
                loading={busyAction === 'time-12'}
                disabled={isBusy}
                onClick={() => handleAdvanceTime(12)}
                className="py-2.5 rounded-xl font-semibold"
              >
                +12 jam
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={busyAction === 'time-24'}
                disabled={isBusy}
                onClick={() => handleAdvanceTime(24)}
                className="py-2.5 rounded-xl font-semibold"
              >
                +24 jam
              </Button>
            </div>
          </section>

          {/* Kartu 3: Reset Data Demo */}
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Reset Data Demo
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Mengembalikan semua data ke kondisi awal demo.
            </p>

            <div className="mt-3">
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                loading={busyAction === 'reset'}
                disabled={isBusy}
                onClick={handleResetDemo}
                className="py-2.5 rounded-xl font-semibold"
              >
                Reset Data Demo
              </Button>
            </div>
          </section>
        </div>

        {/* Tombol Tutup Lebar Penuh */}
        <div className="mt-4">
          <Button
            variant="primary"
            fullWidth
            onClick={handleClose}
            className="rounded-xl py-3 text-sm font-semibold"
          >
            Tutup
          </Button>
        </div>
      </div>

      {/* Modal Terpusat Tablet (md sampai < lg) persis desain Kontrol Demo (modal) tablet */}
      <div
        className="hidden md:block lg:hidden w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xl my-auto"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header Modal Tablet */}
        <header>
          <div className="flex items-center justify-between gap-3">
            <h2
              id="demo-control-tablet-title"
              className="text-xl font-bold tracking-tight text-[var(--text-primary)]"
            >
              Kontrol Demo
            </h2>
            <Badge
              uppercase
              variant="outline"
              className="bg-[var(--badge-bg)] shrink-0"
            >
              DEMO
            </Badge>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
            Hanya untuk simulasi saat presentasi. Mengubah suhu atau waktu
            memperbarui sisa umur simpan; semua keputusan tetap di tangan
            pengelola.
          </p>
        </header>

        {/* 3 Sub-Kartu Bertumpuk */}
        <div className="mt-4 space-y-3.5">
          {/* Sub-Kartu 1: Simulasi suhu cold storage */}
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Simulasi suhu cold storage
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Ubah suhu fasilitas untuk melihat kategori dan sisa umur batch
              berubah.
            </p>

            {/* Kotak Suhu Saat Ini */}
            <div className="mt-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/55 px-4 py-3">
              <p className="text-xs text-[var(--text-secondary)]">
                Suhu saat ini
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                <span className="text-3xl font-bold tracking-tight text-[var(--text-primary)] leading-none">
                  {formatTempDisplay(displayedTemp)}
                </span>
                <Badge
                  uppercase
                  variant="outline"
                  className="bg-[var(--badge-bg)]"
                >
                  {tempStatus}
                </Badge>
              </div>
            </div>

            {/* Slider 0°C - 15°C */}
            <div className="mt-3.5">
              <input
                aria-label="Slider suhu cold storage tablet"
                type="range"
                min={0}
                max={15}
                step={0.5}
                value={sliderValue}
                disabled={isBusy}
                onChange={(event) => setTempDraft(event.target.value)}
                onPointerUp={handleSliderCommit}
                onKeyUp={handleSliderCommit}
                className="w-full accent-[var(--text-primary)] cursor-pointer"
              />
              <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>0°C</span>
                <span>15°C</span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                Efek perubahan suhu baru terlihat setelah waktu dimajukan.
              </p>
            </div>

            {/* 3 Tombol Preset */}
            <div className="mt-3 grid grid-cols-3 gap-2">
              {TEMP_PRESETS.map((preset) => (
                <Button
                  key={`tablet-${preset.label}`}
                  variant="secondary"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => {
                    setTempDraft(String(preset.value))
                    commitTemperature(preset.value)
                  }}
                  className="px-2 py-2.5 rounded-xl font-semibold whitespace-nowrap"
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </section>

          {/* Sub-Kartu 2: Simulasi waktu (time-warp) */}
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Simulasi waktu (time-warp)
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Majukan jam sistem untuk melihat umur simpan dan perjalanan
              berjalan.
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <Button
                variant="secondary"
                size="sm"
                loading={busyAction === 'time-12'}
                disabled={isBusy}
                onClick={() => handleAdvanceTime(12)}
                className="py-2.5 rounded-xl font-semibold"
              >
                +12 jam
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={busyAction === 'time-24'}
                disabled={isBusy}
                onClick={() => handleAdvanceTime(24)}
                className="py-2.5 rounded-xl font-semibold"
              >
                +24 jam
              </Button>
            </div>
          </section>

          {/* Sub-Kartu 3: Reset Data Demo */}
          <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Reset Data Demo
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Mengembalikan semua data ke kondisi awal demo.
            </p>

            <div className="mt-3">
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                loading={busyAction === 'reset'}
                disabled={isBusy}
                onClick={handleResetDemo}
                className="py-2.5 rounded-xl font-semibold"
              >
                Reset Data Demo
              </Button>
            </div>
          </section>
        </div>

        {/* Tombol Primer Kanan Bawah */}
        <div className="mt-5 flex justify-end">
          <Button
            variant="primary"
            onClick={handleClose}
            className="rounded-xl min-w-[96px]"
          >
            Tutup
          </Button>
        </div>
      </div>

      {/* Modal Tengah 3 Kolom Desktop (>= lg) — identik tanpa perubahan */}
      <div
        className="hidden lg:block w-full max-w-5xl rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] p-6 sm:p-8 shadow-xl my-auto"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header Modal */}
        <header>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="demo-control-title"
              className="text-2xl sm:text-[26px] font-bold tracking-tight text-[var(--text-primary)]"
            >
              Kontrol Demo
            </h2>
            <Badge uppercase>DEMO</Badge>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)] max-w-2xl">
            Hanya untuk simulasi saat presentasi. Mengubah suhu atau waktu
            memperbarui sisa umur simpan, dan semua keputusan tetap di tangan
            pengelola.
          </p>
        </header>

        {/* Grid 3 Kolom Kartu Sejajar Tinggi Sama */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
          {/* Kolom 1: Simulasi suhu cold storage */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-subtle)]/55 p-5 flex flex-col">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Simulasi suhu cold storage
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Ubah suhu fasilitas untuk melihat kategori dan sisa umur batch
              berubah.
            </p>

            {/* Kotak Putih Suhu Saat Ini */}
            <div className="mt-4 rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
              <p className="text-xs text-[var(--text-secondary)]">
                Suhu saat ini
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                <span className="text-3xl font-bold tracking-tight text-[var(--text-primary)] leading-none">
                  {formatTempDisplay(displayedTemp)}
                </span>
                <Badge uppercase>{tempStatus}</Badge>
              </div>
            </div>

            {/* Slider Horizontal 0°C - 15°C */}
            <div className="mt-4">
              <input
                aria-label="Slider suhu cold storage"
                type="range"
                min={0}
                max={15}
                step={0.5}
                value={sliderValue}
                disabled={isBusy}
                onChange={(event) => setTempDraft(event.target.value)}
                onPointerUp={handleSliderCommit}
                onKeyUp={handleSliderCommit}
                className="w-full accent-[var(--text-primary)] cursor-pointer"
              />
              <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>0°C</span>
                <span>15°C</span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                Efek perubahan suhu baru terlihat setelah waktu dimajukan.
              </p>
            </div>

            {/* 3 Tombol Preset Sejajar */}
            <div className="mt-auto pt-4 grid grid-cols-3 gap-2">
              {TEMP_PRESETS.map((preset) => (
                <Button
                  key={preset.label}
                  variant="secondary"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => {
                    setTempDraft(String(preset.value))
                    commitTemperature(preset.value)
                  }}
                  className="px-2 whitespace-nowrap"
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </section>

          {/* Kolom 2: Simulasi waktu (time-warp) */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-subtle)]/55 p-5 flex flex-col">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Simulasi waktu (time-warp)
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Majukan jam sistem untuk melihat umur simpan dan perjalanan
              berjalan.
            </p>

            {/* Kotak Putih Jam Sistem */}
            <div className="mt-4 rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
              <p className="text-xs text-[var(--text-secondary)]">
                Jam sistem sekarang
              </p>
              <p className="mt-1.5 text-[13px] sm:text-sm font-bold text-[var(--text-primary)] leading-snug break-words">
                {formatDemoWitaClock(environment?.simulated_now)}
              </p>
            </div>

            {/* 2 Tombol Time-warp Sejajar */}
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <Button
                variant="secondary"
                size="sm"
                loading={busyAction === 'time-12'}
                disabled={isBusy}
                onClick={() => handleAdvanceTime(12)}
              >
                +12 jam
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={busyAction === 'time-24'}
                disabled={isBusy}
                onClick={() => handleAdvanceTime(24)}
              >
                +24 jam
              </Button>
            </div>
          </section>

          {/* Kolom 3: Reset Data Demo */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-subtle)]/55 p-5 flex flex-col">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Reset Data Demo
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Mengembalikan semua data ke kondisi awal demo.
            </p>

            {/* Kotak Berbingkai Gelap Tegas */}
            <div className="mt-4 rounded-[var(--radius-lg)] border-[1.5px] border-[var(--text-primary)] bg-[var(--bg-surface)] p-4 flex items-start gap-3">
              <span
                aria-hidden="true"
                className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[var(--text-primary)] text-[var(--btn-primary-text)] text-xs font-bold shrink-0 mt-0.5"
              >
                !
              </span>
              <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                Perubahan suhu, waktu, dan keputusan selama demo akan kembali ke
                data awal.
              </p>
            </div>

            {/* Tombol Reset Lebar Penuh di Bagian Bawah Kartu */}
            <div className="mt-auto pt-4">
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                loading={busyAction === 'reset'}
                disabled={isBusy}
                onClick={handleResetDemo}
              >
                Reset Data Demo
              </Button>
            </div>
          </section>
        </div>

        {/* Footer Kanan Bawah */}
        <div className="mt-6 flex justify-end">
          <Button
            variant="primary"
            onClick={handleClose}
            className="min-w-[108px]"
          >
            Tutup
          </Button>
        </div>
      </div>
    </div>
  )
}
