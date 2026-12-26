import {
  DELIVERY_STATUS_LABELS,
  formatWeight,
  roundWeight,
} from '../../utils/formatters'

const SHORT_TRACKING_STEP_LABELS = {
  MENUNGGU_NEGOSIASI: 'Menunggu negosiasi',
  SEDANG_DISIAPKAN: 'Disiapkan',
  SIAP_DIKIRIM: 'Siap dikirim',
  SEDANG_DIKIRIM: 'Dikirim',
  SELESAI: 'Selesai',
  DIBATALKAN: 'Pesanan Dibatalkan',
}

/**
 * Mengembalikan daftar langkah tracking_steps yang aman untuk dirender (termasuk
 * 2 langkah untuk DIBATALKAN dan aman bila step.time null atau tidak ada).
 */
export function getOrderTrackingSteps(order) {
  if (!order) {
    return []
  }

  const rawSteps = Array.isArray(order.tracking_steps)
    ? order.tracking_steps
    : []

  if (rawSteps.length > 0) {
    return rawSteps.map((raw, idx) => {
      const stepKey = raw?.step || `STEP_${idx}`
      const defaultLabel =
        DELIVERY_STATUS_LABELS[stepKey] ||
        SHORT_TRACKING_STEP_LABELS[stepKey] ||
        stepKey
      const fullLabel =
        typeof raw?.label === 'string' && raw.label.trim()
          ? raw.label.trim()
          : defaultLabel
      const shortLabel =
        stepKey === 'DIBATALKAN'
          ? 'Pesanan Dibatalkan'
          : SHORT_TRACKING_STEP_LABELS[stepKey] || fullLabel
      const timeStr =
        typeof raw?.time === 'string' && raw.time.trim()
          ? raw.time.trim()
          : null

      return {
        key: stepKey,
        label: fullLabel,
        shortLabel,
        done: Boolean(raw?.done),
        time: timeStr,
        isCancelled: stepKey === 'DIBATALKAN',
      }
    })
  }

  const isPreOrder = order.order_type === 'PRE_ORDER'
  if (order.delivery_status === 'DIBATALKAN') {
    const firstKey = isPreOrder ? 'MENUNGGU_NEGOSIASI' : 'SEDANG_DISIAPKAN'
    return [
      {
        key: firstKey,
        label:
          firstKey === 'MENUNGGU_NEGOSIASI'
            ? 'Menunggu Negosiasi'
            : DELIVERY_STATUS_LABELS.SEDANG_DISIAPKAN,
        shortLabel: SHORT_TRACKING_STEP_LABELS[firstKey],
        done: true,
        time: null,
        isCancelled: false,
      },
      {
        key: 'DIBATALKAN',
        label: DELIVERY_STATUS_LABELS.DIBATALKAN,
        shortLabel: 'Pesanan Dibatalkan',
        done: true,
        time: null,
        isCancelled: true,
      },
    ]
  }

  const fallbackKeys = isPreOrder
    ? [
        'MENUNGGU_NEGOSIASI',
        'SEDANG_DISIAPKAN',
        'SIAP_DIKIRIM',
        'SEDANG_DIKIRIM',
        'SELESAI',
      ]
    : ['SEDANG_DISIAPKAN', 'SIAP_DIKIRIM', 'SEDANG_DIKIRIM', 'SELESAI']

  const currentIdx = fallbackKeys.indexOf(order.delivery_status)
  return fallbackKeys.map((key, idx) => ({
    key,
    label: DELIVERY_STATUS_LABELS[key] || SHORT_TRACKING_STEP_LABELS[key] || key,
    shortLabel: SHORT_TRACKING_STEP_LABELS[key] || key,
    done: currentIdx >= 0 && idx <= currentIdx,
    time: null,
    isCancelled: false,
  }))
}

const DISPLAY_TITLE_BY_PRODUCT_ID = {
  'CAT-PREM-A': 'Stroberi Premium Grade A',
  'CAT-PREM-B': 'Stroberi Premium Grade B',
  'CAT-FLASH-A': 'Stroberi Flash Sale Grade A',
  'CAT-FLASH-B': 'Stroberi Flash Sale Grade B',
}

const SHORT_LABEL_BY_PRODUCT_ID = {
  'CAT-PREM-A': 'Premium A',
  'CAT-PREM-B': 'Premium B',
  'CAT-FLASH-A': 'Flash Sale A',
  'CAT-FLASH-B': 'Flash Sale B',
}

