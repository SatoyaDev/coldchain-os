import Badge from '../ui/Badge'

/**
 * Bar info monokrom standar sesuai wireframe Pembeli:
 * pill "PEMBAYARAN DISIMULASIKAN" + penjelasan prototipe.
 */
export default function SimulatedPaymentBar({ className = '' }) {
  return (
    <div
      className={[
        'rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 flex flex-wrap items-center gap-3',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Badge variant="outline" uppercase className="shrink-0">
        PEMBAYARAN DISIMULASIKAN
      </Badge>
      <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-snug">
        Tidak ada transaksi uang sungguhan. Ini prototipe untuk demonstrasi.
      </p>
    </div>
  )
}
