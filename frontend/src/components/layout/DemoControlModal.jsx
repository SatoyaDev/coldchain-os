import { useEffect, useState } from 'react'
import { Clock, Cloud, RotateCcw, Thermometer, X } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import {
  advanceTime,
  resetDemo,
  simulateTemperature,
} from '../../services/api'
import { formatTemp, formatWitaDateTime } from '../../utils/formatters'
import Badge from '../ui/Badge'
import Button from '../ui/Button'

const QUICK_HOURS = [2, 4, 12, 24]

/**
 * Panel Kontrol Demo untuk memajukan jam simulasi, menyimulasikan suhu
 * cold storage, dan mereset seluruh data demo ke kondisi seed.
 */
export default function DemoControlModal() {
  const {
    environment,
    isDemoControlOpen,
    closeDemoControl,
    refreshAllData,
    showToast,
    handleApiError,
  } = useAppData()

  const [customHours, setCustomHours] = useState('6')
  const [tempDraft, setTempDraft] = useState(null)
  const [busyAction, setBusyAction] = useState(null)

  const currentCsTemp =
    environment?.cold_storage_simulator?.current_temp_c ?? 2.0
  const tempInput = tempDraft ?? String(currentCsTemp)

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

  const weather = environment?.weather_bmkg
  const csSim = environment?.cold_storage_simulator
  const isBusy = busyAction !== null

  const handleAdvanceTime = async (hoursValue) => {
    const parsed = Number(hoursValue)
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 168) {
      showToast('Masukkan jumlah jam antara 1 hingga 168 jam.', 'error')
      return
    }
    setBusyAction('time')
    try {
      await advanceTime(parsed)
      await refreshAllData()
      showToast(
        `Waktu simulasi dimajukan +${parsed} jam. Seluruh data diperbarui.`,
        'success'
      )
    } catch (error) {
      handleApiError(error)
    } finally {
      setBusyAction(null)
    }
  }

  const handleCustomTimeSubmit = (event) => {
    event.preventDefault()
    handleAdvanceTime(customHours)
  }

  const handleSimulateTemp = async (event) => {
    event.preventDefault()
    const parsed = Number(tempInput)
    if (!Number.isFinite(parsed) || parsed < -5 || parsed > 40) {
      showToast('Suhu harus antara -5 dan 40 °C.', 'error')
      return
    }
    setBusyAction('temp')
    try {
      await simulateTemperature(parsed)
      await refreshAllData()
      setTempDraft(null)
      showToast(
        `Suhu cold storage disimulasikan menjadi ${formatTemp(parsed)}.`,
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
      await refreshAllData()
      setTempDraft(null)
      showToast(
        result?.message || 'Data demo dikembalikan ke kondisi awal.',
        'success'
      )
    } catch (error) {
      handleApiError(error)
    } finally {
      setBusyAction(null)
    }
  }

  const isTempSafe =
    csSim &&
    csSim.current_temp_c >= csSim.safe_min_temp_c &&
    csSim.current_temp_c <= csSim.safe_max_temp_c

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/30"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="demo-control-title"
    >
      <div
        className="h-full w-full max-w-md bg-[var(--bg-surface)] border-l border-[var(--border-default)] flex flex-col overflow-hidden"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header Panel */}
        <div className="flex items-center justify-between border-b border-[var(--border-default)] px-6 py-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-secondary)]">
              Simulasi & Lingkungan
            </p>
            <h2
              id="demo-control-title"
              className="text-lg font-bold text-[var(--text-primary)]"
            >
              Kontrol Demo
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup Kontrol Demo"
            className="rounded-[var(--radius-md)] border border-[var(--border-default)] p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Konten Panel */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Status Waktu & BMKG */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <Clock className="w-4 h-4 mt-0.5 text-[var(--text-primary)] shrink-0" />
              <div className="min-w-0">
                <p className="text-xs text-[var(--text-secondary)]">
                  Waktu simulasi aktif
                </p>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {environment?.simulated_now
                    ? formatWitaDateTime(environment.simulated_now)
                    : '-'}
                </p>
              </div>
            </div>

            <div className="pt-2.5 border-t border-[var(--border-default)] flex items-start gap-2.5">
              <Cloud className="w-4 h-4 mt-0.5 text-[var(--text-primary)] shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-[var(--text-secondary)]">
                    Sumber cuaca BMKG
                  </p>
                  <Badge variant="outline">
                    {weather?.is_fallback_static
                      ? 'Fallback Statis'
                      : 'BMKG API'}
                  </Badge>
                </div>
                <p className="mt-1 text-xs font-medium text-[var(--text-primary)]">
                  {weather
                    ? `${formatTemp(weather.temperature_c)} · ${weather.condition} · Lembap ${weather.humidity_percent}%`
                    : '-'}
                </p>
                {weather?.region ? (
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {weather.region}
                  </p>
                ) : null}
              </div>
            </div>
          </section>

          {/* Majukan Waktu */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--text-primary)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Majukan Waktu
              </h3>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Memajukan jam simulasi untuk menghitung ulang umur simpan dua
              fase, memicu advisory hub, dan mengevaluasi progres stop
              pengiriman.
            </p>

            <div className="grid grid-cols-4 gap-2">
              {QUICK_HOURS.map((hours) => (
                <Button
                  key={hours}
                  variant="secondary"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => handleAdvanceTime(hours)}
                >
                  +{hours} jam
                </Button>
              ))}
            </div>

            <form
              onSubmit={handleCustomTimeSubmit}
              className="flex items-end gap-2 pt-1"
            >
              <div className="flex-1">
                <label
                  htmlFor="custom-hours-input"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                >
                  Jam kustom (1–168 jam)
                </label>
                <input
                  id="custom-hours-input"
                  type="number"
                  min={1}
                  max={168}
                  step={1}
                  value={customHours}
                  onChange={(event) => setCustomHours(event.target.value)}
                  disabled={isBusy}
                  className="w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={busyAction === 'time'}
                disabled={isBusy}
                className="h-[38px]"
              >
                Majukan
              </Button>
            </form>
          </section>

          {/* Simulasi Suhu Cold Storage */}
          <section className="pt-4 border-t border-[var(--border-default)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Thermometer className="w-4 h-4 text-[var(--text-primary)]" />
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Simulasi Suhu Cold Storage
                </h3>
              </div>
              <Badge>
                {csSim ? formatTemp(csSim.current_temp_c) : '-'}
              </Badge>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Rentang aman:{' '}
              {csSim
                ? `${csSim.safe_min_temp_c}–${csSim.safe_max_temp_c} °C`
                : '0–4 °C'}
              {csSim && !isTempSafe
                ? ' · Peringatan: suhu saat ini di luar batas aman.'
                : ' · Kondisi normal.'}
            </p>

            <form onSubmit={handleSimulateTemp} className="space-y-3">
              <div>
                <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] mb-1">
                  <span>-5 °C</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    Target: {formatTemp(Number(tempInput))}
                  </span>
                  <span>40 °C</span>
                </div>
                <input
                  aria-label="Slider suhu cold storage"
                  type="range"
                  min={-5}
                  max={40}
                  step={0.5}
                  value={tempInput}
                  onChange={(event) => setTempDraft(event.target.value)}
                  disabled={isBusy}
                  className="w-full accent-[var(--text-primary)] cursor-pointer"
                />
              </div>

              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label
                    htmlFor="sim-temp-input"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Nilai suhu (-5 s.d. 40 °C)
                  </label>
                  <input
                    id="sim-temp-input"
                    type="number"
                    min={-5}
                    max={40}
                    step={0.5}
                    value={tempInput}
                    onChange={(event) => setTempDraft(event.target.value)}
                    disabled={isBusy}
                    className="w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--text-primary)]"
                  />
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={busyAction === 'temp'}
                  disabled={isBusy}
                  className="h-[38px]"
                >
                  Terapkan Suhu
                </Button>
              </div>
            </form>
          </section>

          {/* Reset Data Demo */}
          <section className="pt-4 border-t border-[var(--border-default)] space-y-3">
            <div className="flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-[var(--text-primary)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Reset Data Demo
              </h3>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Mengembalikan seluruh batch, pesanan, rencana pengiriman, suhu,
              dan jam simulasi ke kondisi awal data seed.
            </p>
            <Button
              variant="secondary"
              fullWidth
              loading={busyAction === 'reset'}
              disabled={isBusy}
              onClick={handleResetDemo}
            >
              Reset Data Demo
            </Button>
          </section>
        </div>
      </div>
    </div>
  )
}
