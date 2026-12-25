// Konstanta label resmi UI sesuai API_CONTRACT.md v5.0 Final (§2)

export const MATURITY_LABELS = {
  SANGAT_MATANG: 'Sangat Matang',
  CUKUP_MATANG: 'Matang',
  SIAP_EKSPOR: 'Cukup Matang (siap ekspor)',
}

export const DELIVERY_STATUS_LABELS = {
  MENUNGGU_NEGOSIASI: 'Pengajuan Terkirim, Menunggu Negosiasi',
  SEDANG_DISIAPKAN: 'Pesanan Sedang Disiapkan',
  SIAP_DIKIRIM: 'Pesanan Siap Dikirim',
  SEDANG_DIKIRIM: 'Pesanan dalam Proses Pengiriman',
  SELESAI: 'Pesanan Selesai',
}

/**
 * Pembulatan ROUND_HALF_UP ke integer terdekat sesuai konvensi rupiah (§1, BR-14).
 * Nilai tengah (.5) selalu dibulatkan menjauhi nol (mis. 2.5 -> 3, -2.5 -> -3).
 */
export function roundHalfUp(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) {
    return 0
  }
  const sign = num < 0 ? -1 : 1
  // Tambah epsilon kecil agar galat biner IEEE-754 (mis. 1.005 * 100) tidak melenceng
  return sign * Math.floor(Math.abs(num) + 0.5 + 1e-12)
}

/**
 * Format angka rupiah integer menggunakan ROUND_HALF_UP (mis. "Rp55.000", "-Rp1.000").
 */
export function formatRupiah(amount) {
  if (amount === null || amount === undefined) {
    return 'Rp0'
  }
  const numericValue = Number(amount)
  if (!Number.isFinite(numericValue)) {
    return 'Rp0'
  }

  const rounded = roundHalfUp(numericValue)
  const isNegative = rounded < 0
  const formattedNumber = Math.abs(rounded).toLocaleString('id-ID')
  return `${isNegative ? '-' : ''}Rp${formattedNumber}`
}

/**
 * Membulatkan angka berat (kg) maksimal 2 desimal sesuai Numeric(10, 2) API Contract v5.0.
 */
export function roundWeight(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) {
    return 0
  }
  const rounded = Math.round(num * 100) / 100
  return Object.is(rounded, -0) ? 0 : rounded
}

/**
 * Format berat dalam kilogram dengan maks. 2 angka desimal (mis. "14,5 kg", "25 kg").
 */
export function formatWeight(kg) {
  if (kg === null || kg === undefined) {
    return '0 kg'
  }
  const numericValue = Number(kg)
  if (!Number.isFinite(numericValue)) {
    return '0 kg'
  }

  const normalized = roundWeight(numericValue)
  const formattedNumber = normalized.toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })
  return `${formattedNumber} kg`
}

/**
 * Mengembalikan alasan singkat bila harga batch tidak boleh diubah (PATCH /api/batches/{id}/price),
 * atau null jika perubahan harga diizinkan.
 */
export function getUpdatePriceDisabledReason(batch) {
  if (!batch) {
    return 'Batch tidak tersedia.'
  }
  if (batch.storage_route === 'EKSPOR') {
    return 'Batch ekspor tidak dijual lewat katalog.'
  }
  if (batch.status === 'MENUNGGU_KEPUTUSAN_ALOKASI') {
    return 'Batch masih menunggu keputusan alokasi.'
  }
  if (batch.status === 'HABIS_TERJUAL') {
    return 'Batch sudah habis terjual.'
  }
  if (batch.current_location === 'PEMBELI') {
    return 'Batch sudah berada di pembeli.'
  }
  if (batch.current_location === 'ARMADA_EKSPOR') {
    return 'Batch sudah diserahkan ke armada ekspor.'
  }
  return null
}

/**
 * True jika tombol/modal Ubah Harga boleh aktif untuk batch ini (Anti-400).
 */
export function canUpdateBatchPrice(batch) {
  return getUpdatePriceDisabledReason(batch) === null
}

/**
 * True jika tombol/modal Jual Offline boleh aktif/tampil (Anti-400):
 * current_location === "HUB", available_kg > 0, dan status TERSEDIA_DI_KATALOG atau MENUNGGU_LOGISTIK.
 */
export function canRecordOfflineSale(batch) {
  if (!batch) {
    return false
  }
  return (
    batch.current_location === 'HUB' &&
    Number(batch.available_kg || 0) > 0 &&
    (batch.status === 'TERSEDIA_DI_KATALOG' ||
      batch.status === 'MENUNGGU_LOGISTIK')
  )
}

/**
 * Format suhu dalam derajat Celsius (1 angka desimal, mis. "2,0°C").
 */