// Data default penerima berdasarkan lokasi pembeli seed agar form langsung siap pakai
export const DEFAULT_LOCATION_CONTACTS = {
  'LOC-PBL-01': {
    buyer_type: 'DAPUR_MBG',
    recipient_name: 'Pak Made Santosa',
    recipient_phone: '081200000001',
  },
  'LOC-PBL-02': {
    buyer_type: 'HOTEL_RITEL',
    recipient_name: 'Ibu Ni Komang Ayu',
    recipient_phone: '081200000002',
  },
  'LOC-PBL-03': {
    buyer_type: 'HOTEL_RITEL',
    recipient_name: 'Ibu Putu Widyastuti',
    recipient_phone: '081200000003',
  },
}

export function inferBuyerType(location) {
  if (!location) {
    return 'LAINNYA'
  }
  const preset = DEFAULT_LOCATION_CONTACTS[location.location_id]
  if (preset?.buyer_type) {
    return preset.buyer_type
  }
  const nameLower = String(location.name || '').toLowerCase()
  if (nameLower.includes('mbg') || nameLower.includes('dapur')) {
    return 'DAPUR_MBG'
  }
  if (
    nameLower.includes('hotel') ||
    nameLower.includes('resort') ||
    nameLower.includes('ritel')
  ) {
    return 'HOTEL_RITEL'
  }
  if (nameLower.includes('kafe') || nameLower.includes('bakery')) {
    return 'KAFE_BAKERY'
  }
  return 'LAINNYA'
}

export function formatCatalogDisplayTitle(item) {
  const pid = item?.product_id || item?.catalog_key
  if (pid && DISPLAY_TITLE_BY_PRODUCT_ID[pid]) {
    return DISPLAY_TITLE_BY_PRODUCT_ID[pid]
  }
  const tier = item?.tier || item?.category
  const grade = item?.grade
  if (tier && grade) {
    const tierName = tier === 'FLASH_SALE' ? 'Flash Sale' : 'Premium'
    return `Stroberi ${tierName} Grade ${grade}`
  }
  return item?.title || 'Stroberi Bedugul'
}

export function formatMobileCatalogTitle(item) {
  return formatCatalogDisplayTitle(item).replace(/^Stroberi\s+/i, '').trim()
}

export function formatShortProductLabel(item) {
  const pid = item?.product_id || item?.catalog_key
  if (pid && SHORT_LABEL_BY_PRODUCT_ID[pid]) {
    return SHORT_LABEL_BY_PRODUCT_ID[pid]
  }
  const tier = item?.tier || item?.category
  const grade = item?.grade
  if (tier && grade) {
    const tierName = tier === 'FLASH_SALE' ? 'Flash Sale' : 'Premium'
    return `${tierName} ${grade}`
  }
  return String(item?.title || 'Stroberi')
    .replace(/^Stroberi\s+/i, '')
    .replace(/\s*—\s*/g, ' ')
    .replace(/\bGrade\s+/i, '')
    .trim()
}

export function formatTierPillLabel(tier) {
  return tier === 'FLASH_SALE' ? 'FLASH SALE' : 'PREMIUM'
}

export function formatShortDayMonth(dateOrIso) {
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

export function roundKgValue(value) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) {
    return 0
  }
  return roundWeight(num)
}

/**
 * Susun teks pratinjau pesan WhatsApp Pre-Order sesuai format wireframe Figma.
 */
export function buildPreOrderWhatsAppPreview({
  items,
  deliveryDate,
  locationName,
  recipientName,
  recipientPhone,
}) {
  const itemParts = (items || [])
    .filter((item) => Number(item.qty_kg) > 0)
    .map(
      (item) =>
        `${formatWeight(item.qty_kg)} ${formatShortProductLabel(item)}`
    )

  let itemsText = '[produk dan jumlah]'
  if (itemParts.length === 1) {
    itemsText = itemParts[0]
  } else if (itemParts.length === 2) {
    itemsText = `${itemParts[0]} dan ${itemParts[1]}`
  } else if (itemParts.length > 2) {
    itemsText = `${itemParts.slice(0, -1).join(', ')}, dan ${
      itemParts[itemParts.length - 1]
    }`
  }

  const dateText = deliveryDate ? formatShortDayMonth(deliveryDate) : '[tanggal]'
  const destText = locationName || '[lokasi pengiriman]'
  const nameText = String(recipientName || '').trim() || '[nama penerima]'
  const phoneText = String(recipientPhone || '').trim() || '[nomor HP]'

  return `Halo ColdChain OS, kami ingin pre-order: ${itemsText} untuk kirim ${dateText} ke ${destText} (${nameText}, ${phoneText}). Mohon konfirmasi harga dan ketersediaan.`
}

export async function copyTextToClipboard(text) {
  if (!text) {
    return false
  }
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return true
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  const ok = document.execCommand('copy')
  document.body.removeChild(textarea)
  return ok
}
