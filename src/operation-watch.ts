import { ApiError } from './api'
import type { Operation } from './types'

export const pendingMessage =
  'Результат пока не подтверждён. Автоматическая проверка остановлена. Проверьте результат позже; повторно отправлять операцию не нужно.'
const unavailableMessage =
  'Не удалось получить результат. Автоматическая проверка остановлена. Проверьте результат после восстановления связи; повторно отправлять операцию не нужно.'

export function isFinished(operation: Operation) {
  return operation.status === 'succeeded' || operation.status === 'failed'
}

// A lack of new information must not keep the browser polling indefinitely.
// Stopping observation never means that a financial operation has failed.
export function watchOperation({
  read,
  automatic,
  onOperation,
  onPause,
  onChecking,
}: {
  read: (signal: AbortSignal) => Promise<Operation>
  automatic: boolean
  onOperation: (operation: Operation) => void
  onPause: (message: string) => void
  onChecking: (checking: boolean) => void
}): () => void {
  const started = Date.now()
  let progressAt = started
  let fingerprint: string | undefined
  let delay = 2_000
  let failures = 0
  let stopped = false
  let request: AbortController | undefined
  let pollTimer: ReturnType<typeof setTimeout> | undefined
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined

  function stop() {
    stopped = true
    clearTimeout(pollTimer)
    clearTimeout(deadlineTimer)
    request?.abort()
  }

  function pause(message: string) {
    stop()
    onChecking(false)
    onPause(message)
  }

  function armDeadline() {
    clearTimeout(deadlineTimer)
    const remaining = Math.min(progressAt + 120_000, started + 300_000) - Date.now()
    deadlineTimer = setTimeout(() => pause(pendingMessage), Math.max(0, remaining))
  }

  async function poll() {
    request = new AbortController()
    onChecking(true)
    try {
      const next = await read(request.signal)
      if (stopped) return
      onOperation(next)
      if (isFinished(next)) {
        stop()
        onChecking(false)
        return
      }
      if (!automatic || next.status === 'pending') {
        pause(pendingMessage)
        return
      }
      const nextFingerprint = JSON.stringify([
        next.status,
        next.phase,
        next.gasSpent,
        next.transactions,
        next.actionHash,
      ])
      if (fingerprint !== undefined && fingerprint !== nextFingerprint) {
        progressAt = Date.now()
        delay = 2_000
        armDeadline()
      }
      fingerprint = nextFingerprint
      failures = 0
    } catch (error) {
      if (stopped) return
      failures++
      if (error instanceof ApiError && error.status === 404) {
        pause('Сервер больше не хранит результат этой операции. Её исход пока неизвестен. Проверьте результат позже; повторно отправлять операцию не нужно.')
        return
      }
      if (!automatic || failures >= 3) {
        pause(unavailableMessage)
        return
      }
    } finally {
      if (!stopped) onChecking(false)
    }
    if (!stopped) {
      pollTimer = setTimeout(() => void poll(), delay)
      delay = Math.min(delay * 2, 15_000)
    }
  }

  armDeadline()
  void poll()
  return stop
}
