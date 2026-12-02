import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { Action, FundState, Operation } from '../src/types'

const snapshot: FundState = {
  updatedAt: '2026-11-30T09:00:00Z',
  canTransact: true,
  disabledReason: null,
  operatorBalance: '1.234567',
  entryPrice: '1.5',
  busy: false,
  entryPriceMin: '1.44',
  entryPriceMax: '1.56',
  assets: [
    { symbol: 'WAVAX', decimals: 18, balance: '12.345678', supplied: '40.5' },
    {
      symbol: 'BTC.b',
      decimals: 8,
      balance: '0.12345678',
      supplied: '0.00000001',
    },
    { symbol: 'USDT', decimals: 6, balance: '1500.123456', supplied: '32' },
    { symbol: 'USDC', decimals: 6, balance: '2300.567899', supplied: '2000' },
  ],
  positions: [
    {
      id: '123',
      asset: 'WAVAX',
      lowerPrice: '18.123456',
      upperPrice: '26.556789',
      inRange: true,
    },
  ],
}

async function setup(page: Page, state = snapshot, failed = false) {
  const actions: Action[] = []
  let executions = 0
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    let body: unknown
    if (path === '/api/state') body = state
    else if (path === '/api/session') body = { token: 'test-session' }
    else if (path === '/api/preview') {
      const action = route.request().postDataJSON() as Action
      actions.push(action)
      body = {
        id: 'plan-1',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        title: 'Проверка операции',
        details: [{ label: 'Ожидаете получить', value: '12,345 USDC' }],
        estimatedGas: '0.1',
        canExecute: state.canTransact,
      }
    } else if (path === '/api/execute') {
      expect(route.request().headers()['x-admin-token']).toBe('test-session')
      executions++
      body = {
        id: 'operation-1',
        status: 'running',
        message: 'Выполняется',
        gasSpent: '0',
        transactions: [],
      }
    } else if (path === '/api/operations/operation-1')
      body = {
        id: 'operation-1',
        status: failed ? 'failed' : 'succeeded',
        message: failed
          ? 'Цена изменилась. Средства остались в фонде.'
          : 'Средства размещены.',
        gasSpent: '0.00123456',
        transactions: ['0xconfirmed'],
      }
    else throw new Error(`Unexpected API route ${path}`)
    await route.fulfill({ json: body })
  })
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Капитал фонда' }),
  ).toBeVisible()
  await expect(page.getByText('0,12345678', { exact: true })).toBeVisible()
  return { actions, executions: () => executions }
}

