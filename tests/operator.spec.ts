import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { Action, FundState } from '../src/types'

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
      }
    } else if (path === '/api/operations/operation-1')
      body = {
        id: 'operation-1',
        status: failed ? 'failed' : 'succeeded',
        message: failed
          ? 'Цена изменилась. Средства остались в фонде.'
          : 'Средства размещены.',
        gasSpent: '0.00123456',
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

test('one confirmation executes and displays actual gas with no approval prompts', async ({
  page,
}) => {
  const backend = await setup(page)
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
    asset: 'WAVAX',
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
