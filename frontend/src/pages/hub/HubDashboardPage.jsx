import { useCallback, useEffect, useMemo, useState } from 'react'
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
  formatWitaDate,
} from '../../utils/formatters'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import DecisionCard from '../../components/ui/DecisionCard'
import StatCard from '../../components/ui/StatCard'

const ROUTE_LABELS = {
  COLD_STORAGE: 'Cold Storage',
  LANGSUNG_JUAL: 'Langsung Jual',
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

/**
 * Halaman Pengelola Hub – Beranda (`/hub`).
 * Merangkai KPI stok/lingkungan dan kartu keputusan dari endpoint v5.0.
 */
export default function HubDashboardPage() {
  const {
    environment,
    batches,
    recommendations,
    loading,
    refreshTrigger,
    refreshAllData,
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
          Array.isArray(negotiationOrders) ? negotiationOrders : []
        )
        setPreparingOperations(Array.isArray(preparingOps) ? preparingOps : [])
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
    let hubKg = 0
    let coldStorageKg = 0
    let exportKg = 0
    let inTransitKg = 0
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
        exportKg += remainingExport
        return
      }

      const availableKg = Number(batch.available_kg || 0)
      if (batch.current_location === 'COLD_STORAGE') {
        coldStorageKg += availableKg
      } else if (batch.current_location === 'HUB') {
        hubKg += availableKg
      } else if (batch.current_location === 'DALAM_PERJALANAN') {
        inTransitKg += availableKg
      }

      if (
        batch.remaining_shelf_life_hours !== null &&
        batch.remaining_shelf_life_hours !== undefined &&
        Number(batch.remaining_shelf_life_hours) < 48
      ) {
        criticalCount += 1
      }
    })

    const totalKg = hubKg + coldStorageKg + exportKg + inTransitKg

    return {
      totalKg,
      hubKg,
      coldStorageKg,
      exportKg,
      inTransitKg,
      criticalCount,
    }
  }, [batches])

  const weather = environment?.weather_bmkg
  const csSim = environment?.cold_storage_simulator
  const isCsTempOutOfRange =
    csSim &&
    (csSim.current_temp_c < csSim.safe_min_temp_c ||
      csSim.current_temp_c > csSim.safe_max_temp_c)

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
        await refreshAllData()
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
    [refreshAllData, showToast, handleApiError]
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
              reason: 'Dipindahkan ke Cold Storage sesuai advisory batas simpan hub.',
            },
          ],
        })
        await refreshAllData()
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
    [refreshAllData, showToast, handleApiError]
  )

  const handleMarkReadyToShip = useCallback(
    async (orderId) => {
      setBusyCardId(`ready-${orderId}`)
      try {
        await updateOrderStatus(orderId, 'SIAP_DIKIRIM')
        await refreshAllData()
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
    [refreshAllData, showToast, handleApiError]
  )

  // Susun kartu keputusan aktif dari 5 kategori secara akurat
  const decisionCards = useMemo(() => {
    const cards = []

    // 1) Rencana pengiriman menunggu persetujuan
    const pendingPlans = recommendations.filter(
      (rec) =>
        rec.status === 'MENUNGGU_PERSETUJUAN' || rec.status === 'DIREVISI_AI'
    )
    pendingPlans.forEach((rec) => {
      const createdByText =
        rec.created_by === 'SISTEM'
          ? 'Dibuat otomatis oleh sistem'
          : 'Disusun ulang oleh pengelola'
      const triggerText = TRIGGER_LABELS[rec.trigger] || rec.trigger || '-'
      const stopsCount = Array.isArray(rec.stops) ? rec.stops.length : 0

      cards.push({
        key: `plan-${rec.recommendation_id}`,
        variant: 'ai',
        title: 'Rencana pengiriman menunggu persetujuan',
        badge:
          rec.status === 'DIREVISI_AI'
            ? 'DIREVISI AI'
            : 'MENUNGGU PERSETUJUAN',
        description: `${rec.recommendation_id} · ${formatWitaDate(rec.trip_date)} · Truk ${rec.vehicle?.vehicle_id || '-'} · ${stopsCount} pemberhentian · ${formatRupiah(rec.metrics?.total_cost)} (${formatRupiah(rec.metrics?.cost_per_kg)}/kg). ${createdByText} (pemicu: ${triggerText}).`,
        actions: (
          <>
            <Button variant="primary" size="sm" to="/hub/rencana">
              Tinjau Rencana
            </Button>
            <Button
              variant="secondary"
              size="sm"
              to={`/hub/rencana?replan=${encodeURIComponent(rec.recommendation_id)}`}
            >
              Susun Ulang
            </Button>
          </>
        ),
      })
    })

    // 2) Pre-order menunggu negosiasi
    pendingPreOrders.forEach((order) => {
      const itemsText = (order.items || [])
        .map((item) => `${formatWeight(item.qty_kg)} ${item.title}`)
        .join(', ')

      cards.push({
        key: `preorder-${order.order_id}`,
        variant: 'task',
        title: 'Pre-order menunggu negosiasi',
        badge: 'PRE-ORDER',
        description: `${order.order_id} · ${order.buyer_name} · ${itemsText || '-'} · diminta kirim ${formatWitaDate(order.requested_delivery_date)}. Hubungi pembeli via WhatsApp, lalu catat kesepakatan.`,
        actions: (
          <>
            <Button variant="primary" size="sm" to="/hub/negosiasi">
              Catat Kesepakatan
            </Button>
            <Button
              variant="secondary"
              size="sm"
              href={order.whatsapp_url || undefined}
              target="_blank"
              disabled={!order.whatsapp_url}
            >
              Buka WhatsApp
            </Button>
          </>
        ),
      })
    })

    // 3) Batch menunggu keputusan alokasi
    const pendingAllocationBatches = batches.filter(
      (batch) => batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI'
    )
    pendingAllocationBatches.forEach((batch) => {
      const rec = batch.routing_recommendation
      const recRoute = rec?.recommended_route
      const recOption = (rec?.options || []).find(
        (opt) => opt.route === recRoute
      )
      const maturityLabel =
        MATURITY_LABELS[batch.maturity_level] || batch.maturity_level
      const routeLabel = ROUTE_LABELS[recRoute] || recRoute || '-'
      const riskLabel = RISK_LABELS[recOption?.risk] || recOption?.risk || '-'

      const summaryParts = []
      if (recOption?.projected_remaining_hours_at_sale !== undefined && recOption?.projected_remaining_hours_at_sale !== null) {
        summaryParts.push(
          `sisa umur ${formatHours(recOption.projected_remaining_hours_at_sale)}`
        )
      }
      if (recOption?.estimated_net_margin_per_kg !== undefined && recOption?.estimated_net_margin_per_kg !== null) {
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

      cards.push({
        key: `alloc-${batch.batch_id}`,
        variant: 'ai',
        title: 'Batch menunggu keputusan alokasi',
        badge: 'SETORAN BARU',
        description: `${batch.batch_id} · ${formatWeight(batch.weight_kg)} Grade ${batch.grade} · ${maturityLabel}. ${aiDetailText}`,
        actions: (
          <>
            <Button variant="primary" size="sm" to="/hub/setoran?step=3">
              Tinjau Alokasi
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={busyCardId === `alloc-${batch.batch_id}`}
              disabled={Boolean(busyCardId) || !recRoute}
              onClick={() => handleApproveAllocation(batch)}
            >
              Setujui Rekomendasi
            </Button>
          </>
        ),
      })
    })

    // 4) Advisory stok: batas simpan di hub
    const advisoryBatches = batches.filter(
      (batch) => batch.hub_advisory === 'SEGERA_PINDAH_COLD_STORAGE'
    )
    advisoryBatches.forEach((batch) => {
      const maturityLabel =
        MATURITY_LABELS[batch.maturity_level] || batch.maturity_level
      cards.push({
        key: `adv-${batch.batch_id}`,
        variant: 'ai',
        title: 'Advisory stok: batas simpan di hub',
        badge: 'BATAS SIMPAN',
        description: `${batch.batch_id} · ${maturityLabel} · ${formatWeight(batch.available_kg)} di hub. ${batch.hub_advisory_message || 'Sudah mencapai batas simpan di hub. AI menyarankan pindah ke Cold Storage.'}`,
        actions: (
          <>
            <Button
              variant="primary"
              size="sm"
              loading={busyCardId === `adv-${batch.batch_id}`}
              disabled={Boolean(busyCardId)}
              onClick={() => handleMoveToColdStorage(batch)}
            >
              Pindahkan ke Cold Storage
            </Button>
            <Button variant="secondary" size="sm" to="/hub/stok">
              Lihat Pilihan
            </Button>
          </>
        ),
      })
    })

    // 5) Pesanan menunggu "Siap Dikirim"
    preparingOperations.forEach((op) => {
      const totalExpectedKg = (op.batch_items || []).reduce(
        (sum, item) => sum + Number(item.expected_kg || 0),
        0
      )

      cards.push({
        key: `ops-${op.order_id}`,
        variant: 'task',
        title: 'Pesanan menunggu "Siap Dikirim"',
        badge: `${preparingOperations.length} PESANAN`,
        description: `${op.order_id} · ${op.destination_name} · ${formatWeight(totalExpectedKg)}. Rencana ${op.trip_recommendation_id} (${formatWitaDate(op.trip_date)}); tandai siap sebelum berangkat.`,
        actions: (
          <>
            <Button
              variant="primary"
              size="sm"
              loading={busyCardId === `ready-${op.order_id}`}
              disabled={Boolean(busyCardId)}
              onClick={() => handleMarkReadyToShip(op.order_id)}
            >
              Pesanan Sudah Disiapkan
            </Button>
            <Button variant="secondary" size="sm" to="/hub/operasional">
              Lihat Operasional
            </Button>
          </>
        ),
      })
    })

    return cards
  }, [
    recommendations,
    pendingPreOrders,
    batches,
    preparingOperations,
    busyCardId,
    handleApproveAllocation,
    handleMoveToColdStorage,
    handleMarkReadyToShip,
  ])

  const stockSubtext = [
    `${formatWeight(stockMetrics.hubKg)} di hub`,
    `${formatWeight(stockMetrics.coldStorageKg)} di cold storage`,
    `${formatWeight(stockMetrics.exportKg)} ekspor`,
    ...(stockMetrics.inTransitKg > 0
      ? [`${formatWeight(stockMetrics.inTransitKg)} di jalan`]
      : []),
  ].join(' · ')

  const isLegendForcedRight =
    decisionCards.length > 0 && decisionCards.length % 2 === 0

  return (
    <div className="space-y-7">
      {/* Header Halaman */}
      <header>
        <p className="text-xs font-medium text-[var(--text-secondary)]">
          Pengelola Hub
        </p>
        <h1 className="mt-0.5 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
          Beranda
        </h1>
      </header>

      {/* 4 KPI StatCard Sejajar */}
      <section
        aria-label="Ringkasan Stok dan Lingkungan"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <StatCard
          label="Total Stok"
          value={loading ? '...' : formatWeight(stockMetrics.totalKg)}
          subtext={loading ? 'Memuat data stok...' : stockSubtext}
        />
        <StatCard
          label="Batch Kritis"
          value={loading ? '...' : `${stockMetrics.criticalCount} batch`}
          subtext="Sisa umur < 48 jam"
        />
        <StatCard
          label="Cuaca BMKG"
          value={loading || !weather ? '...' : formatTemp(weather.temperature_c)}
          subtext={
            loading || !weather
              ? 'Memuat cuaca...'
              : `${weather.condition} · lembap ${weather.humidity_percent}%`
          }
          alertText={weather?.is_fallback_static ? 'Fallback statis' : null}
        />
        <StatCard
          label="Suhu Cold Storage"
          value={loading || !csSim ? '...' : formatTemp(csSim.current_temp_c)}
          subtext={
            csSim
              ? `Aman ${csSim.safe_min_temp_c}–${csSim.safe_max_temp_c} °C`
              : 'Aman 0–4 °C'
          }
          alertText={isCsTempOutOfRange ? 'Di luar batas aman' : null}
        />
      </section>

      {/* Bagian Keputusan yang Menunggu */}
      <section aria-label="Keputusan yang menunggu Anda" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            Keputusan yang menunggu Anda
          </h2>
          <Badge uppercase>{`${decisionCards.length} MENUNGGU`}</Badge>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {loading ? (
            <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-sm text-[var(--text-secondary)]">
              Memuat daftar keputusan...
            </div>
          ) : decisionCards.length === 0 ? (
            <div className="rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-1.5">
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                Semua keputusan sudah ditangani
              </h3>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                Saat ini belum ada rencana pengiriman, pre-order, setoran baru,
                advisory hub, maupun pesanan yang menunggu tindakan Anda.
              </p>
            </div>
          ) : (
            decisionCards.map((card, index) => (
              <DecisionCard
                key={card.key}
                variant={card.variant}
                title={`${index + 1}. ${card.title}`}
                badge={card.badge}
                description={card.description}
                actions={card.actions}
              />
            ))
          )}

          {/* Kartu Legenda — selalu tampil di kolom kanan bawah */}
          <aside
            className={[
              'rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-2',
              isLegendForcedRight ? 'lg:col-start-2' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Cara membaca kartu
            </h3>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Garis putus-putus + penanda AI = rekomendasi AI yang menunggu
              keputusan Anda.
            </p>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Garis solid = tugas yang Anda kerjakan sendiri. Semua keputusan
              akhir ada di Anda.
            </p>
          </aside>
        </div>
      </section>

      {/* Footer Keterangan */}
      <footer className="pt-2 border-t border-[var(--border-default)]">
        <p className="text-xs text-[var(--text-secondary)]">
          Keterangan: AI memberikan rekomendasi beserta alasan; pengelola hub
          memutuskan. Semua angka adalah data simulasi.
        </p>
      </footer>
    </div>
  )
}
