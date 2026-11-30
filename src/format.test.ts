import { describe, expect, it } from 'vitest'
import { formatAmount, isPositive, normalizeDecimal } from './format'

describe('operator amount formatting', () => {
  it('preserves every BTC.b decimal including the smallest unit', () => {
    expect(formatAmount('12.12345678', 'BTC.b')).toBe('12,12345678')
    expect(formatAmount('0.00000001', 'BTC.b')).toBe('0,00000001')
  })
  it('rounds AVAX to four and dollars to three decimals without floating point', () => {
    expect(formatAmount('1.23456', 'WAVAX')).toBe('1,2346')
    expect(formatAmount('0.100049', 'AVAX')).toBe('0,1')
    expect(formatAmount('0.999999', 'USDC')).toBe('1')
    expect(formatAmount('999999999999999999999.9995', 'USDT')).toBe(
      '1\u202f000\u202f000\u202f000\u202f000\u202f000\u202f000\u202f000',
    )
  })
  it('rejects ambiguous, negative, exponent and malformed inputs', () => {
    for (const value of ['0', '-2', '1e9', '1,000.2', 'NaN', '', 'Infinity'])
      expect(isPositive(value)).toBe(false)
    expect(normalizeDecimal(' 0,0001 ')).toBe('0.0001')
    expect(isPositive('0,00000001')).toBe(true)
    expect(formatAmount('broken', 'BTC.b')).toBe('—')
  })
})
