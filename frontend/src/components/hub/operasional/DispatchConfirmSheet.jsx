import { useEffect } from 'react'
import { formatWeight } from '../../../utils/formatters'
import Badge from '../../ui/Badge'
import Button from '../../ui/Button'

/**
 * Menghitung total berat pesanan (kg) dari seluruh batch_items,
 * memakai actual_kg jika sudah ditimbang ulang.
 */
function getTaskTotalKg(task) {
  const items = Array.isArray(task?.batch_items) ? task.batch_items : []
  const total = items.reduce((sum, item) => {
    const kg =
      item.actual_kg !== null && item.actual_kg !== undefined
        ? Number(item.actual_kg)
        : Number(item.expected_kg || 0)
    return sum + (Number.isFinite(kg) ? kg : 0)
  }, 0)
  return Math.round((total + Number.EPSILON) * 100) / 100
}

/**
 * Bottom Sheet Konfirmasi Pesanan Sudah Dikirim khusus mobile (< md)
 * sesuai wireframe "Operasional – Konfirmasi Pesanan Sudah Dikirim (sheet)".
 */
export default function DispatchConfirmSheet({
  group,
  loading = false,
  onConfirm,
  onClose,
}) {
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !loading) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, loading])

  if (!group) {
    return null
  }

  const tasks = Array.isArray(group.tasks) ? group.tasks : []

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-[var(--text-primary)]/45 md:hidden"
      onClick={() => {
        if (!loading) {
          onClose()
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="dispatch-confirm-sheet-title"
    >
      <div
        className="w-full max-h-[90vh] overflow-y-auto rounded-t-3xl bg-[var(--bg-surface)] px-5 pt-3 pb-6"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Drag handle monokrom */}
        <div
          aria-hidden="true"
          className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--border-default)]"
        />

        <div className="space-y-4">
          {/* Judul & subteks */}
          <div className="space-y-1.5">
            <h2
              id="dispatch-confirm-sheet-title"
              className="text-xl font-bold tracking-tight text-[var(--text-primary)] leading-snug"
            >
              Konfirmasi: pesanan sudah dikirim?
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              {tasks.length} pesanan akan ditandai Sedang Dikirim dan pembeli
              melihat statusnya menjadi Dikirim.
            </p>
          </div>

          {/* Daftar ringkas pesanan dalam rencana terpilih */}
          <div className="space-y-2.5">
            {tasks.map((task) => {
              const totalKg = getTaskTotalKg(task)
              return (
                <div
                  key={`confirm-dispatch-${task.order_id}`}
                  className="rounded-xl bg-[var(--bg-subtle)] px-4 py-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                      {task.order_id} · {formatWeight(totalKg)}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] truncate">
                      {task.destination_name}
                    </p>
                  </div>
                  <Badge
                    variant="outline"
                    uppercase
                    className="bg-[var(--bg-surface)] text-[10px] font-bold text-[var(--text-primary)] shrink-0"
                  >
                    SIAP DIKIRIM
                  </Badge>
                </div>
              )
            })}
          </div>

          {/* Kotak peringatan monokrom */}
          <div className="rounded-xl border border-[var(--border-warning)] bg-[var(--bg-warning-subtle)] p-3 flex items-start gap-2.5">
            <span className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-primary)] shrink-0 mt-0.5">
              PERINGATAN
            </span>
            <p className="text-xs leading-relaxed text-[var(--text-primary)]">
              Pastikan truk benar-benar sudah berangkat membawa semua pesanan
              ini.
            </p>
          </div>

          {/* 2 tombol lebar penuh bertumpuk */}
          <div className="space-y-2.5 pt-1">
            <Button
              type="button"
              variant="primary"
              fullWidth
              loading={loading}
              disabled={loading || group.trip_status !== 'DISETUJUI'}
              onClick={onConfirm}
              className="rounded-xl py-3 text-sm font-semibold"
            >
              Ya, Pesanan Sudah Dikirim
            </Button>
            <Button
              type="button"
              variant="secondary"
              fullWidth
              disabled={loading}
              onClick={onClose}
              className="rounded-xl py-3 text-sm font-semibold"
            >
              Batal
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
