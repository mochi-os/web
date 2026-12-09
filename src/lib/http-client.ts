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
  prepareBody,
  rewritesPath,
  type HttpRequestConfig,
  type HttpResponse,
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

/**
 * Sends the request, failing it as a dropped connection once config.idle has
 * passed with nothing heard of it. Each report of progress starts the wait
 * again. The request is ended through its signal, which every way of sending
 * (fetch, XMLHttpRequest, the shell's carrier) already honours.
 */
async function watched(config: HttpRequestConfig): Promise<HttpResponse> {
  const idle = config.idle
  if (!idle) return shellAdapter(config)
  const controller = new AbortController()
  const given = config.signal
  const cancel = () => controller.abort()
  if (given?.aborted) controller.abort()
  else given?.addEventListener('abort', cancel)
  let stalled = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const wait = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      stalled = true
      controller.abort()
    }, idle)
  }
  const heard = <E>(listener?: (event: E) => void) =>
    listener &&
    ((event: E) => {
      wait()
      listener(event)
    })
  wait()
  try {
    return await shellAdapter({
      ...config,
      signal: controller.signal,
      onUploadProgress: heard(config.onUploadProgress),
      onDownloadProgress: heard(config.onDownloadProgress),
    })
  } catch (error) {
    if (!stalled) throw error
    throw httpErrors.network(
      config,
      // For developers: normalizeError shows the connection message.
      new Error(`Nothing heard of the request for ${idle}ms`)
    )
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