export function formatTemp(celsius) {
  if (celsius === null || celsius === undefined) {
    return '-'
  }
  const numericValue = Number(celsius)
  if (!Number.isFinite(numericValue)) {
    return '-'
  }

  const formattedNumber = numericValue.toLocaleString('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
  return `${formattedNumber}°C`
}

/**
 * Format durasi jam (mis. "170 jam", "3,5 jam").
 */
export function formatHours(hours) {
  if (hours === null || hours === undefined) {
    return '-'
  }
  const numericValue = Number(hours)
  if (!Number.isFinite(numericValue)) {
    return '-'
  }

  const formattedNumber = numericValue.toLocaleString('id-ID', {
    maximumFractionDigits: 1,
  })
  return `${formattedNumber} jam`
}

/**
 * Format sisa umur simpan ke bentuk hari & jam yang mudah dibaca.
 */
export function formatShelfLife(hours) {
  if (hours === null || hours === undefined) {
    return '-'
  }
  const numericValue = Number(hours)
  if (!Number.isFinite(numericValue)) {
    return '-'
  }
  if (numericValue <= 0) {
    return '0 jam (Kedaluwarsa)'
  }

  const roundedHours = roundHalfUp(numericValue)
  if (roundedHours < 24) {
    return `${roundedHours} jam`
  }

  const days = Math.floor(roundedHours / 24)
  const remainingHours = roundedHours % 24

  if (remainingHours === 0) {
    return `${days} hari`
  }

  return `${days} hari ${remainingHours} jam`
}

function parseWitaDateInput(dateOrIso) {
  if (!dateOrIso) {
    return null
  }
  const raw = String(dateOrIso).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(`${raw}T00:00:00+08:00`)
  }
  const parsed = new Date(raw)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

/**
 * Format tanggal zona WITA (Asia/Makassar), mendukung string ISO 8601 maupun YYYY-MM-DD.
 */
export function formatWitaDate(isoString) {
  const date = parseWitaDateInput(isoString)
  if (!date) {
    return '-'
  }

  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Makassar',
  }).format(date)
}

/**
 * Format jam zona WITA (Asia/Makassar), mis. "09:05 WITA".
 */
export function formatWitaTime(isoString) {
  const date = parseWitaDateInput(isoString)
  if (!date) {
    return '-'
  }

  const formattedTime = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Makassar',
  })
    .format(date)
    .replace('.', ':')

  return `${formattedTime} WITA`
}

/**
 * Format tanggal dan jam zona WITA, mis. "19 Des 2026, 09:05 WITA".
 */
export function formatWitaDateTime(isoString) {
  const date = parseWitaDateInput(isoString)
  if (!date) {
    return '-'
  }

  return `${formatWitaDate(isoString)}, ${formatWitaTime(isoString)}`
}

/**
 * Menambahkan sejumlah hari kalender dalam zona waktu WITA (+08:00)
 * dan mengembalikan string tanggal "YYYY-MM-DD".
 */
export function addDaysWita(dateOrIso, days = 0) {
  const date = parseWitaDateInput(dateOrIso)
  if (!date) {
    return ''
  }

  const offsetMs = 8 * 60 * 60 * 1000
  const witaMs = date.getTime() + offsetMs
  const witaDate = new Date(witaMs)
  const baseUtcMidnight = Date.UTC(
    witaDate.getUTCFullYear(),
    witaDate.getUTCMonth(),
    witaDate.getUTCDate() + Number(days || 0)
  )
  const target = new Date(baseUtcMidnight)
  const pad = (n) => String(n).padStart(2, '0')
  return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(target.getUTCDate())}`
}

/**
 * Menghapus titik pulang ke HUB/depot pada akhir daftar stop bila diperlukan tampilan searah.
 */
export function getOneWayDisplayStops(stops) {
  if (!Array.isArray(stops) || stops.length <= 1) {
    return Array.isArray(stops) ? [...stops] : []
  }

  const displayStops = [...stops]
  const firstStop = displayStops[0]
  const lastStop = displayStops[displayStops.length - 1]

  if (typeof firstStop === 'string' && typeof lastStop === 'string') {
    if (firstStop.trim() === lastStop.trim()) {
      displayStops.pop()
    }
    return displayStops
  }

  if (lastStop && typeof lastStop === 'object') {
    const isEmptyHubReturn =
      lastStop.leg === 'RETURN' &&
      lastStop.stop_type === 'HUB' &&
      (!lastStop.loads || lastStop.loads.length === 0) &&
      (!lastStop.unloads || lastStop.unloads.length === 0)

    const isExplicitReturn =
      lastStop.is_return_to_depot === true ||
      lastStop.is_return === true ||
      lastStop.action === 'RETURN_TO_DEPOT'

    const isSameAsOrigin =
      firstStop &&
      typeof firstStop === 'object' &&
      ((lastStop.location_id && lastStop.location_id === firstStop.location_id) ||
        (lastStop.location_name &&
          lastStop.location_name === firstStop.location_name))

    if (isEmptyHubReturn || isExplicitReturn || isSameAsOrigin) {
      displayStops.pop()
    }
  }

  return displayStops
}
