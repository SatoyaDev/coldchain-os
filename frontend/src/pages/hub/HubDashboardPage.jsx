import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { useAppData } from '../../context/AppDataContext'
import {
  getOperations,
  getOrders,
  submitRoutingDecisions,
  updateOrderStatus,
} from '../../services/api'
import {
  MATURITY_LABELS,
  formatHours,
  formatRupiah,
  formatTemp,
  formatWeight,
} from '../../utils/formatters'
import AiBadge from '../../components/ui/AiBadge'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import DecisionCard from '../../components/ui/DecisionCard'
import StatCard from '../../components/ui/StatCard'
import CapacityWarningBanner from '../../components/hub/CapacityWarningBanner'

const ROUTE_LABELS = {
  COLD_STORAGE: 'Cold Storage',
  LANGSUNG_JUAL: 'Jual Langsung',
  EKSPOR: 'Ekspor',
}

const RISK_LABELS = {
  RENDAH: 'rendah',
  SEDANG: 'sedang',
  TINGGI: 'tinggi',
}

const TRIGGER_LABELS = {
  ALOKASI_BATCH: 'alokasi batch',
  PESANAN: 'pesanan',
  WAKTU: 'waktu',
  MANUAL: 'manual',
}

function formatTempWithSpace(celsius) {
  const formatted = formatTemp(celsius)
  if (formatted === '-') {
    return '-'
  }
  return formatted.replace('°C', ' °C')
}

