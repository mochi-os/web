// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { answerMaximum, type HttpError } from './http'
import { fakeNetwork } from '../test/fake-network'

// The app runs in the shell's sandboxed iframe: window.parent is the shell,
// whose document is out of reach, and every message from it carries it as the
// source (see shell-bridge.test.ts).
let posted: Array<Record<string, unknown>>
// The ports each message to the shell transferred, by message.
let transferred: Map<Record<string, unknown>, unknown[]>

beforeEach(() => {
  posted = []
  transferred = new Map()
  // One object for the whole test: the bridge compares every message's source
  // with window.parent by identity.
  const parent = {
    postMessage: (message: unknown, _origin?: string, transfer?: unknown[]) => {
      posted.push(message as Record<string, unknown>)
      if (transfer)
        transferred.set(message as Record<string, unknown>, transfer)
    },
    get document(): never {
      throw new DOMException('Blocked', 'SecurityError')
    },
  }
  Object.defineProperty(window, 'parent', {
    configurable: true,
    get() {
      return parent
    },
  })
  window.history.replaceState({}, '', '/feeds/abc')
})

afterEach(() => {
  Object.defineProperty(window, 'parent', {
    configurable: true,
    get() {
      return window
    },
  })
  window.history.replaceState({}, '', '/')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetModules()
})

function fromParent(data: unknown) {
  const event = new MessageEvent('message', {
    data,
    origin: window.location.origin,
  })
  Object.defineProperty(event, 'source', {
    value: window.parent,
    configurable: true,
  })
  window.dispatchEvent(event)
}

function requests() {
  return posted.filter((message) => message.type === 'fetch')
}

function aborts() {
  return posted.filter((message) => message.type === 'fetch.abort')
}

function header(message: Record<string, unknown>, name: string) {
  const pairs = message.headers as Array<[string, string]>
  const pair = pairs.find(([key]) => key.toLowerCase() === name.toLowerCase())
  return pair ? pair[1] : undefined
}

function json(value: unknown): ArrayBuffer {
  return new TextEncoder().encode(JSON.stringify(value)).buffer as ArrayBuffer
}

// The shell's answer to the one request it was asked to carry.
async function answer(reply: Record<string, unknown>) {
  await vi.waitFor(() => expect(requests()).toHaveLength(1))
  fromParent({ type: 'fetch.result', id: requests()[0].id, ...reply })
}

// boot starts the app as the shell would: the init message, carrying the
// bridge and progress flags unless told otherwise, then the app's clients.
// The direct path is the browser's fetch() and XMLHttpRequest, replaced here
// by stand-ins that record the request and answer 'direct'.
async function boot(
  options: { bridge?: boolean; progress?: boolean; port?: boolean } = {}
) {
  const bridge = await import('./shell-bridge')
  const init = bridge.initShellBridge()
  fromParent({
    type: 'init',
    token: 'app-token',
    inShell: true,
    ...(options.bridge === false ? {} : { fetch: true }),
    ...(options.bridge === false || options.progress === false
      ? {}
      : { progress: true }),
    ...(options.port ? { port: true } : {}),
  })
  await init
  const { useAuthStore } = await import('../stores/auth-store')
  useAuthStore.setState({ token: 'app-token' })

  const direct = fakeNetwork(() => ({ body: 'direct' })).sent

  const { createAppClient } = await import('./create-app-client')
  const { apiClient } = await import('./api-client')
  return { client: createAppClient({ appName: 'feeds' }), apiClient, direct }
}

