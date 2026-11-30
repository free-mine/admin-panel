import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('gets a session once and sends it only as a same-origin header', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ token: 'local-session' }))
    .mockResolvedValueOnce(Response.json({ id: 'preview' }))
    .mockResolvedValueOnce(Response.json({ id: 'operation' }))
  vi.stubGlobal('fetch', fetch)
  const { api } = await import('./api')
  await api.preview({ kind: 'aave-supply', asset: 'WAVAX', amount: 'all' })
  await api.execute('preview')
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(fetch.mock.calls[1][0]).toBe('/api/preview')
  expect(fetch.mock.calls[2][1]).toMatchObject({
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'x-admin-token': 'local-session' },
    body: '{"previewId":"preview"}',
  })
})

it('never automatically retries a financial action after a session failure', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ token: 'old' }))
    .mockResolvedValueOnce(
      Response.json({ message: 'Сеанс истёк.' }, { status: 403 }),
    )
    .mockResolvedValueOnce(Response.json({ token: 'new' }))
    .mockResolvedValueOnce(Response.json({ id: 'preview' }))
  vi.stubGlobal('fetch', fetch)
  const { api } = await import('./api')
  await expect(api.execute('preview')).rejects.toThrow('Сеанс истёк.')
  expect(fetch).toHaveBeenCalledTimes(2)
  await api.preview({ kind: 'entry-price', price: '1.04' })
  expect(fetch.mock.calls[3][1].headers['x-admin-token']).toBe('new')
})

it('turns network failures into a useful message and escapes operation IDs', async () => {
  const fetch = vi
    .fn()
    .mockRejectedValue(new Error('ECONNREFUSED secret internal url'))
  vi.stubGlobal('fetch', fetch)
  const { api } = await import('./api')
  await expect(api.operation('a/b')).rejects.toThrow(
    'Не удалось связаться с сервером.',
  )
  expect(fetch.mock.calls[0][0]).toBe('/api/operations/a%2Fb')
})
