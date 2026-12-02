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
    .mockResolvedValueOnce(Response.json({ id: 'operation', status: 'running' }))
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

it('allows a status request to be cancelled without retrying it', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ id: 'operation' }))
  vi.stubGlobal('fetch', fetch)
  const { api } = await import('./api')
  const controller = new AbortController()
  await api.operation('operation', controller.signal)
  const signal = fetch.mock.calls[0][1].signal as AbortSignal
  expect(signal.aborted).toBe(false)
  controller.abort()
  expect(signal.aborted).toBe(true)
  expect(fetch).toHaveBeenCalledOnce()
})

it('distinguishes a lost execution response from a failed session request', async () => {
  const fetch = vi.fn()
    .mockRejectedValueOnce(new Error('session offline'))
    .mockResolvedValueOnce(Response.json({ token: 'session' }))
    .mockRejectedValueOnce(new Error('execution response lost'))
  vi.stubGlobal('fetch', fetch)
  const { api } = await import('./api')
  await expect(api.execute('preview')).rejects.toMatchObject({ outcomeUnknown: false })
  await expect(api.execute('preview')).rejects.toMatchObject({ outcomeUnknown: true })
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(fetch.mock.calls.filter(([path]) => path === '/api/execute')).toHaveLength(1)
})

it.each(['not-json', 'null', '{"id":"preview"}', '{"status":"running"}'])(
  'marks an incomplete successful execution response as unknown: %s',
  async (body) => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ token: 'session' }))
      .mockResolvedValueOnce(new Response(body, { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    const { api } = await import('./api')
    await expect(api.execute('preview')).rejects.toMatchObject({ outcomeUnknown: true })
    expect(fetch).toHaveBeenCalledTimes(2)
  },
)