test('read-only mode retains calculations but disables the only execution confirmation', async ({
  page,
}) => {
  const backend = await setup(page, {
    ...snapshot,
    canTransact: false,
    disabledReason: 'Нужен ключ владельца.',
  })
  await page.getByRole('button', { name: 'Всё', exact: true }).click()
  await page.getByRole('button', { name: 'Рассчитать операцию' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Подтвердить и выполнить' }),
  ).toBeDisabled()
  expect(backend.actions).toEqual([
    { kind: 'aave-supply', asset: 'WAVAX', amount: 'all' },
  ])
  expect(backend.executions()).toBe(0)
})

test('one confirmation supplies USDT and displays actual gas with no approval prompts', async ({
  page,
}) => {
  const backend = await setup(page)
  await page.getByLabel('Актив', { exact: true }).selectOption('USDT')
  await page
    .getByRole('textbox', { name: 'Количество', exact: true })
    .fill('2,125')
  await page.getByRole('button', { name: 'Рассчитать операцию' }).click()
  expect(backend.executions()).toBe(0)
  await page.getByRole('button', { name: 'Подтвердить и выполнить' }).click()
  await expect(
    page.getByText('Операция выполнена', { exact: true }),
  ).toBeVisible()
  await expect(page.getByText('0,0012 AVAX', { exact: true })).toBeVisible()
  expect(backend.executions()).toBe(1)
  expect(backend.actions[0]).toEqual({
    kind: 'aave-supply',
    asset: 'USDT',
    amount: '2.125',
  })
})

test('swap all shows expected output and rejects identical assets', async ({
  page,
}) => {
  const backend = await setup(page)
  await page.getByRole('tab', { name: 'LFJ Обмен' }).click()
  await page.getByLabel('Отдаёте').selectOption('USDC')
  await page.getByRole('button', { name: 'Всё', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Рассчитать обмен' }),
  ).toBeDisabled()
  await page.getByLabel('Получаете').selectOption('BTC.b')
  await page.getByRole('button', { name: 'Рассчитать обмен' }).click()
  await expect(page.getByRole('dialog').getByText('12,345 USDC')).toBeVisible()
  expect(backend.actions[0]).toEqual({
    kind: 'swap',
    from: 'USDC',
    to: 'BTC.b',
    amount: 'all',
  })
})

test('withdraw all, create range, exit pair and change entry price have distinct payloads', async ({
  page,
}) => {
  const backend = await setup(page)
  await page
    .getByRole('button', { name: 'Вывести из AAVE', exact: true })
    .click()
  await page.getByLabel('Актив', { exact: true }).selectOption('BTC.b')
  await page.getByRole('button', { name: 'Всё', exact: true }).click()
  await page.getByRole('button', { name: 'Рассчитать операцию' }).click()
  await page.getByRole('button', { name: 'Отмена', exact: true }).click()
  await page.getByRole('tab', { name: 'Uniswap Торговые пары' }).click()
  await page.getByLabel('Первый актив').selectOption('BTC.b')
  await page
    .getByRole('textbox', { name: 'Минимальное изменение цены, %' })
    .fill('8,5')
  await page.getByRole('button', { name: 'Рассчитать диапазон' }).click()
  await page.getByRole('button', { name: 'Отмена', exact: true }).click()
  await page.getByRole('button', { name: 'Вывести полностью' }).click()
  await page.getByRole('button', { name: 'Отмена', exact: true }).click()
  await page.getByRole('tab', { name: 'ORE Цена покупки' }).click()
  await expect(
    page.getByText('Допустимый диапазон: $1,44 — $1,56.'),
  ).toBeVisible()
  await page.getByRole('textbox', { name: 'Новая цена, $' }).fill('1,55')
  await page.getByRole('button', { name: 'Проверить новую цену' }).click()
  expect(backend.actions).toEqual([
    { kind: 'aave-withdraw', asset: 'BTC.b', amount: 'all' },
    { kind: 'uniswap-mint', asset: 'BTC.b', minPercent: '8.5' },
    { kind: 'uniswap-exit', positionId: '123' },
    { kind: 'entry-price', price: '1.55' },
  ])
})

test('failed operation reports result and gas without retrying', async ({
  page,
}) => {
  const backend = await setup(page, snapshot, true)
  await page.getByRole('button', { name: 'Всё', exact: true }).click()
  await page.getByRole('button', { name: 'Рассчитать операцию' }).click()
  await page.getByRole('button', { name: 'Подтвердить и выполнить' }).click()
  await expect(
    page.getByText('Операция не завершена', { exact: true }),
  ).toBeVisible()
  expect(backend.executions()).toBe(1)
})

test('mobile layout has no horizontal overflow and keeps actions reachable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await setup(page)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await page.getByRole('button', { name: 'Всё', exact: true }).click()
  await page.getByRole('button', { name: 'Рассчитать операцию' }).click()
  await expect(
    page.getByRole('button', { name: 'Подтвердить и выполнить' }),
  ).toBeVisible()
})

test('expired preview disables execution without sending a transaction', async ({
  page,
}) => {
  const backend = await setup(page)
  await page.route('**/api/preview', (route) =>
    route.fulfill({
      json: {
        id: 'expired',
        title: 'Проверка операции',
        expiresAt: '2020-01-01T00:00:00Z',
        details: [],
        estimatedGas: '0.1',
        canExecute: true,
      },
    }),
  )
  await page.getByRole('button', { name: 'Всё', exact: true }).click()
  await page.getByRole('button', { name: 'Рассчитать операцию' }).click()
  await expect(
    page.getByText('Расчёт устарел.', { exact: false }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Подтвердить и выполнить' }),
  ).toBeDisabled()
  expect(backend.executions()).toBe(0)
})

test('resumes a server operation after reload even with empty local storage', async ({
  page,
}) => {
  await setup(page, {
    ...snapshot,
    busy: true,
    activeOperationId: 'operation-1',
  })
  await expect(
    page.getByText('Операция выполнена', { exact: true }),
  ).toBeVisible()
})

const running: Operation = {
  id: 'operation-1',
  status: 'running',
  message: 'Проверяем условия операции.',
  gasSpent: '0',
  transactions: [],
  phase: 'checking',
}

async function submitUsdt(page: Page) {
  await page.getByLabel('Актив', { exact: true }).selectOption('USDT')
  await page.getByRole('button', { name: 'Всё', exact: true }).click()
  await page.getByRole('button', { name: 'Рассчитать операцию' }).click()
  await page.getByRole('button', { name: 'Подтвердить и выполнить' }).click()
}

test('unchanged running pauses requests and keeps the operation locked until a manual check succeeds', async ({ page }) => {
  await page.clock.install()
  const backend = await setup(page)
  let reads = 0
  let result = running
  await page.route('**/api/operations/operation-1', async (route) => {
    reads++
    await route.fulfill({ json: result })
  })
  await submitUsdt(page)
  await expect.poll(() => reads).toBe(1)
  await page.clock.runFor(121_000)
  const check = page.getByRole('button', { name: 'Проверить результат', exact: true })
  await expect(check).toBeEnabled()
  const pausedReads = reads
  expect(pausedReads).toBeLessThanOrEqual(12)
  await page.clock.runFor(600_000)
  expect(reads).toBe(pausedReads)
  await expect(page.getByRole('button', { name: 'Рассчитать операцию' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Обновить', exact: false })).toBeEnabled()
  expect(await page.evaluate(() => localStorage.getItem('free-mine-active-operation'))).toBe('operation-1')
  result = { ...running, status: 'succeeded', message: 'Средства размещены.', gasSpent: '0.001' }
  await check.click()
  await expect(page.getByText('Операция выполнена', { exact: true })).toBeVisible()
  expect(reads).toBe(pausedReads + 1)
  expect(backend.executions()).toBe(1)
  expect(backend.actions[0]).toEqual({ kind: 'aave-supply', asset: 'USDT', amount: 'all' })
  expect(await page.evaluate(() => localStorage.getItem('free-mine-active-operation'))).toBeNull()
})

test('pending stops immediately and each manual check sends only one status request', async ({ page }) => {
  await page.clock.install()
  const backend = await setup(page)
  let reads = 0
  await page.route('**/api/operations/operation-1', async (route) => {
    reads++
    await route.fulfill({ json: { ...running, status: 'pending', message: 'Ожидаем подтверждение операции.' } })
  })
  await submitUsdt(page)
  const check = page.getByRole('button', { name: 'Проверить результат', exact: true })
  await expect(check).toBeEnabled()
  await expect(page.getByText('Операция не завершена', { exact: true })).toHaveCount(0)
  await page.clock.runFor(600_000)
  expect(reads).toBe(1)
  await check.click()
  await expect(check).toBeEnabled()
  await page.clock.runFor(600_000)
  expect(reads).toBe(2)
  expect(backend.executions()).toBe(1)
  await expect(page.getByRole('button', { name: 'Рассчитать операцию' })).toBeDisabled()
})

test('a final result is not reactivated by a stale state response', async ({ page }) => {
  await page.clock.install()
  await setup(page)
  let reads = 0
  await page.route('**/api/operations/operation-1', async (route) => {
    reads++
    await route.fulfill({ json: { ...running, status: 'succeeded' } })
  })
  await page.route('**/api/state', (route) => route.fulfill({ json: {
    ...snapshot, busy: true, activeOperationId: 'operation-1',
  } }))
  await submitUsdt(page)
  await expect(page.getByText('Операция выполнена', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Рассчитать операцию' })).toBeEnabled()
  await page.clock.runFor(180_000)
  expect(reads).toBe(1)
  expect(await page.evaluate(() => localStorage.getItem('free-mine-active-operation'))).toBeNull()
})

test('reload during connection loss preserves the operation and bounds retries', async ({ page }) => {
  await page.clock.install()
  const backend = await setup(page)
  let reads = 0
  let offline = false
  await page.route('**/api/operations/operation-1', async (route) => {
    reads++
    if (offline) await route.abort('connectionfailed')
    else await route.fulfill({ json: running })
  })
  await submitUsdt(page)
  await expect.poll(() => reads).toBe(1)
  offline = true
  await page.reload()
  await expect.poll(() => reads).toBeGreaterThanOrEqual(2)
  await page.clock.runFor(121_000)
  await expect(page.getByRole('button', { name: 'Проверить результат', exact: true })).toBeEnabled()
  const pausedReads = reads
  await page.clock.runFor(600_000)
  expect(reads).toBe(pausedReads)
  expect(backend.executions()).toBe(1)
  await expect(page.getByRole('button', { name: 'Рассчитать операцию' })).toBeDisabled()
  expect(await page.evaluate(() => localStorage.getItem('free-mine-active-operation'))).toBe('operation-1')
})

test('a missing result does not unlock an operation with an unknown outcome', async ({ page }) => {
  const backend = await setup(page)
  await page.route('**/api/operations/operation-1', (route) => route.fulfill({ status: 404, json: { message: 'Missing' } }))
  await submitUsdt(page)
  await expect(page.getByText('Её исход пока неизвестен.', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Проверить результат', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Рассчитать операцию' })).toBeDisabled()
  expect(backend.executions()).toBe(1)
  expect(await page.evaluate(() => localStorage.getItem('free-mine-active-operation'))).toBe('operation-1')
})

for (const failure of ['connection loss', 'incomplete JSON'] as const) {
test(`execute response ${failure} recovers the known operation without submitting again`, async ({ page }) => {
  await setup(page)
  let executions = 0
  let reads = 0
  await page.route('**/api/execute', async (route) => {
    executions++
    if (failure === 'connection loss') await route.abort('connectionfailed')
    else await route.fulfill({ status: 200, contentType: 'application/json', body: '{"id":' })
  })
  await page.route('**/api/operations/plan-1', async (route) => {
    reads++
    await route.fulfill({ json: {
      ...running, id: 'plan-1', status: 'succeeded', message: 'Средства размещены.',
    } })
  })
  await submitUsdt(page)
  await expect(page.getByText('Операция выполнена', { exact: true })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(executions).toBe(1)
  expect(reads).toBe(1)
  expect(await page.evaluate(() => localStorage.getItem('free-mine-active-operation'))).toBeNull()
})
}

test('a pending execution response waits for an explicit result check', async ({ page }) => {
  await page.clock.install()
  await setup(page)
  let executions = 0
  let reads = 0
  await page.route('**/api/execute', async (route) => {
    executions++
    await route.fulfill({ json: { ...running, status: 'pending' } })
  })
  await page.route('**/api/operations/operation-1', async (route) => {
    reads++
    await route.fulfill({ json: { ...running, status: 'pending' } })
  })
  await submitUsdt(page)
  const check = page.getByRole('button', { name: 'Проверить результат', exact: true })
  await expect(check).toBeEnabled()
  await page.clock.runFor(180_000)
  expect(reads).toBe(0)
  await check.click()
  await expect(check).toBeEnabled()
  expect(reads).toBe(1)
  expect(executions).toBe(1)
})
