// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// A request client: defaults merged into every request, a prepare step (base
// URL, token, cookies), then handlers for every response and failure (HTML
// guard, toasts, 401 logout). Everything that fails on the way out, prepare
// and body encoding included, reaches the failure handler; a failure the
// success handler raises does not.

import {
  buildFullPath,
  httpErrors,
  mergeHeaders,
  Unanswered,
  prepareBody,
  rewritesPath,
  type HttpRequestConfig,
  type HttpResponse,
  type TransferProgress,
} from './http'
import { Refusal } from './request-path'
import { shellAdapter } from './shell-fetch'

/**
 * Throws, before anything is sent, when the browser would send the request to
 * a path other than the one its baseURL and url join to: an id holding `../`
 * or `..\` would otherwise move it to another action of the same app. Every
 * client's requests pass here.
 */
function checkPath(config: HttpRequestConfig) {
  const url = buildFullPath(config.baseURL, config.url)
  if (rewritesPath(url)) {
    // The path only: a query can carry a token.
    const path = url.split(/[?#]/)[0]
    throw new Refusal(
      // eslint-disable-next-line lingui/no-unlocalized-strings -- for developers; normalizeError shows the caller's words
      `Request not sent: ${path} resolves to another path`
    )
  }
}

// A body up to this many bytes, or characters of text, is sent at once, and
// its limits are counted from the moment of sending; a larger one has its
// upload watched.
const WATCHED = 64 * 1024

/**
 * Whether a prepared body is large enough that its sending is watched: a
 * request whose limits counted from the moment of sending would end an
 * upload still moving, whether or not its caller asked to hear the progress.
 */
function uploading(data: unknown): boolean {
  if (data === undefined || data === null) return false
  if (data instanceof Blob) return data.size > WATCHED
  if (data instanceof ArrayBuffer || ArrayBuffer.isView(data))
    return data.byteLength > WATCHED
  if (typeof data === 'string') return data.length > WATCHED
  if (data instanceof FormData) {
    let size = 0
    for (const [, value] of data.entries()) {
      size += typeof value === 'string' ? value.length : value.size
      if (size > WATCHED) return true
    }
  }
  return false
}

/**
 * Sends the request, failing it as a dropped connection when config.idle
 * passes with no progress on its upload, or config.answer passes after the
 * body was sent with no answer. Each upload report starts the idle wait
 * again, and the one that says the whole body has been handed to the
 * connection ends it: what follows is the server's work, timed only by
 * answer, which a caller sets only where sending the request again finds the
 * work done rather than doing it twice. The upload is watched where the
 * caller listens for its progress or the body is large enough to take time
 * to send; a small body is taken as sent at once. The request is ended
 * through its signal, which every way of sending (fetch, XMLHttpRequest, the
 * shell's carrier) already honours.
 */
async function watched(config: HttpRequestConfig): Promise<HttpResponse> {
  const { idle, answer } = config
  const listener = config.onUploadProgress
  const watching = !!listener || uploading(config.data)
  if (!(idle && watching) && !answer) return shellAdapter(config)
  const controller = new AbortController()
  const given = config.signal
  const cancel = () => controller.abort()
  if (given?.aborted) controller.abort()
  else given?.addEventListener('abort', cancel)
  let stalled: Error | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = (milliseconds: number, why: Error) => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      stalled = why
      controller.abort()
    }, milliseconds)
  }
  const upload = () =>
    idle &&
    limit(
      idle,
      // For developers: normalizeError shows the connection message.
      new Error(`The upload made no progress for ${idle}ms`)
    )
  const reply = () => {
    clearTimeout(timer)
    if (answer)
      limit(
        answer,
        // eslint-disable-next-line lingui/no-unlocalized-strings -- for developers; normalizeError shows the connection message
        new Unanswered(`No answer came within ${answer}ms`)
      )
  }
  // A request with no upload to watch is sent at once.
  let sent = !watching
  const sending = (event: TransferProgress) => {
    if (!sent) {
      // Sent, or of a size never known, so that it never will be: either
      // way what follows is the server's work.
      if (event.total === undefined || event.loaded >= event.total) {
        sent = true
        reply()
      } else upload()
    }
    listener?.(event)
  }
  if (sent) reply()
  else upload()
  try {
    return await shellAdapter({
      ...config,
      signal: controller.signal,
      // Watching needs the upload's reports, so a watched request goes by
      // XMLHttpRequest whether or not its caller listens.
      onUploadProgress: watching ? sending : undefined,
    })
  } catch (error) {
    if (!stalled) throw error
    throw httpErrors.network(config, stalled)
  } finally {
    clearTimeout(timer)
    given?.removeEventListener('abort', cancel)
  }
}

