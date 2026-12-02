import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from './api'
import { watchOperation } from './operation-watch'
import type { Operation } from './types'

const running: Operation = {
  id: 'operation',
  status: 'running',
  message: 'Операция выполняется.',
  gasSpent: '0',
  transactions: [],
  phase: 'checking',
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function observe(read: (signal: AbortSignal) => Promise<Operation>, automatic = true) {
  const onOperation = vi.fn()
  const onPause = vi.fn()
  const onChecking = vi.fn()
  const stop = watchOperation({ read, automatic, onOperation, onPause, onChecking })
  return { stop, onOperation, onPause, onChecking }
}

it('stops an unchanged operation after two minutes without declaring it failed', async () => {
  const read = vi.fn().mockResolvedValue(running)
  const watcher = observe(read)
  await vi.advanceTimersByTimeAsync(120_000)
  expect(read.mock.calls.length).toBeLessThanOrEqual(12)
  expect(watcher.onPause).toHaveBeenCalledOnce()
  expect(watcher.onOperation.mock.calls.every(([op]) => op.status === 'running')).toBe(true)
  const count = read.mock.calls.length
  await vi.advanceTimersByTimeAsync(600_000)
  expect(read).toHaveBeenCalledTimes(count)
})

it('does not treat changed timestamps as progress', async () => {
  const read = vi.fn(async () => ({ ...running, updatedAt: new Date().toISOString() }))
  const watcher = observe(read)
  await vi.advanceTimersByTimeAsync(120_000)
  expect(watcher.onPause).toHaveBeenCalledOnce()
})

it('observes new transaction progress but never automatically watches beyond five minutes', async () => {
  let phase = 0
  const read = vi.fn(async () => ({ ...running, transactions: [`tx-${phase++}`] }))
  const watcher = observe(read)
  await vi.advanceTimersByTimeAsync(299_999)
  expect(watcher.onPause).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(watcher.onPause).toHaveBeenCalledOnce()
  watcher.stop()
})

it('pauses pending immediately and a manual check performs one request only', async () => {
  const read = vi.fn().mockResolvedValue({ ...running, status: 'pending' })
  const watcher = observe(read)
  await vi.advanceTimersByTimeAsync(600_000)
  expect(read).toHaveBeenCalledOnce()
  expect(watcher.onPause).toHaveBeenCalledOnce()
  const manualRead = vi.fn().mockResolvedValue(running)
  const manual = observe(manualRead, false)
  await vi.advanceTimersByTimeAsync(600_000)
  expect(manualRead).toHaveBeenCalledOnce()
  expect(manual.onPause).toHaveBeenCalledOnce()
})

it('stops permanently when a final result arrives', async () => {
  const read = vi.fn().mockResolvedValueOnce(running).mockResolvedValue({ ...running, status: 'succeeded' })
  const watcher = observe(read)
  await vi.advanceTimersByTimeAsync(600_000)
  expect(read).toHaveBeenCalledTimes(2)
  expect(watcher.onOperation).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'succeeded' }))
  expect(watcher.onPause).not.toHaveBeenCalled()
})

it('bounds network retries and preserves an unknown result after a 404', async () => {
  const read = vi.fn().mockRejectedValue(new ApiError('Offline', 0))
  const watcher = observe(read)
  await vi.advanceTimersByTimeAsync(600_000)
  expect(read).toHaveBeenCalledTimes(3)
  expect(watcher.onPause).toHaveBeenCalledOnce()
  expect(watcher.onOperation).not.toHaveBeenCalled()
  const missing = observe(vi.fn().mockRejectedValue(new ApiError('Missing', 404)))
  await vi.advanceTimersByTimeAsync(0)
  expect(missing.onPause).toHaveBeenCalledWith(expect.stringContaining('исход пока неизвестен'))
  expect(missing.onOperation).not.toHaveBeenCalled()
})

it('keeps requests sequential and cancels an in-flight request at the deadline', async () => {
  let signal: AbortSignal | undefined
  const read = vi.fn((input: AbortSignal) => {
    signal = input
    return new Promise<Operation>(() => {})
  })
  const watcher = observe(read)
  await vi.advanceTimersByTimeAsync(119_999)
  expect(read).toHaveBeenCalledOnce()
  expect(signal?.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  expect(signal?.aborted).toBe(true)
  expect(watcher.onPause).toHaveBeenCalledOnce()
})

it('ignores late responses after unmount or a changed operation', async () => {
  let resolve: (value: Operation) => void = () => {}
  const read = vi.fn(() => new Promise<Operation>((done) => { resolve = done }))
  const watcher = observe(read)
  watcher.stop()
  resolve({ ...running, status: 'succeeded' })
  await vi.advanceTimersByTimeAsync(600_000)
  expect(watcher.onOperation).not.toHaveBeenCalled()
  expect(watcher.onPause).not.toHaveBeenCalled()
  expect(read).toHaveBeenCalledOnce()
})
