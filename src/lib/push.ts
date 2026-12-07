// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Push notification utilities

const SW_PATH = '/sw.js'

export async function isSupported(): Promise<boolean> {
  return 'serviceWorker' in navigator && 'PushManager' in window
}

export function getPermission(): NotificationPermission {
  return 'Notification' in window ? Notification.permission : 'denied'
}

export async function requestPermission(): Promise<NotificationPermission> {
  if (!('Notification' in window)) return 'denied'
  return Notification.requestPermission()
}

export async function subscribe(
  vapidPublicKey: string
): Promise<PushSubscription | null> {
  if (!(await isSupported())) return null

  try {
    const registration = await navigator.serviceWorker.register(SW_PATH)
    await navigator.serviceWorker.ready

    const key = urlBase64ToUint8Array(vapidPublicKey)
    let subscription = await registration.pushManager.getSubscription()
    // A subscription made against another of the server's keys (made again,
    // or the account came from another server) is refused by its push service,
    // and the server removes its account: registering it again would only be
    // removed again.
    if (
      subscription &&
      !sameKey(subscription.options?.applicationServerKey, key)
    ) {
      await subscription.unsubscribe()
      subscription = null
    }
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      })
    }
    return subscription
  } catch {
    return null
  }
}

// sameKey compares a subscription's key with the server's. A browser that does
// not report the key keeps its subscription, since no mismatch can be told.
function sameKey(
  current: ArrayBuffer | null | undefined,
  key: ArrayBuffer
): boolean {
  if (!current) return true
  const a = new Uint8Array(current)
  const b = new Uint8Array(key)
  return a.length === b.length && a.every((byte, i) => byte === b[i])
}

// There is deliberately no unsubscribe() here: the account row has to go too or
// the server keeps pushing to a dead endpoint, and that is the shell's account
// API. Apps reach it through usePush().

export function getSubscriptionData(sub: PushSubscription) {
  const json = sub.toJSON()
  return {
    endpoint: sub.endpoint,
    auth: json.keys?.auth || '',
    p256dh: json.keys?.p256dh || '',
  }
}

// Detect browser name from user agent. Edge and Opera are built on Chrome and
// name it in their user agents too, so they are tested first.
export function getBrowserName(): string {
  const ua = navigator.userAgent
  if (ua.includes('Firefox')) return 'Firefox'
  if (ua.includes('Edg/')) return 'Edge'
  if (ua.includes('Opera') || ua.includes('OPR/')) return 'Opera'
  if (ua.includes('Chrome')) return 'Chrome'
  if (ua.includes('Safari')) return 'Safari'
  return 'Browser'
}

function urlBase64ToUint8Array(base64: string): ArrayBuffer {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(b64)
  const arr = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i)
  return arr.buffer
}
