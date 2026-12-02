// Test-only server. The fixture verifies Hardhat metadata before any write and never loads .env.
import assert from 'node:assert/strict'
import { createForkFixture } from '../../admin-server/scripts/fork-fixture.mjs'
import { buildServer } from '../../admin-server/dist/http.js'

const fixture = await createForkFixture()
try {
  if ((await fixture.service.getSnapshot(true)).balances.get('USDT') < 2_000_000n) {
    const preview = await fixture.service.preview({ kind: 'swap', from: 'WAVAX', to: 'USDT', amount: '1' })
    let operation = await fixture.service.execute(preview.id)
    const deadline = Date.now() + 120_000
    while (['running', 'pending'].includes(operation.status) && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 100))
      operation = await fixture.service.operation(operation.id)
    }
    assert.equal(operation.status, 'succeeded', operation.message)
  }
  const app = buildServer(fixture.service)
  await app.listen({ host: '127.0.0.1', port: 3000 })
  let closing = false
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => {
    if (closing) return
    closing = true
    await app.close()
    await fixture.close()
    process.exit(0)
  })
} catch (error) { await fixture.close(); throw error }