describe('requests through the shell', () => {
  it('sends an app request through the shell with its own headers', async () => {
    const { client, direct } = await boot()
    const result = client.get('list', { params: { page: 2 } })

    await answer({
      status: 200,
      statusText: 'OK',
      headers: [['content-type', 'application/json']],
      body: json({ data: { items: [1, 2] } }),
    })

    expect(await result).toEqual({ data: { items: [1, 2] } })
    const request = requests()[0]
    expect(request.url).toBe(`${window.location.origin}/feeds/list?page=2`)
    expect(request.method).toBe('GET')
    expect(header(request, 'Authorization')).toBe('Bearer app-token')
    // No body, no type, as a direct request sends it.
    expect(header(request, 'Content-Type')).toBeUndefined()
    expect(request.body).toBeUndefined()
    expect(direct).toHaveLength(0)
  })

  it("carries the core client's requests in this app too", async () => {
    const { apiClient, direct } = await boot()
    const result = apiClient.get('settings')

    await answer({ status: 200, headers: [], body: json({ data: 'core' }) })

    expect((await result).data).toEqual({ data: 'core' })
    const request = requests()[0]
    expect(request.url).toBe(`${window.location.origin}/feeds/settings`)
    expect(header(request, 'Authorization')).toBe('Bearer app-token')
    expect(direct).toHaveLength(0)
  })

  it('rejects a refusing status as a direct request does, with the response', async () => {
    const { client } = await boot()
    const result = client.get('missing')

    await answer({
      status: 404,
      statusText: 'Not Found',
      headers: [['content-type', 'application/json']],
      body: json({ error: 'not_found' }),
    })

    const error = (await result.catch((e: unknown) => e)) as HttpError
    expect(error.code).toBe('ERR_BAD_REQUEST')
    expect(error.response?.status).toBe(404)
    expect(error.response?.data).toEqual({ error: 'not_found' })
  })

  it('carries a JSON body with its type', async () => {
    const { client } = await boot()
    const result = client.post('save', { name: 'x' })

    await answer({ status: 200, headers: [], body: json({ ok: true }) })

    expect(await result).toEqual({ ok: true })
    const request = requests()[0]
    expect(request.method).toBe('POST')
    expect(request.body).toBe('{"name":"x"}')
    expect(header(request, 'Content-Type')).toBe('application/json')
  })

  it('carries a form as its entries, leaving the boundary to the browser', async () => {
    const { client } = await boot()
    const form = new FormData()
    form.append('title', 'Hello')
    form.append('file', new File(['bytes'], 'notes.txt'))
    const result = client.post('upload', form)

    await answer({ status: 200, headers: [], body: json({ ok: true }) })
    await result

    const request = requests()[0]
    const entries = (request.body as { form: Array<[string, unknown]> }).form
    expect(entries[0]).toEqual(['title', 'Hello'])
    expect(entries[1][0]).toBe('file')
    expect((entries[1][1] as File).name).toBe('notes.txt')
    expect(header(request, 'Content-Type')).toBeUndefined()
  })

  it('returns binary bodies as the response type asks', async () => {
    const { client } = await boot()
    const bytes = new Uint8Array([1, 2, 3]).buffer
    const result = client.request({ url: 'file', responseType: 'arraybuffer' })
    await answer({ status: 200, headers: [], body: bytes })
    expect(new Uint8Array((await result).data as ArrayBuffer)).toEqual(
      new Uint8Array([1, 2, 3])
    )
  })

  it('returns a blob typed from the response', async () => {
    const { client } = await boot()
    const result = client.request({ url: 'image', responseType: 'blob' })
    await answer({
      status: 200,
      headers: [['content-type', 'image/png']],
      body: new Uint8Array([9]).buffer,
    })
    const blob = (await result).data as Blob
    expect(blob.type).toBe('image/png')
    expect(blob.size).toBe(1)
  })

  // The shell answers a Blob, whose bytes the browser keeps, for a request
  // that asks for one; a shell that predates it still sends bytes (above).
  it('asks the shell for a Blob and takes the one it answers', async () => {
    const { client } = await boot()
    const result = client.request({ url: 'image', responseType: 'blob' })
    const sent = new Blob([new Uint8Array(3000)], { type: 'image/png' })
    await answer({
      status: 200,
      headers: [['content-type', 'image/png']],
      body: sent,
    })
    const blob = (await result).data as Blob
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.type).toBe('image/png')
    expect(blob.size).toBe(3000)
    expect(requests()[0].blob).toBe(true)
  })

  it('asks for no Blob where the request wants none', async () => {
    const { client } = await boot()
    const result = client.request({ url: 'file', responseType: 'arraybuffer' })
    await answer({ status: 200, headers: [], body: new ArrayBuffer(1) })
    await result
    expect(requests()[0]).not.toHaveProperty('blob')
  })

  // A refused download carries the server's reason, not a Blob no one reads.
  it("reads a failure's body as the server's reason whatever type was asked for", async () => {
    const { client } = await boot()
    const result = client
      .request({ url: 'export', responseType: 'blob' })
      .catch((e: unknown) => e)
    await answer({
      status: 403,
      headers: [['content-type', 'application/json']],
      body: new TextEncoder().encode(
        JSON.stringify({ error: 'access_denied', message: 'Access denied' })
      ).buffer,
    })
    const error = (await result) as { data?: unknown }
    expect(error.data).toEqual({
      error: 'access_denied',
      message: 'Access denied',
    })
  })
})

