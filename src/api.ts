import type { Action, FundState, Operation, Preview } from './types'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

let session: Promise<string> | undefined
async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      signal: AbortSignal.timeout(35_000),
      credentials: 'same-origin',
    })
  } catch {
    throw new ApiError(
      'Не удалось связаться с сервером. Попробуйте ещё раз.',
      0,
    )
  }
  const data: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message =
      data &&
      typeof data === 'object' &&
      'message' in data &&
      typeof data.message === 'string'
        ? data.message
        : 'Не удалось выполнить запрос. Попробуйте ещё раз.'
    throw new ApiError(message, response.status)
  }
  return data as T
}

async function post<T>(path: string, body: unknown): Promise<T> {
  session ??= request<{ token: string }>('/session')
    .then((value) => value.token)
    .catch((error) => {
      session = undefined
      throw error
    })
  const token = await session
  try {
    return await request<T>(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': token },
      body: JSON.stringify(body),
    })
  } catch (error) {
    // A restarted server invalidates the session. Do not replay a financial action.
    if (error instanceof ApiError && error.status === 403) session = undefined
    throw error
  }
}

export const api = {
  state: () => request<FundState>('/state'),
  preview: (action: Action) => post<Preview>('/preview', action),
  execute: (previewId: string) => post<Operation>('/execute', { previewId }),
  operation: (id: string) =>
    request<Operation>(`/operations/${encodeURIComponent(id)}`),
}