export interface ResponseHandlers {
  success: <T>(response: HttpResponse<T>) => HttpResponse<T>
  failure: (error: unknown) => Promise<never>
}

interface HttpClientOptions {
  defaults?: Omit<HttpRequestConfig, 'url' | 'data'>
  prepare?: (config: HttpRequestConfig) => HttpRequestConfig
  handlers?: ResponseHandlers
}

/** Per-request options of a method call, beside its URL and body. */
export type HttpMethodConfig<TBody = unknown> = Omit<
  HttpRequestConfig<TBody>,
  'url' | 'method' | 'data'
>

export interface HttpClient {
  request: <T = unknown>(config: HttpRequestConfig) => Promise<HttpResponse<T>>
  get: <T = unknown>(
    url: string,
    config?: Omit<HttpRequestConfig, 'url' | 'method'>
  ) => Promise<HttpResponse<T>>
  delete: <T = unknown>(
    url: string,
    config?: Omit<HttpRequestConfig, 'url' | 'method'>
  ) => Promise<HttpResponse<T>>
  post: <T = unknown, TBody = unknown>(
    url: string,
    data?: TBody,
    config?: HttpMethodConfig<TBody>
  ) => Promise<HttpResponse<T>>
  put: <T = unknown, TBody = unknown>(
    url: string,
    data?: TBody,
    config?: HttpMethodConfig<TBody>
  ) => Promise<HttpResponse<T>>
  patch: <T = unknown, TBody = unknown>(
    url: string,
    data?: TBody,
    config?: HttpMethodConfig<TBody>
  ) => Promise<HttpResponse<T>>
}

// A key passed as undefined leaves the default in place, as Axios did. A
// wrapper that forwards `timeout: options.timeout` must not wipe out the
// client's own timeout when the caller sets none.
function withoutUndefined<T extends object>(config: T): T {
  return Object.fromEntries(
    Object.entries(config).filter(([, value]) => value !== undefined)
  ) as T
}

export function createHttpClient({
  defaults = {},
  prepare,
  handlers,
}: HttpClientOptions = {}): HttpClient {
  async function request<T>(
    config: HttpRequestConfig
  ): Promise<HttpResponse<T>> {
    let merged: HttpRequestConfig = {
      ...defaults,
      ...withoutUndefined(config),
      method: (config.method ?? defaults.method ?? 'GET').toUpperCase(),
      headers: mergeHeaders(defaults.headers, config.headers),
    }
    let response: HttpResponse
    try {
      if (prepare) merged = prepare(merged)
      checkPath(merged)
      response = await watched(prepareBody(merged))
    } catch (error) {
      if (handlers) return handlers.failure(error)
      throw error
    }
    const typed = response as HttpResponse<T>
    return handlers ? handlers.success(typed) : typed
  }

  const withoutBody =
    (method: string) =>
    <T>(url: string, config?: Omit<HttpRequestConfig, 'url' | 'method'>) =>
      request<T>({ ...config, method, url })

  const withBody =
    (method: string) =>
    <T, TBody>(url: string, data?: TBody, config?: HttpMethodConfig<TBody>) =>
      request<T>({ ...config, method, url, data })

  return {
    request,
    get: withoutBody('GET'),
    delete: withoutBody('DELETE'),
    post: withBody('POST'),
    put: withBody('PUT'),
    patch: withBody('PATCH'),
  }
}