// The shell reads an answer whole before this page has it, and a JSON answer
// can carry what a peer relayed: the shell is told where a direct request
// would stop, and what reaches this page is held to the same maximum.
describe('a large answer through the shell', () => {
  const large = { code: 'ERR_RESPONSE_TOO_LARGE' }

  it('tells the shell where to stop reading', async () => {
    const { client } = await boot()
    const result = client.get('list', { maximum: 4096 })
    await answer({ status: 200, headers: [], body: json({ data: 1 }) })
    await result
    // A failure's is the smaller of the request's and a megabyte.
    expect(requests()[0].maximum).toEqual({ answer: 4096, refusal: 4096 })
  })

  it('tells it the default maximum for a request that names none', async () => {
    const { client } = await boot()
    const result = client.get('list')
    await answer({ status: 200, headers: [], body: json({ data: 1 }) })
    await result
    expect(requests()[0].maximum).toEqual({
      answer: answerMaximum,
      refusal: 1024 * 1024,
    })
  })

  // A Blob's success is held to no maximum, as on the direct path; its
  // failure is the server's account of a refusal, held as any failure is.
  it("tells it only a failure's maximum for a Blob", async () => {
    const { client } = await boot()
    const result = client.request({
      url: 'image',
      responseType: 'blob',
      maximum: 2,
    })
    await answer({ status: 200, headers: [], body: new Uint8Array(5).buffer })
    expect(((await result).data as Blob).size).toBe(5)
    expect(requests()[0].maximum).toEqual({ refusal: 2 })
  })

  it("refuses a Blob's failure body past a megabyte from such a shell", async () => {
    const { client } = await boot()
    const result = client
      .request({ url: 'export', responseType: 'blob' })
      .catch((e: unknown) => e)
    await answer({
      status: 500,
      headers: [],
      body: new Uint8Array(1024 * 1024 + 1).buffer,
    })
    expect(await result).toMatchObject(large)
  })

  it('fails as too large where the shell stopped reading', async () => {
    const { client } = await boot()
    const result = client.get('list').catch((e: unknown) => e)
    await answer({ large: answerMaximum })
    const error = (await result) as HttpError
    expect(error).toMatchObject(large)
    expect(error.response).toBeUndefined()
  })

  // A shell that predates the maximum reads the whole body and sends it.
  it('refuses an answer past its maximum from a shell that sent it whole', async () => {
    const { client } = await boot()
    const result = client.get('list', { maximum: 8 }).catch((e: unknown) => e)
    await answer({ status: 200, headers: [], body: json('x'.repeat(20)) })
    expect(await result).toMatchObject(large)
  })

  it('keeps one within its maximum from such a shell', async () => {
    const { client } = await boot()
    const result = client.get('list', { maximum: 8 })
    await answer({ status: 200, headers: [], body: json('ab') })
    expect(await result).toBe('ab')
  })

  it("refuses a failure's body past a megabyte from such a shell", async () => {
    const { client } = await boot()
    const result = client.get('list').catch((e: unknown) => e)
    await answer({
      status: 500,
      headers: [],
      body: new Uint8Array(1024 * 1024 + 1).buffer,
    })
    expect(await result).toMatchObject(large)
  })
})

