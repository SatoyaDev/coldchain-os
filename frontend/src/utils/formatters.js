export function formatRupiah(amount) {
  if (amount === null || amount === undefined) {
    return 'Rp0'
  }
  const numericValue = Number(amount)
  if (!Number.isFinite(numericValue)) {
    return 'Rp0'
  }

  const isNegative = numericValue < 0
  const formattedNumber = Math.abs(Math.round(numericValue)).toLocaleString('id-ID')
  return `${isNegative ? '-' : ''}Rp${formattedNumber}`
}

export function formatWeight(kg) {
  if (kg === null || kg === undefined) {
    return '0 kg'
  }
  const numericValue = Number(kg)
  if (!Number.isFinite(numericValue)) {
    return '0 kg'
  }

  const formattedNumber = numericValue.toLocaleString('id-ID', {
    maximumFractionDigits: 1,
  })
  return `${formattedNumber} kg`
}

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

  const roundedHours = Math.round(numericValue)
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

export function formatWitaDate(isoString) {
  if (!isoString) {
    return '-'
  }

  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) {
    return '-'
  }

  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Makassar',
  }).format(date)
}

export function formatWitaTime(isoString) {
  if (!isoString) {
    return '-'
  }

  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) {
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

export function formatWitaDateTime(isoString) {
  if (!isoString) {
    return '-'
  }

  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) {
    return '-'
  }

  return `${formatWitaDate(isoString)}, ${formatWitaTime(isoString)}`
}

// Menghapus titik pulang ke HUB/depot pada akhir daftar stop agar tampilan rute searah (one-way)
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
