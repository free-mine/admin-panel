/** Round decimal text without ever converting a monetary value to Number. */
export function formatAmount(value: string, symbol: string): string {
  if (!/^\d+(\.\d+)?$/.test(value)) return '—'
  const [whole, fraction = ''] = value.split('.')
  const precision =
    symbol === 'BTC.b'
      ? fraction.length
      : ['AVAX', 'WAVAX'].includes(symbol)
        ? 4
        : 3
  let units = BigInt(
    whole + fraction.slice(0, precision).padEnd(precision, '0'),
  )
  if (fraction.length > precision && Number(fraction[precision]) >= 5) units++
  const digits = units.toString().padStart(precision + 1, '0')
  const integer = precision ? digits.slice(0, -precision) : digits
  const decimals = precision ? digits.slice(-precision).replace(/0+$/, '') : ''
  return (
    integer.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f') +
    (decimals ? `,${decimals}` : '')
  )
}

export function normalizeDecimal(value: string): string {
  return value.trim().replace(',', '.')
}

export function isPositive(value: string): boolean {
  const normalized = normalizeDecimal(value)
  return /^\d+(\.\d+)?$/.test(normalized) && /[1-9]/.test(normalized)
}

export function timeLabel(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
}
