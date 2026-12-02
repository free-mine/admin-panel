import { expect, test } from '@playwright/test'
import type { FundState, Operation } from '../../src/types'

test('USDT deposit and withdrawal complete through the browser, real API and local contracts', async ({ page }) => {
  let executions = 0
  let polls = 0
  const completed = new Map<string, Operation>()
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/execute') executions++
    if (new URL(request.url()).pathname.startsWith('/api/operations/')) polls++
  })
  page.on('response', async response => {
    if (new URL(response.url()).pathname.startsWith('/api/operations/') && response.ok()) {
      const operation = await response.json() as Operation
      if (operation.status === 'succeeded') completed.set(operation.id, operation)
    }
  })
  await page.goto('/')
  await expect(page.getByText('Управление доступно', { exact: true })).toBeVisible({ timeout: 45_000 })
  const before = await (await page.request.get('/api/state')).json() as FundState
  const usdtBefore = before.assets.find(asset => asset.symbol === 'USDT')!
  await page.getByLabel('Актив', { exact: true }).selectOption('USDT')
  await page.getByRole('textbox', { name: 'Количество', exact: true }).fill('1')
  await page.getByRole('button', { name: 'Рассчитать операцию' }).click()
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Подтвердить и выполнить' }).click()
  await expect(page.getByText('Операция выполнена', { exact: true })).toBeVisible({ timeout: 120_000 })
  await expect(page.getByRole('button', { name: 'Рассчитать операцию' })).toBeEnabled({ timeout: 30_000 })
  const deposited = await (await page.request.get('/api/state')).json() as FundState
  const usdtDeposited = deposited.assets.find(asset => asset.symbol === 'USDT')!
  expect(Number(usdtDeposited.balance)).toBeCloseTo(Number(usdtBefore.balance) - 1, 6)
  // Aave's scaled aToken balance can round by one smallest USDT unit.
  expect(Number(usdtDeposited.supplied)).toBeGreaterThanOrEqual(Number(usdtBefore.supplied) + 1 - 0.000002)
  expect(deposited.busy).toBe(false)
  expect(executions).toBe(1)
  const stoppedAt = polls
  await page.waitForTimeout(4_000)
  expect(polls).toBe(stoppedAt)
  expect(completed.size).toBe(1)
  expect([...completed.values()][0].transactions!.length).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Скрыть результат' }).click()
  await page.getByRole('button', { name: 'Вывести из AAVE', exact: true }).click()
  await page.getByRole('button', { name: 'Всё', exact: true }).click()
  await page.getByRole('button', { name: 'Рассчитать операцию' }).click()
  await page.getByRole('button', { name: 'Подтвердить и выполнить' }).click()
  await expect(page.getByText('Операция выполнена', { exact: true })).toBeVisible({ timeout: 120_000 })
  await expect(page.getByRole('button', { name: 'Обновить', exact: true })).toBeEnabled({ timeout: 30_000 })
  const withdrawn = await (await page.request.get('/api/state')).json() as FundState
  const usdtWithdrawn = withdrawn.assets.find(asset => asset.symbol === 'USDT')!
  expect(Number(usdtWithdrawn.supplied)).toBe(0)
  expect(Number(usdtWithdrawn.balance)).toBeGreaterThan(Number(usdtDeposited.balance))
  expect(withdrawn.busy).toBe(false)
  expect(executions).toBe(2)
})