describe('a GET carried for bytes the page uses', () => {
  it('reports the bytes received as the shell tells it, then answers', async () => {
    await boot()
    const { shellGet } = await import('./shell-fetch')
    const heard: number[] = []
    const reply = shellGet('/feeds/assets/model.glb', [], {
      progress: (received) => heard.push(received),
    })
    await vi.waitFor(() => expect(requests()).toHaveLength(1))
    const id = requests()[0].id
    expect(requests()[0].progress).toBe(true)
    fromParent({ type: 'fetch.progress', id, received: 1000 })
    fromParent({ type: 'fetch.progress', id: 'someone-else', received: 99 })
    fromParent({ type: 'fetch.progress', id, received: 3000 })
    fromParent({
      type: 'fetch.result',
      id,
      status: 200,
      headers: [],
      body: json({ ok: 1 }),
    })
    expect((await reply)?.status).toBe(200)
    expect(heard).toEqual([1000, 3000])
  })

  // The reports are what keep a slow download from being ended part-way.
  it('asks a shell that reports progress for it when nobody listens', async () => {
    await boot()
    const { shellGet } = await import('./shell-fetch')
    const reply = shellGet('/feeds/assets/photo.jpg', [])
    await vi.waitFor(() => expect(requests()).toHaveLength(1))
    fromParent({ type: 'fetch.progress', id: requests()[0].id, received: 10 })
    await answer({ status: 200, headers: [], body: json({}) })
    expect((await reply)?.status).toBe(200)
    expect(requests()[0].progress).toBe(true)
  })

  it('asks a shell that reports none for no progress', async () => {
    await boot({ progress: false })
    const { shellGet } = await import('./shell-fetch')
    const reply = shellGet('/feeds/assets/photo.jpg', [])
    await answer({ status: 200, headers: [], body: json({}) })
    await reply
    expect(posted.find((m) => m.type === 'fetch')?.progress).toBeUndefined()
  })

  it('carries nothing the browser would send to another path', async () => {
    await boot()
    const { shellGet } = await import('./shell-fetch')
    for (const url of [
      '/feeds/assets/../-/delete',
      '/feeds/assets/%2e%2e/-/delete',
      '/feeds/assets/..\\-\\delete',
    ]) {
      expect(await shellGet(url, [])).toBeNull()
    }
    expect(requests()).toHaveLength(0)
    // CONTROL: the same shell carries the path as written.
    const plain = shellGet('/feeds/assets/photo.jpg', [])
    await answer({ status: 200, headers: [], body: json({}) })
    expect((await plain)?.status).toBe(200)
  })

  it('leaves one that wants progress to the caller under a shell that reports none', async () => {
    await boot({ progress: false })
    const { shellGet } = await import('./shell-fetch')
    const reply = await shellGet('/feeds/assets/model.glb', [], {
      progress: () => {},
    })
    expect(reply).toBeNull()
    expect(requests()).toHaveLength(0)
    // CONTROL: the same shell still carries a GET that wants none.
    const plain = shellGet('/feeds/assets/model.glb', [])
    await answer({ status: 200, headers: [], body: json({}) })
    expect((await plain)?.status).toBe(200)
  })
})