function formatShortWitaDate(dateOrIso) {
  if (!dateOrIso) {
    return '-'
  }
  const raw = String(dateOrIso).trim()
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00+08:00`)
    : new Date(raw)
  if (Number.isNaN(parsed.getTime())) {
    return '-'
  }
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Makassar',
  }).format(parsed)
}

function formatWitaClockDot(isoString) {
  if (!isoString) {
    return ''
  }
  const parsed = new Date(isoString)
  if (Number.isNaN(parsed.getTime())) {
    return ''
  }
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Makassar',
  })
    .format(parsed)
    .replace(':', '.')
}

function getColdStorageTempSubtext(csSim) {
  if (!csSim) {
    return 'Aman 0–4 °C'
  }
  const temp = Number(csSim.current_temp_c)
  const minSafe = csSim.safe_min_temp_c ?? 0
  const maxSafe = csSim.safe_max_temp_c ?? 4
  if (temp > 10) {
    return `Kritis · di atas ${maxSafe} °C`
  }
  if (temp > maxSafe || temp < minSafe) {
    return `Waspada · aman ${minSafe}–${maxSafe} °C`
  }
  return `Aman ${minSafe}–${maxSafe} °C`
}

function HubDecisionItem({
  variant = 'task',
  title,
  badge,
  description,
  primaryButtonProps,
  secondaryButtonProps,
}) {
  const isAi = variant === 'ai'
  const { label: primaryLabel, ...primaryRest } = primaryButtonProps
  const { label: secondaryLabel, ...secondaryRest } = secondaryButtonProps

  return (
    <>
      {/* Kartu Keputusan Tablet (md sampai < lg): tombol bertumpuk lebar penuh */}
      <article
        className={[
          'lg:hidden rounded-2xl p-5 space-y-3.5',
          isAi
            ? 'border border-dashed border-[var(--border-dashed)] bg-[var(--bg-subtle)]/35'
            : 'border border-[var(--border-default)] bg-[var(--bg-surface)]',
        ].join(' ')}
      >
        {isAi ? <AiBadge /> : null}
        <div className="space-y-2">
          <h3 className="text-[15px] font-bold text-[var(--text-primary)] leading-snug">
            {title}
          </h3>
          {badge ? (
            <div>
              <Badge uppercase>{badge}</Badge>
            </div>
          ) : null}
        </div>
        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          {description}
        </p>
        <div className="pt-1 flex flex-col gap-2">
          <Button
            variant="primary"
            size="sm"
            fullWidth
            className="rounded-xl py-2.5 text-xs font-semibold"
            {...primaryRest}
          >
            {primaryLabel}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            fullWidth
            className="rounded-xl py-2.5 text-xs font-semibold"
            {...secondaryRest}
          >
            {secondaryLabel}
          </Button>
        </div>
      </article>

      {/* Kartu Keputusan Desktop (>= lg) — identik tanpa perubahan */}
      <DecisionCard
        className="hidden lg:flex"
        variant={variant}
        title={title}
        badge={badge}
        description={description}
        actions={
          <>
            <Button variant="primary" size="sm" {...primaryRest}>
              {primaryLabel}
            </Button>
            <Button variant="secondary" size="sm" {...secondaryRest}>
              {secondaryLabel}
            </Button>
          </>
        }
      />
    </>
  )
}

/**
 * Halaman Pengelola Hub – Beranda (`/hub`).
 * Merangkai 4 KPI stok/lingkungan dan 5 kartu keputusan + legenda sesuai wireframe.
 */
export default function HubDashboardPage() {
  const {
    environment,
    batches,
    recommendations,
    loading,
    refreshTrigger,
    triggerRefresh,
    showToast,
    handleApiError,
  } = useAppData()

  const [pendingPreOrders, setPendingPreOrders] = useState([])
  const [preparingOperations, setPreparingOperations] = useState([])
  const [busyCardId, setBusyCardId] = useState(null)

  useEffect(() => {
    let cancelled = false

    async function loadFilteredQueues() {
      try {
        const [negotiationOrders, preparingOps] = await Promise.all([
          getOrders({ delivery_status: 'MENUNGGU_NEGOSIASI' }),
          getOperations({ delivery_status: 'SEDANG_DISIAPKAN' }),
        ])
        if (cancelled) {
          return
        }
        setPendingPreOrders(
          Array.isArray(negotiationOrders)
            ? negotiationOrders.filter(
                (order) => order?.delivery_status === 'MENUNGGU_NEGOSIASI'
              )
            : []
        )
        setPreparingOperations(
          Array.isArray(preparingOps)
            ? preparingOps.filter(
                (op) => op?.delivery_status === 'SEDANG_DISIAPKAN'
              )
            : []
        )
      } catch (error) {
        if (!cancelled) {
          handleApiError(error, 'Gagal memuat antrean keputusan Beranda.')
        }
      }
    }

    loadFilteredQueues()
    return () => {
      cancelled = true
    }
  }, [handleApiError, refreshTrigger])

  // KPI 1 & 2 dihitung dari daftar batch aktif
  const stockMetrics = useMemo(() => {
    let totalKg = 0
    let hubCount = 0
    let coldStorageCount = 0
    let exportCount = 0
    let criticalCount = 0

    batches.forEach((batch) => {
      const isInactive =
        batch.status === 'HABIS_TERJUAL' ||
        batch.status === 'DISERAHKAN_KE_ARMADA_EKSPOR'
      if (isInactive) {
        return
      }

      if (batch.storage_route === 'EKSPOR') {
        const remainingExport = Math.max(
          0,
          Number(batch.weight_kg || 0) -
            Number(batch.total_shrinkage_kg || 0) -
            Number(batch.total_offline_sold_kg || 0)
        )
        totalKg += remainingExport
        exportCount += 1
        return
      }

      const availableKg = Number(batch.available_kg || 0)
      totalKg += availableKg

      if (batch.current_location === 'COLD_STORAGE') {
        coldStorageCount += 1
      } else if (batch.current_location === 'HUB') {
        hubCount += 1
      }

      if (
        batch.remaining_shelf_life_hours !== null &&
        batch.remaining_shelf_life_hours !== undefined &&
        Number(batch.remaining_shelf_life_hours) < 48
      ) {
        criticalCount += 1
      }
    })

    return {
      totalKg,
      hubCount,
      coldStorageCount,
      exportCount,
      criticalCount,
    }
  }, [batches])

  const weather = environment?.weather_bmkg
  const csSim = environment?.cold_storage_simulator

  const weatherDisplay = useMemo(() => {
    if (!weather) {
      return {
        windText: null,
        showBmkgAttribution: false,
        subtext: 'Memuat cuaca...',
        mobileMeta: null,
      }
    }
    const windParts = []
    if (
      weather.wind_speed_kmh !== null &&
      weather.wind_speed_kmh !== undefined &&
      Number.isFinite(Number(weather.wind_speed_kmh))
    ) {
      const windSpeed = Number(weather.wind_speed_kmh).toLocaleString('id-ID', {
        maximumFractionDigits: 1,
      })
      windParts.push(`${windSpeed} km/jam`)
    }
    if (weather.wind_direction && String(weather.wind_direction).trim()) {
      windParts.push(String(weather.wind_direction).trim())
    }
    const windText = windParts.length > 0 ? `angin ${windParts.join(' ')}` : null
    const showBmkgAttribution =
      !weather.is_fallback_static &&
      weather.attribution !== null &&
      weather.attribution !== undefined &&
      String(weather.attribution).trim() !== ''

    const subtextParts = [
      weather.condition,
      `lembap ${weather.humidity_percent}%`,
    ]
    if (windText) {
      subtextParts.push(windText)
    }
    if (showBmkgAttribution) {
      subtextParts.push('Sumber: BMKG')
    }

    const mobileMetaParts = []
    if (showBmkgAttribution) {
      mobileMetaParts.push('Sumber: BMKG')
    } else if (weather.is_fallback_static) {
      mobileMetaParts.push('Fallback statis')
    }
    if (windText) {
      mobileMetaParts.push(windText)
    }

    return {
      windText,
      showBmkgAttribution,
      subtext: subtextParts.filter(Boolean).join(' · '),
      mobileMeta:
        mobileMetaParts.length > 0 ? mobileMetaParts.join(' · ') : null,
    }
  }, [weather])

  // Antrean 1: Rencana pengiriman menunggu persetujuan / direvisi AI
  const pendingPlans = useMemo(
    () =>
      recommendations.filter(
        (rec) =>
          rec.status === 'MENUNGGU_PERSETUJUAN' || rec.status === 'DIREVISI_AI'
      ),
    [recommendations]
  )
  const firstPendingPlan = pendingPlans[0] || null

  // Antrean 2: Pre-order menunggu negosiasi
  const firstPreOrder = pendingPreOrders[0] || null

  // Antrean 3: Batch menunggu keputusan alokasi
  const pendingAllocationBatches = useMemo(
    () =>
      batches.filter(
        (batch) => batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI'
      ),
    [batches]
  )
  const firstPendingBatch = pendingAllocationBatches[0] || null

  // Antrean 4: Advisory stok batas simpan di hub
  const advisoryBatches = useMemo(
    () =>
      batches.filter(
        (batch) => batch.hub_advisory === 'SEGERA_PINDAH_COLD_STORAGE'
      ),
    [batches]
  )
  const firstAdvisoryBatch = advisoryBatches[0] || null

  // Cek apakah sudah ada rencana pengiriman yang disetujui atau sedang berjalan
  const hasApprovedOrRunningPlan = useMemo(
    () =>
      recommendations.some((rec) =>
        ['DISETUJUI', 'BERJALAN'].includes(rec.status)
      ),
    [recommendations]
  )

  // Antrean 5: Sinkron dengan halaman Operasional (/api/operations) —
  // hanya hitung dan tampilkan pesanan SEDANG_DISIAPKAN pada rencana yang sudah DISETUJUI/BERJALAN
  const preparingQueue = useMemo(() => {
    const recById = new Map(
      recommendations.map((rec) => [rec.recommendation_id, rec])
    )

    return preparingOperations
      .filter((op) => {
        if (op.delivery_status !== 'SEDANG_DISIAPKAN') {
          return false
        }
        const rec = recById.get(op.trip_recommendation_id)
        const tripStatus = op.trip_status || rec?.status
        return ['DISETUJUI', 'BERJALAN'].includes(tripStatus)
      })
      .map((op) => {
        const rec = recById.get(op.trip_recommendation_id)
        const totalKg = (op.batch_items || []).reduce(
          (sum, item) => sum + Number(item.expected_kg || 0),
          0
        )
        return {
          order_id: op.order_id,
          destination_name: op.destination_name,
          total_kg: totalKg,
          trip_recommendation_id: op.trip_recommendation_id,
          trip_date: op.trip_date,
          departure_time: rec?.departure_time || null,
        }
      })
  }, [preparingOperations, recommendations])

  const firstPreparingOrder = preparingQueue[0] || null

  const totalWaitingCount =
    pendingPlans.length +
    pendingPreOrders.length +
    pendingAllocationBatches.length +
    advisoryBatches.length +
    preparingQueue.length

  // Aksi langsung pada kartu keputusan
  const handleApproveAllocation = useCallback(
    async (batch) => {
      const recommendedRoute = batch?.routing_recommendation?.recommended_route
      if (!recommendedRoute) {
        showToast('Rekomendasi rute belum tersedia untuk batch ini.', 'error')
        return
      }

      setBusyCardId(`alloc-${batch.batch_id}`)
      try {
        await submitRoutingDecisions({
          decisions: [
            {
              batch_id: batch.batch_id,
              route: recommendedRoute,
              reason: null,
            },
          ],
        })
        await triggerRefresh()
        showToast(
          `${batch.batch_id} dialokasikan ke ${ROUTE_LABELS[recommendedRoute] || recommendedRoute}.`,
          'success'
        )
      } catch (error) {
        handleApiError(error)
      } finally {
        setBusyCardId(null)
      }
    },
    [triggerRefresh, showToast, handleApiError]
  )

  const handleMoveToColdStorage = useCallback(
    async (batch) => {
      setBusyCardId(`adv-${batch.batch_id}`)
      try {
        await submitRoutingDecisions({
          decisions: [
            {
              batch_id: batch.batch_id,
              route: 'COLD_STORAGE',
              reason:
                'Dipindahkan ke Cold Storage sesuai advisory batas simpan hub.',
            },
          ],
        })
        await triggerRefresh()
        showToast(
          `${batch.batch_id} dijadwalkan pindah ke Cold Storage.`,
          'success'
        )
      } catch (error) {
        handleApiError(error)
      } finally {
        setBusyCardId(null)
      }
    },
    [triggerRefresh, showToast, handleApiError]
  )

  const handleMarkReadyToShip = useCallback(
    async (orderId) => {
      setBusyCardId(`ready-${orderId}`)
      try {
        await updateOrderStatus(orderId, 'SIAP_DIKIRIM')
        await triggerRefresh()
        showToast(
          `Pesanan ${orderId} ditandai Siap Dikirim.`,
          'success'
        )
      } catch (error) {
        handleApiError(error)
      } finally {
        setBusyCardId(null)
      }
    },
    [triggerRefresh, showToast, handleApiError]
  )

  // Deskripsi Kartu 1
  const card1Description = useMemo(() => {
    if (!firstPendingPlan) {
      return 'Semua rencana pengiriman sudah diproses. Anda dapat meninjau riwayat atau menyusun ulang rencana di menu Rencana.'
    }
    const createdByText =
      firstPendingPlan.created_by === 'SISTEM'
        ? 'Dibuat otomatis oleh sistem'
        : 'Disusun ulang oleh pengelola'
    const triggerText =
      TRIGGER_LABELS[firstPendingPlan.trigger] ||
      firstPendingPlan.trigger ||
      '-'
    const stopsCount = Array.isArray(firstPendingPlan.stops)
      ? firstPendingPlan.stops.length
      : 0
    return `${firstPendingPlan.recommendation_id} · ${formatShortWitaDate(firstPendingPlan.trip_date)} · Truk ${firstPendingPlan.vehicle?.vehicle_id || '-'} · ${stopsCount} pemberhentian · ${formatRupiah(firstPendingPlan.metrics?.total_cost)} (${formatRupiah(firstPendingPlan.metrics?.cost_per_kg)}/kg). ${createdByText} (pemicu: ${triggerText}).`
  }, [firstPendingPlan])

  // Deskripsi Kartu 2
  const card2Description = useMemo(() => {
    if (!firstPreOrder) {
      return 'Belum ada pengajuan pre-order yang menunggu negosiasi saat ini.'
    }
    const itemsText = (firstPreOrder.items || [])
      .map((item) => `${formatWeight(item.qty_kg)} ${item.title}`)
      .join(', ')
    return `${firstPreOrder.order_id} · ${firstPreOrder.buyer_name} · ${itemsText || '-'} · diminta kirim ${formatShortWitaDate(firstPreOrder.requested_delivery_date)}. Hubungi pembeli via WhatsApp, lalu catat kesepakatan.`
  }, [firstPreOrder])

  // Deskripsi Kartu 3
  const card3Description = useMemo(() => {
    if (!firstPendingBatch) {
      return 'Semua setoran panen sudah memiliki keputusan alokasi.'
    }
    const rec = firstPendingBatch.routing_recommendation
    const recRoute = rec?.recommended_route
    const recOption = (rec?.options || []).find((opt) => opt.route === recRoute)
    const maturityLabel =
      MATURITY_LABELS[firstPendingBatch.maturity_level] ||
      firstPendingBatch.maturity_level
    const routeLabel = ROUTE_LABELS[recRoute] || recRoute || '-'
    const riskLabel = RISK_LABELS[recOption?.risk] || recOption?.risk || '-'

    const summaryParts = []
    if (
      recOption?.projected_remaining_hours_at_sale !== undefined &&
      recOption?.projected_remaining_hours_at_sale !== null
    ) {
      summaryParts.push(
        `sisa umur ${formatHours(recOption.projected_remaining_hours_at_sale)}`
      )
    }
    if (
      recOption?.estimated_net_margin_per_kg !== undefined &&
      recOption?.estimated_net_margin_per_kg !== null
    ) {
      summaryParts.push(
        `margin ${formatRupiah(recOption.estimated_net_margin_per_kg)}/kg`
      )
    }
    if (recOption?.risk) {
      summaryParts.push(`risiko ${riskLabel}`)
    }

    const aiDetailText =
      rec?.analysis_status === 'MENUNGGU'
        ? 'AI sedang menganalisis pilihan alokasi...'
        : `AI menyarankan ${routeLabel}${summaryParts.length > 0 ? `: ${summaryParts.join(', ')}` : ''}.`

    const extraText =
      pendingAllocationBatches.length > 1
        ? ` (+${pendingAllocationBatches.length - 1} batch lainnya menunggu)`
        : ''

    return `${firstPendingBatch.batch_id} · ${formatWeight(firstPendingBatch.weight_kg)} Grade ${firstPendingBatch.grade} · ${maturityLabel}. ${aiDetailText}${extraText}`
  }, [firstPendingBatch, pendingAllocationBatches.length])

  // Deskripsi Kartu 4
  const card4Description = useMemo(() => {
    if (!firstAdvisoryBatch) {
      return 'Belum ada stok hub yang melewati batas simpan 4 jam.'
    }
    const maturityLabel =
      MATURITY_LABELS[firstAdvisoryBatch.maturity_level] ||
      firstAdvisoryBatch.maturity_level
    return `${firstAdvisoryBatch.batch_id} · ${maturityLabel} · ${formatWeight(firstAdvisoryBatch.available_kg)} di hub sudah mencapai batas simpan 4 jam. AI menyarankan pindah ke Cold Storage.`
  }, [firstAdvisoryBatch])

  // Deskripsi Kartu 5
  const card5Description = useMemo(() => {
    if (!firstPreparingOrder) {
      if (!hasApprovedOrRunningPlan) {
        return 'Belum ada pesanan yang siap dikemas. Setujui rencana pengiriman terlebih dahulu.'
      }
      return 'Semua pesanan pada rencana yang disetujui sudah ditandai Siap Dikirim.'
    }
    const departureClock = firstPreparingOrder.departure_time
      ? ` ${formatWitaClockDot(firstPreparingOrder.departure_time)}`
      : ''
    return `${firstPreparingOrder.order_id} · ${firstPreparingOrder.destination_name} · ${formatWeight(firstPreparingOrder.total_kg)}. Rencana ${firstPreparingOrder.trip_recommendation_id} berangkat ${formatShortWitaDate(firstPreparingOrder.departure_time || firstPreparingOrder.trip_date)}${departureClock}; tandai siap sebelum berangkat.`
  }, [firstPreparingOrder, hasApprovedOrRunningPlan])

  const stockSubtext = `${stockMetrics.hubCount} di hub · ${stockMetrics.coldStorageCount} di cold storage · ${stockMetrics.exportCount} ekspor`

  const firstPendingRecRoute =
    firstPendingBatch?.routing_recommendation?.recommended_route || null
  const isFirstBatchAnalyzing =
    firstPendingBatch?.routing_recommendation?.analysis_status === 'MENUNGGU'

  const shortBatchId = (batchId) => String(batchId || '').replace(/^BATCH-/, '')

  const mobileDecisionCards = useMemo(() => {
    const planSubtitle = loading
      ? 'Memuat rencana...'
      : firstPendingPlan
        ? `${firstPendingPlan.recommendation_id} · ${formatShortWitaDate(firstPendingPlan.trip_date)} · ${formatRupiah(firstPendingPlan.metrics?.total_cost)}`
        : 'Semua rencana sudah diproses'

    const preOrderTotalKg = (firstPreOrder?.items || []).reduce(
      (sum, item) => sum + Number(item.qty_kg || 0),
      0
    )
    const preOrderSubtitle = loading
      ? 'Memuat pre-order...'
      : firstPreOrder
        ? `${firstPreOrder.buyer_name} · ${formatWeight(preOrderTotalKg)}`
        : 'Belum ada pre-order menunggu'

    const allocSubtitle = loading
      ? 'Memuat alokasi...'
      : firstPendingBatch
        ? `${shortBatchId(firstPendingBatch.batch_id)} · saran: ${
            isFirstBatchAnalyzing
              ? 'Menganalisis...'
              : ROUTE_LABELS[firstPendingRecRoute] || firstPendingRecRoute || '-'
          }`
        : 'Semua batch sudah dialokasikan'

    let advisoryHoursAtHub = 4
    if (
      firstAdvisoryBatch?.intake_time &&
      environment?.simulated_now
    ) {
      const diffMs =
        new Date(environment.simulated_now).getTime() -
        new Date(firstAdvisoryBatch.intake_time).getTime()
      const computedHours = Math.round(diffMs / (60 * 60 * 1000))
      if (Number.isFinite(computedHours) && computedHours > 0) {
        advisoryHoursAtHub = computedHours
      }
    }
    const advisorySubtitle = loading
      ? 'Memeriksa batas simpan...'
      : firstAdvisoryBatch
        ? `${shortBatchId(firstAdvisoryBatch.batch_id)} · ${formatWeight(firstAdvisoryBatch.available_kg)} · ${advisoryHoursAtHub} jam di hub`
        : 'Belum ada stok melewati batas simpan'

    const preparingClock = firstPreparingOrder?.departure_time
      ? ` ${formatWitaClockDot(firstPreparingOrder.departure_time)}`
      : ''
    const preparingSubtitle = loading
      ? 'Memuat pesanan...'
      : firstPreparingOrder
        ? `${preparingQueue.length} pesanan · berangkat ${formatShortWitaDate(firstPreparingOrder.departure_time || firstPreparingOrder.trip_date)}${preparingClock}`
        : !hasApprovedOrRunningPlan
          ? 'Belum ada pesanan · setujui rencana terlebih dahulu'
          : 'Semua pesanan sudah siap dikirim'

    return [
      {
        num: 1,
        isAi: true,
        title: 'Rencana pengiriman menunggu persetujuan',
        subtitle: planSubtitle,
        to: '/hub/rencana',
      },
      {
        num: 2,
        isAi: false,
        title: 'Pre-order menunggu negosiasi',
        subtitle: preOrderSubtitle,
        to: '/hub/negosiasi',
      },
      {
        num: 3,
        isAi: true,
        title: 'Batch menunggu keputusan alokasi',
        subtitle: allocSubtitle,
        to: '/hub/input-setoran?step=3',
      },
      {
        num: 4,
        isAi: true,
        title: 'Advisory stok: batas simpan',
        subtitle: advisorySubtitle,
        to: '/hub/stok',
      },
      {
        num: 5,
        isAi: false,
        title: 'Pesanan menunggu "Siap Dikirim"',
        subtitle: preparingSubtitle,
        to: '/hub/operasional',
      },
    ]
  }, [
    loading,
    firstPendingPlan,
    firstPreOrder,
    firstPendingBatch,
    isFirstBatchAnalyzing,
    firstPendingRecRoute,
    firstAdvisoryBatch,
    environment?.simulated_now,
    firstPreparingOrder,
    preparingQueue.length,
    hasApprovedOrRunningPlan,
  ])

  return (
    <>
      {/* Tampilan Mobile (< md) persis wireframe Beranda */}
      <div className="md:hidden space-y-4">
        {/* Banner Peringatan Kapasitas Cold Storage (§5.8) */}
        <CapacityWarningBanner message={environment?.capacity_warning} />

        {/* Grid 2x2 KPI Ringkas */}
        <section
          aria-label="Ringkasan Stok dan Lingkungan Mobile"
          className="grid grid-cols-2 gap-3"
        >
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-3">
            <p className="text-[11px] text-[var(--text-secondary)]">
              Total stok
            </p>
            <p className="mt-1 text-xl font-bold tracking-tight text-[var(--text-primary)] leading-tight">
              {loading ? '...' : formatWeight(stockMetrics.totalKg)}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-3">
            <p className="text-[11px] text-[var(--text-secondary)]">
              Batch kritis
            </p>
            <p className="mt-1 text-xl font-bold tracking-tight text-[var(--text-primary)] leading-tight">
              {loading ? '...' : stockMetrics.criticalCount}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-3">
            <p className="text-[11px] text-[var(--text-secondary)]">
              Cuaca BMKG
            </p>
            <p className="mt-1 text-xl font-bold tracking-tight text-[var(--text-primary)] leading-tight">
              {loading || !weather
                ? '...'
                : formatTempWithSpace(weather.temperature_c)}
            </p>
            {!loading && weatherDisplay.mobileMeta ? (
              <p className="mt-0.5 text-[10px] text-[var(--text-secondary)] truncate">
                {weatherDisplay.mobileMeta}
              </p>
            ) : null}
          </div>
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-3">
            <p className="text-[11px] text-[var(--text-secondary)]">Suhu CS</p>
            <p className="mt-1 text-xl font-bold tracking-tight text-[var(--text-primary)] leading-tight">
              {loading || !csSim
                ? '...'
                : formatTempWithSpace(csSim.current_temp_c)}
            </p>
          </div>
        </section>

        {/* Tombol Primer + Input Setoran */}
        <Button
          variant="primary"
          fullWidth
          to="/hub/input-setoran"
          className="rounded-xl py-3 text-sm font-semibold"
        >
          + Input Setoran
        </Button>

        {/* Seksi Keputusan Menunggu */}
        <section aria-label="Keputusan menunggu Anda" className="space-y-2.5">
          <div className="flex items-center justify-between gap-3 pt-1">
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Keputusan menunggu Anda
            </h2>
            <span className="inline-flex items-center justify-center min-w-[28px] h-6 px-2 rounded-[var(--radius-pill)] border border-[var(--border-default)] bg-[var(--badge-bg)] text-xs font-bold text-[var(--text-primary)]">
              {totalWaitingCount}
            </span>
          </div>

          <div className="space-y-2.5">
            {mobileDecisionCards.map((card) => (
              <Link
                key={card.num}
                to={card.to}
                className={[
                  'flex items-center gap-3 rounded-2xl bg-[var(--bg-surface)] p-3.5 transition-colors active:bg-[var(--bg-subtle)]',
                  card.isAi
                    ? 'border border-dashed border-[var(--border-dashed)]'
                    : 'border border-[var(--border-default)]',
                ].join(' ')}
              >
                <span className="w-8 h-8 rounded-full bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] text-xs font-bold flex items-center justify-center shrink-0">
                  {card.num}
                </span>

                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-[13px] font-bold text-[var(--text-primary)] leading-snug">
                    {card.title}
                  </p>
                  <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] min-w-0">
                    {card.isAi ? (
                      <span className="inline-flex items-center justify-center rounded-[var(--radius-sm)] bg-[var(--btn-primary-bg)] px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-[var(--btn-primary-text)] leading-none shrink-0">
                        AI
                      </span>
                    ) : null}
                    <span className="truncate">{card.subtitle}</span>
                  </div>
                </div>

                <ChevronRight
                  aria-hidden="true"
                  className="w-4 h-4 text-[var(--text-secondary)] shrink-0"
                />
              </Link>
            ))}
          </div>

          <p className="pt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            Garis putus-putus + AI = rekomendasi AI. Keputusan akhir ada di
            Anda.
          </p>
        </section>
      </div>

      {/* Tampilan Tablet (md..<lg) & Desktop (>=lg) */}
      <div className="hidden md:block space-y-5 lg:space-y-7">
        {/* Header Halaman */}
        <header>
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            Pengelola Hub
          </p>
          <h1 className="mt-0.5 text-2xl lg:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Beranda
          </h1>
        </header>

        {/* Banner Peringatan Kapasitas Cold Storage (§5.8) */}
        <CapacityWarningBanner message={environment?.capacity_warning} />

        {/* 4 KPI StatCard Sejajar */}
        <section
          aria-label="Ringkasan Stok dan Lingkungan"
          className="grid grid-cols-4 gap-3 lg:gap-4"
        >
          <StatCard
            label="Total Stok"
            value={loading ? '...' : formatWeight(stockMetrics.totalKg)}
            subtext={loading ? 'Memuat data stok...' : stockSubtext}
            className="px-4 py-3.5 lg:px-5 lg:py-4"
          />
          <StatCard
            label="Batch Kritis"
            value={loading ? '...' : `${stockMetrics.criticalCount} batch`}
            subtext="Sisa umur < 48 jam"
            className="px-4 py-3.5 lg:px-5 lg:py-4"
          />
          <StatCard
            label="Cuaca BMKG"
            value={
              loading || !weather
                ? '...'
                : formatTempWithSpace(weather.temperature_c)
            }
            subtext={
              loading || !weather ? 'Memuat cuaca...' : weatherDisplay.subtext
            }
            alertText={weather?.is_fallback_static ? 'Fallback statis' : null}
            className="px-4 py-3.5 lg:px-5 lg:py-4"
          />
          <StatCard
            label="Suhu Cold Storage"
            value={
              loading || !csSim
                ? '...'
                : formatTempWithSpace(csSim.current_temp_c)
            }
            subtext={getColdStorageTempSubtext(csSim)}
            className="px-4 py-3.5 lg:px-5 lg:py-4"
          />
        </section>

        {/* Tombol Primer + Input Setoran khusus Tablet (md..<lg) */}
        <div className="lg:hidden">
          <Button
            variant="primary"
            fullWidth
            to="/hub/input-setoran"
            className="rounded-xl py-3 text-sm font-semibold"
          >
            + Input Setoran
          </Button>
        </div>

        {/* Bagian Keputusan yang Menunggu */}
        <section aria-label="Keputusan yang menunggu Anda" className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              Keputusan yang menunggu Anda
            </h2>
            <Badge uppercase>{`${totalWaitingCount} MENUNGGU`}</Badge>
          </div>

          {/* Grid 2 Kolom: Kiri (1, 3, 5) | Kanan (2, 4, Legenda) */}
          <div className="grid grid-cols-2 gap-4 items-start">
            {/* Kolom Kiri */}
            <div className="space-y-4">
              {/* Kartu 1 (AI / dashed) */}
              <HubDecisionItem
                variant="ai"
                title="1. Rencana pengiriman menunggu persetujuan"
                badge={
                  firstPendingPlan
                    ? firstPendingPlan.status === 'DIREVISI_AI'
                      ? 'DIREVISI AI'
                      : 'MENUNGGU PERSETUJUAN'
                    : 'SEMUA DIPROSES'
                }
                description={
                  loading ? 'Memuat rencana pengiriman...' : card1Description
                }
                primaryButtonProps={{
                  label: 'Tinjau Rencana',
                  to: '/hub/rencana',
                }}
                secondaryButtonProps={{
                  label: 'Susun Ulang',
                  to: firstPendingPlan
                    ? `/hub/rencana?replan=${encodeURIComponent(firstPendingPlan.recommendation_id)}`
                    : '/hub/rencana',
                }}
              />

              {/* Kartu 3 (AI / dashed) */}
              <HubDecisionItem
                variant="ai"
                title="3. Batch menunggu keputusan alokasi"
                badge="SETORAN BARU"
                description={
                  loading ? 'Memuat antrean setoran...' : card3Description
                }
                primaryButtonProps={{
                  label: 'Tinjau Alokasi',
                  to: '/hub/input-setoran?step=3',
                }}
                secondaryButtonProps={{
                  label: 'Setujui Rekomendasi',
                  loading:
                    Boolean(firstPendingBatch) &&
                    busyCardId === `alloc-${firstPendingBatch.batch_id}`,
                  disabled:
                    Boolean(busyCardId) ||
                    !firstPendingBatch ||
                    !firstPendingRecRoute ||
                    isFirstBatchAnalyzing,
                  onClick: () => {
                    if (firstPendingBatch) {
                      handleApproveAllocation(firstPendingBatch)
                    }
                  },
                }}
              />

              {/* Kartu 5 (Manual / solid) */}
              <HubDecisionItem
                variant="task"
                title='5. Pesanan menunggu "Siap Dikirim"'
                badge={`${preparingQueue.length} PESANAN`}
                description={
                  loading ? 'Memuat daftar pesanan...' : card5Description
                }
                primaryButtonProps={{
                  label: 'Pesanan Sudah Disiapkan',
                  loading:
                    Boolean(firstPreparingOrder) &&
                    busyCardId === `ready-${firstPreparingOrder.order_id}`,
                  disabled: Boolean(busyCardId) || !firstPreparingOrder,
                  onClick: () => {
                    if (firstPreparingOrder) {
                      handleMarkReadyToShip(firstPreparingOrder.order_id)
                    }
                  },
                }}
                secondaryButtonProps={{
                  label: 'Lihat Operasional',
                  to: '/hub/operasional',
                }}
              />
            </div>

            {/* Kolom Kanan */}
            <div className="space-y-4">
              {/* Kartu 2 (Manual / solid) */}
              <HubDecisionItem
                variant="task"
                title="2. Pre-order menunggu negosiasi"
                badge="PRE-ORDER"
                description={
                  loading ? 'Memuat antrean pre-order...' : card2Description
                }
                primaryButtonProps={{
                  label: 'Catat Kesepakatan',
                  to: '/hub/negosiasi',
                }}
                secondaryButtonProps={{
                  label: 'Buka WhatsApp',
                  href: firstPreOrder?.whatsapp_url || undefined,
                  target: '_blank',
                  disabled: !firstPreOrder?.whatsapp_url,
                }}
              />

              {/* Kartu 4 (AI / dashed) */}
              <HubDecisionItem
                variant="ai"
                title="4. Advisory stok: batas simpan di hub"
                badge="BATAS SIMPAN"
                description={
                  loading ? 'Memeriksa batas simpan hub...' : card4Description
                }
                primaryButtonProps={{
                  label: 'Pindahkan ke Cold Storage',
                  loading:
                    Boolean(firstAdvisoryBatch) &&
                    busyCardId === `adv-${firstAdvisoryBatch.batch_id}`,
                  disabled: Boolean(busyCardId) || !firstAdvisoryBatch,
                  onClick: () => {
                    if (firstAdvisoryBatch) {
                      handleMoveToColdStorage(firstAdvisoryBatch)
                    }
                  },
                }}
                secondaryButtonProps={{
                  label: 'Lihat Pilihan',
                  to: '/hub/stok',
                }}
              />

              {/* Kartu Legenda (solid) */}
              <aside className="rounded-2xl lg:rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-2">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Cara membaca kartu
                </h3>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Garis putus-putus + penanda AI = rekomendasi AI yang menunggu
                  keputusan Anda.
                </p>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Garis solid = tugas yang Anda kerjakan sendiri. Semua
                  keputusan akhir ada di Anda.
                </p>
              </aside>
            </div>
          </div>
        </section>

        {/* Catatan Kaki */}
        <footer className="pt-1 lg:pt-2">
          <p className="text-xs text-[var(--text-secondary)]">
            Keterangan: AI memberikan rekomendasi beserta alasan; pengelola hub
            memutuskan. Semua angka adalah data simulasi.
          </p>
        </footer>
      </div>
    </>
  )
}