describe('a carried GET the shell goes quiet on', () => {
  afterEach(() => vi.useRealTimers())

  // Whether a promise has settled, and with what, without waiting for it.
  function watch<T>(promise: Promise<T>) {
    const state: { settled: boolean; value?: T } = { settled: false }
    void promise.then((value) => {
      state.settled = true
      state.value = value
    })
    return state
  }

  it('gives up 15 s after its last report, ends it in the shell and answers null', async () => {
    await boot()
    const { shellGet } = await import('./shell-fetch')
    vi.useFakeTimers()
    const heard: number[] = []
    const reply = watch(
      shellGet('/feeds/assets/model.glb', [], {
        progress: (received) => heard.push(received),
      })
    )
    const id = requests()[0].id
    await vi.advanceTimersByTimeAsync(14999)
    expect(reply.settled).toBe(false)
    // CONTROL: a report renews the wait, so a moving download is never cut.
    fromParent({ type: 'fetch.progress', id, received: 500 })
    await vi.advanceTimersByTimeAsync(14999)
    expect(reply.settled).toBe(false)
    expect(aborts()).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(reply.settled).toBe(true)
    expect(reply.value).toBeNull()
    expect(aborts()).toEqual([{ type: 'fetch.abort', id }])
    // The shell's late answer and reports reach nobody.
    fromParent({ type: 'fetch.progress', id, received: 900 })
    fromParent({
      type: 'fetch.result',
      id,
      status: 200,
      headers: [],
      body: json({}),
    })
    expect(heard).toEqual([500])
  })

  // A caller that hears progress watches for movement itself: Air calls a
  // load that shows none for 20 s stalled, so it must hear null before then
  // to load the bytes on its own.
  it('answers one that hears progress null 15 s after asking with no report', async () => {
    await boot()
    const { shellGet } = await import('./shell-fetch')
    vi.useFakeTimers()
    const reply = watch(
      shellGet('/feeds/assets/model.glb', [], { progress: () => {} })
    )
    await vi.advanceTimersByTimeAsync(14999)
    expect(reply.settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(reply.value).toBeNull()
    expect(aborts()).toEqual([{ type: 'fetch.abort', id: requests()[0].id }])
  })

  // A response slow to start is not cut sooner for having been asked for
  // progress the caller does not hear.
  it("waits 60 s for a plain GET's first report", async () => {
    await boot()
    const { shellGet } = await import('./shell-fetch')
    vi.useFakeTimers()
    const reply = watch(shellGet('/feeds/assets/photo.jpg', []))
    expect(requests()[0].progress).toBe(true)
    await vi.advanceTimersByTimeAsync(59999)
    expect(reply.settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(reply.value).toBeNull()
    expect(aborts()).toEqual([{ type: 'fetch.abort', id: requests()[0].id }])
  })

  // A photo on a slow link outlasts 60 s, and is not ended while it moves.
  it('keeps a plain GET waiting while the shell reports its bytes', async () => {
    await boot()
    const { shellGet } = await import('./shell-fetch')
    vi.useFakeTimers()
    const reply = watch(shellGet('/feeds/assets/photo.jpg', []))
    const id = requests()[0].id
    await vi.advanceTimersByTimeAsync(50000)
    fromParent({ type: 'fetch.progress', id, received: 1000 })
    await vi.advanceTimersByTimeAsync(14999)
    fromParent({ type: 'fetch.progress', id, received: 2000 })
    await vi.advanceTimersByTimeAsync(14999)
    expect(reply.settled).toBe(false)
    expect(aborts()).toHaveLength(0)
    fromParent({
      type: 'fetch.result',
      id,
      status: 200,
      headers: [],
      body: json({}),
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(reply.value?.status).toBe(200)
  })

  // Once its bytes are coming, a download that stops is ended at the same
  // 15 s as one the caller watches.
  it('ends a plain GET 15 s after its last report', async () => {
    await boot()
    const { shellGet } = await import('./shell-fetch')
    vi.useFakeTimers()
    const reply = watch(shellGet('/feeds/assets/photo.jpg', []))
    const id = requests()[0].id
    await vi.advanceTimersByTimeAsync(1000)
    fromParent({ type: 'fetch.progress', id, received: 1000 })
    await vi.advanceTimersByTimeAsync(14999)
    expect(reply.settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(reply.value).toBeNull()
    expect(aborts()).toEqual([{ type: 'fetch.abort', id }])
  })

  it('gives one that hears only its answer 60 s', async () => {
    await boot({ progress: false })
    const { shellGet } = await import('./shell-fetch')
    vi.useFakeTimers()
    const reply = watch(shellGet('/feeds/assets/photo.jpg', []))
    await vi.advanceTimersByTimeAsync(59999)
    expect(reply.settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(reply.settled).toBe(true)
    expect(reply.value).toBeNull()
    expect(aborts()).toEqual([{ type: 'fetch.abort', id: requests()[0].id }])
  })

  it('does not end one the shell answered in time', async () => {
    await boot()
    const { shellGet } = await import('./shell-fetch')
    vi.useFakeTimers()
    const reply = watch(
      shellGet('/feeds/assets/model.glb', [], { progress: () => {} })
    )
    fromParent({
      type: 'fetch.result',
      id: requests()[0].id,
      status: 200,
      headers: [],
      body: json({}),
    })
    await vi.advanceTimersByTimeAsync(60000)
    expect(reply.value?.status).toBe(200)
    expect(aborts()).toHaveLength(0)
  })
})

describe('requests that go direct', () => {
  it('under a shell without the bridge', async () => {
    const { client, direct } = await boot({ bridge: false })
    expect(await client.get('list')).toBe('direct')
    expect(direct).toHaveLength(1)
    expect(requests()).toHaveLength(0)
  })

  it('when the request reports progress', async () => {
    const { client, direct } = await boot()
    await client.post('upload', 'x', { onUploadProgress: () => {} })
    await client.get('download', { onDownloadProgress: () => {} })
    expect(direct).toHaveLength(2)
    expect(requests()).toHaveLength(0)
  })

  // Market saves a listing this way as the page closes. Only the browser's own
  // keepalive request survives that; the shell's would die with the frame.
  it('when the request must outlive the page', async () => {
    const { client, direct } = await boot()
    await client.post('save', { name: 'x' }, { keepalive: true })
    expect(requests()).toHaveLength(0)
    expect(direct).toHaveLength(1)
    expect(direct[0]).toMatchObject({
      by: 'fetch',
      keepalive: true,
      credentials: 'omit',
    })
    expect(direct[0].headers.authorization).toBe('Bearer app-token')
  })

  it('outside this app, core routes included', async () => {
    const { apiClient, direct } = await boot()
    await apiClient.get('/people/abc/-/style')
    await apiClient.post('/_/identity')
    expect(direct).toHaveLength(2)
    expect(requests()).toHaveLength(0)
  })

  it('when the shell refuses, or will not follow a redirect on a read', async () => {
    const { client, direct } = await boot()
    const refused = client.get('one')
    await answer({ refused: true })
    expect(await refused).toBe('direct')

    posted.length = 0
    const redirected = client.get('two')
    await answer({ redirect: true })
    expect(await redirected).toBe('direct')
    expect(direct).toHaveLength(2)
  })

  it('but a write that met a redirect is not repeated', async () => {
    const { client, direct } = await boot()
    const result = client.post('save', { name: 'x' })
    await answer({ redirect: true })
    const error = (await result.catch((e: unknown) => e)) as HttpError
    expect(error.code).toBe('ERR_BAD_RESPONSE')
    expect(direct).toHaveLength(0)
  })
})

// The root app's page at / is named '' by its first segment, which matches no
// path, so it carried nothing and downloaded its whole bundle on every view.
// It is carried the paths core sends the root app, and nothing else.
describe('the root app’s page', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/')
  })

  it.each([['/-/icons'], ['/assets/index-abc.js'], ['/images/icon.svg']])(
    'sends %s through the shell',
    async (path) => {
      const { apiClient, direct } = await boot()
      const result = apiClient.get(path)
      await answer({ status: 200, headers: [], body: json({ data: 1 }) })
      expect((await result).data).toEqual({ data: 1 })
      expect(requests()[0].url).toBe(`${window.location.origin}${path}`)
      expect(header(requests()[0], 'Authorization')).toBe('Bearer app-token')
      expect(direct).toHaveLength(0)
    }
  )

  it.each([
    ['another app', '/feeds/-/list'],
    ['another app’s assets', '/feeds/assets/index.js'],
    ['an entity', '/1sfEACmTn/-/list'],
    ['a core route', '/_/identity'],
    ['the page', '/'],
    ['a root path without its slash', '/assets'],
    ['an encoded backslash', '/assets/x%5C..%5Cfeeds'],
    // Core keeps an encoded slash inside its segment, and a files route checks
    // the decoded path it names, so neither reaches another file.
    ['an encoded slash', '/assets/x%2F..%2F..%2Ffeeds'],
    ['an encoded slash in the first segment', '/assets%2Ffeeds/x'],
  ])('sends %s direct', async (_name, path) => {
    const { apiClient, direct } = await boot()
    await apiClient.get(path)
    expect(direct).toHaveLength(1)
    expect(requests()).toHaveLength(0)
  })

  // The client refuses these before the shell is asked: each would reach a
  // path other than the one written, or another server.
  it.each([
    ['traversal', '/assets/../feeds/-/list'],
    ['encoded traversal', '/assets/%2e%2e/feeds/-/list'],
    ['a double slash', '/-//feeds/-/list'],
    ['another origin', 'https://elsewhere.example/assets/index.js'],
  ])('sends %s nowhere', async (_name, path) => {
    const { apiClient, direct } = await boot()
    await expect(apiClient.get(path)).rejects.toThrow(Error)
    expect(direct).toHaveLength(0)
    expect(requests()).toHaveLength(0)
  })

  it('carries none of them for a page that is not at /', async () => {
    window.history.replaceState({}, '', '/feeds/abc')
    const { apiClient, direct } = await boot()
    await apiClient.get('/-/icons')
    await apiClient.get('/assets/index-abc.js')
    expect(direct).toHaveLength(2)
    expect(requests()).toHaveLength(0)
  })
})

describe('ending a carried request', () => {
  it('cancels through the shell when the caller aborts', async () => {
    const { client } = await boot()
    const controller = new AbortController()
    const result = client.get('slow', { signal: controller.signal })
    await vi.waitFor(() => expect(requests()).toHaveLength(1))

    controller.abort()
    const error = (await result.catch((e: unknown) => e)) as HttpError
    expect(error.code).toBe('ERR_CANCELED')
    expect(aborts()).toEqual([{ type: 'fetch.abort', id: requests()[0].id }])

    // The shell's late answer finds nobody waiting.
    fromParent({
      type: 'fetch.result',
      id: requests()[0].id,
      status: 200,
      headers: [],
      body: json({}),
    })
  })

  it('times out through the shell', async () => {
    const { client } = await boot()
    const result = client.get('slow', { timeout: 20 })
    const error = (await result.catch((e: unknown) => e)) as HttpError
    expect(error.code).toBe('ECONNABORTED')
    expect(aborts()).toHaveLength(1)
    expect(aborts()[0].id).toBe(requests()[0].id)
  })

  it('leaves no timer or listener behind once answered', async () => {
    const { client } = await boot()
    vi.useFakeTimers()
    try {
      const controller = new AbortController()
      const added = vi.spyOn(controller.signal, 'addEventListener')
      const removed = vi.spyOn(controller.signal, 'removeEventListener')
      const result = client.get('one', {
        signal: controller.signal,
        timeout: 1000,
      })
      await answer({ status: 200, headers: [], body: json('ok') })
      expect(await result).toBe('ok')
      expect(added).toHaveBeenCalled()
      expect(removed).toHaveBeenCalledTimes(added.mock.calls.length)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('draws request ids nobody can guess', async () => {
    const { client } = await boot()
    const first = client.get('one')
    const second = client.get('two')
    await vi.waitFor(() => expect(requests()).toHaveLength(2))
    const ids = requests().map((request) => request.id as string)
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{32}$/)
    expect(ids[0]).not.toBe(ids[1])

    // Answers to ids this page never drew - another page's, from before an
    // app navigated the frame here - settle nothing.
    for (const id of [1, 2, '1']) {
      fromParent({
        type: 'fetch.result',
        id,
        status: 200,
        headers: [],
        body: json('forged'),
      })
    }
    for (const [index, id] of ids.entries()) {
      fromParent({
        type: 'fetch.result',
        id,
        status: 200,
        headers: [],
        body: json(`real ${index}`),
      })
    }
    expect(await first).toBe('real 0')
    expect(await second).toBe('real 1')
  })

  it('reports a failed request as a network error', async () => {
    const { client } = await boot()
    const result = client.get('list')
    await answer({ failed: true })
    const error = (await result.catch((e: unknown) => e)) as HttpError
    expect(error.code).toBe('ERR_NETWORK')
    expect(error.response).toBeUndefined()
  })
})

describe('a page’s own channel to the shell', () => {
  // The shell's end of the channel the page sent it, and what has come on it.
  async function channel() {
    await vi.waitFor(() =>
      expect(posted.filter((m) => m.type === 'fetch.port')).toHaveLength(1)
    )
    const offer = posted.find((m) => m.type === 'fetch.port')!
    const port = transferred.get(offer)?.[0] as MessagePort
    const heard: Array<Record<string, unknown>> = []
    port.onmessage = (event) => heard.push(event.data)
    return { port, heard }
  }

  it('carries requests on it, answered on it, under a shell that takes one', async () => {
    const { client, direct } = await boot({ port: true })
    const first = client.get('list')
    const { port, heard } = await channel()
    await vi.waitFor(() => expect(heard).toHaveLength(1))
    expect(heard[0]).toMatchObject({ type: 'fetch', method: 'GET' })
    expect(requests()).toEqual([])

    // An answer to the frame's window, as a page that took this one's place
    // would see posted, settles nothing: only the channel's does.
    fromParent({
      type: 'fetch.result',
      id: heard[0].id,
      status: 200,
      headers: [],
      body: json('through the window'),
    })
    port.postMessage({
      type: 'fetch.result',
      id: heard[0].id,
      status: 200,
      headers: [['content-type', 'application/json']],
      body: json({ data: 'on the channel' }),
    })
    expect(await first).toEqual({ data: 'on the channel' })

    // One channel for the page, however many requests it carries.
    const second = client.get('other')
    await vi.waitFor(() => expect(heard).toHaveLength(2))
    port.postMessage({
      type: 'fetch.result',
      id: heard[1].id,
      status: 200,
      headers: [],
      body: json('second'),
    })
    expect(await second).toBe('second')
    expect(posted.filter((m) => m.type === 'fetch.port')).toHaveLength(1)
    expect(direct).toHaveLength(0)
  })

  it('ends a carried request on it', async () => {
    const { client } = await boot({ port: true })
    const controller = new AbortController()
    const result = client.get('list', { signal: controller.signal })
    const { heard } = await channel()
    await vi.waitFor(() => expect(heard).toHaveLength(1))
    controller.abort()
    await result.catch(() => undefined)
    await vi.waitFor(() => expect(heard).toHaveLength(2))
    expect(heard[1]).toEqual({ type: 'fetch.abort', id: heard[0].id })
    expect(aborts()).toEqual([])
  })

  it('is not made under a shell that takes none', async () => {
    const { client } = await boot()
    const result = client.get('list')
    await answer({ status: 200, headers: [], body: json('window') })
    expect(await result).toBe('window')
    expect(posted.filter((m) => m.type === 'fetch.port')).toEqual([])
  })
})
