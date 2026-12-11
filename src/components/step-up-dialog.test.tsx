// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { StepUpDialog, type StepUpClient } from './step-up-dialog'

i18n.load('en', {})
i18n.activate('en')

// The OAuth factor polls for up to two minutes: the sandboxed iframe's
// window.open returns null, so the client cannot see the popup close and keeps
// asking the server for the proof. Dismissing the dialog does not stop it.
function deferredClient(): {
  client: StepUpClient
  resolve: (token: string) => void
} {
  let release: (token: string) => void = () => {}
  const pending = new Promise<{ token: string }>((r) => {
    release = (token: string) => r({ token })
  })
  return {
    client: {
      methods: async () => ['oauth'],
      send: async () => {},
      verifyEmail: async () => ({ token: '' }),
      verifyTotp: async () => ({ token: '' }),
      passkeyBegin: async () => ({ ceremony: '', options: {} }),
      passkeyFinish: async () => ({ token: '' }),
      oauthProviders: async () => ['github'],
      oauthVerify: () => pending,
    } as StepUpClient,
    resolve: (token: string) => release(token),
  }
}

function view(ui: React.ReactNode) {
  return render(<I18nProvider i18n={i18n}>{ui}</I18nProvider>)
}

afterEach(() => vi.restoreAllMocks())

describe('StepUpDialog abandoned OAuth ceremony', () => {
  it('does not verify when the proof arrives after dismissal', async () => {
    const { client, resolve } = deferredClient()
    const onVerified = vi.fn()

    const { rerender } = view(
      <StepUpDialog
        open
        onOpenChange={() => {}}
        title='Confirm'
        client={client}
        onVerified={onVerified}
      />
    )

    const button = await screen.findByRole('button', { name: /github/i })
    fireEvent.click(button)

    // The user gives up and closes the dialog while the popup is still open.
    rerender(
      <I18nProvider i18n={i18n}>
        <StepUpDialog
          open={false}
          onOpenChange={() => {}}
          title='Confirm'
          client={client}
          onVerified={onVerified}
        />
      </I18nProvider>
    )

    // The ceremony completes anyway - the popup was never cancelled.
    resolve('late-proof')
    await new Promise((r) => setTimeout(r, 0))

    // Whatever action the caller had pending must NOT run: by now it may be a
    // different one, requested after this dialog was dismissed.
    expect(onVerified).not.toHaveBeenCalled()
  })

  it('verifies when the proof arrives while the dialog is still open', async () => {
    // Companion: without it, "not called" would pass just as well against a
    // dialog whose OAuth button never worked at all.
    const { client, resolve } = deferredClient()
    const onVerified = vi.fn()

    view(
      <StepUpDialog
        open
        onOpenChange={() => {}}
        title='Confirm'
        client={client}
        onVerified={onVerified}
      />
    )

    const button = await screen.findByRole('button', { name: /github/i })
    fireEvent.click(button)

    resolve('good-proof')
    await waitFor(() => expect(onVerified).toHaveBeenCalledWith('good-proof'))
  })
})

// A client whose OAuth verify never finishes on its own, recording the signal
// the dialog hands it.
function waitingClient(): { client: StepUpClient; signals: AbortSignal[] } {
  const signals: AbortSignal[] = []
  return {
    signals,
    client: {
      methods: async () => ['oauth'],
      send: async () => {},
      verifyEmail: async () => ({ token: '' }),
      verifyTotp: async () => ({ token: '' }),
      passkeyBegin: async () => ({ ceremony: '', options: {} }),
      passkeyFinish: async () => ({ token: '' }),
      oauthProviders: async () => ['github'],
      oauthVerify: (_provider, signal) => {
        signals.push(signal)
        return new Promise(() => {})
      },
    } as StepUpClient,
  }
}

describe('StepUpDialog OAuth wait', () => {
  it('stops the wait when the dialog is dismissed', async () => {
    const { client, signals } = waitingClient()
    const { rerender } = view(
      <StepUpDialog
        open
        onOpenChange={() => {}}
        title='Confirm'
        client={client}
        onVerified={vi.fn()}
      />
    )
    fireEvent.click(await screen.findByRole('button', { name: /github/i }))
    await waitFor(() => expect(signals).toHaveLength(1))
    expect(signals[0].aborted).toBe(false)

    rerender(
      <I18nProvider i18n={i18n}>
        <StepUpDialog
          open={false}
          onOpenChange={() => {}}
          title='Confirm'
          client={client}
          onVerified={vi.fn()}
        />
      </I18nProvider>
    )
    // The client polls until this signal aborts: two minutes of requests
    // otherwise, for a ceremony nobody is waiting on.
    expect(signals[0].aborted).toBe(true)
  })

  it('stops the wait when the dialog is unmounted', async () => {
    const { client, signals } = waitingClient()
    const { unmount } = view(
      <StepUpDialog
        open
        onOpenChange={() => {}}
        title='Confirm'
        client={client}
        onVerified={vi.fn()}
      />
    )
    fireEvent.click(await screen.findByRole('button', { name: /github/i }))
    await waitFor(() => expect(signals).toHaveLength(1))
    unmount()
    expect(signals[0].aborted).toBe(true)
  })

  it('keeps Cancel available while waiting for the popup', async () => {
    const { client } = waitingClient()
    const onOpenChange = vi.fn()
    view(
      <StepUpDialog
        open
        onOpenChange={onOpenChange}
        title='Confirm'
        client={client}
        onVerified={vi.fn()}
      />
    )
    fireEvent.click(await screen.findByRole('button', { name: /github/i }))
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    expect(cancel).not.toBeDisabled()
    fireEvent.click(cancel)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

describe('StepUpDialog automatic code email', () => {
  function emailClient(send: () => Promise<void>): StepUpClient {
    return {
      methods: async () => ['email'],
      send,
      verifyEmail: async () => ({ token: '' }),
      verifyTotp: async () => ({ token: '' }),
      passkeyBegin: async () => ({ ceremony: '', options: {} }),
      passkeyFinish: async () => ({ token: '' }),
      oauthProviders: async () => [],
      oauthVerify: async () => ({ token: '' }),
    } as StepUpClient
  }

  function show(client: StepUpClient) {
    view(
      <StepUpDialog
        open
        onOpenChange={() => {}}
        title='Confirm'
        client={client}
        onVerified={() => {}}
      />
    )
  }

  it('shows the code field once the email has gone', async () => {
    show(emailClient(async () => {}))
    expect(await screen.findByLabelText('Email code')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send email' })).toBeNull()
  })

  it('says why when the email could not be sent, and offers to send it', async () => {
    show(
      emailClient(() =>
        Promise.reject({
          response: {
            data: { error: 'limit', message: 'Too many codes; wait a minute' },
          },
        })
      )
    )
    expect(
      await screen.findByText('Too many codes; wait a minute')
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send email' })).toBeEnabled()
    expect(screen.queryByLabelText('Email code')).toBeNull()
  })

  it('falls back to its own words when the server gave none', async () => {
    show(emailClient(() => Promise.reject({})))
    expect(
      await screen.findByText("Couldn't send the code. Please try again.")
    ).toBeInTheDocument()
    expect(screen.queryByLabelText('Email code')).toBeNull()
  })
})

// Typing with an input method, Enter confirms the candidate it offers; the
// code is sent on the Enter after.
describe('StepUpDialog code fields', () => {
  for (const [label, factor] of [
    ['Email code', 'verifyEmail'],
    ['Authenticator code', 'verifyTotp'],
  ] as const) {
    it(`leaves an Enter in the ${label} field that confirms an input method candidate to it`, async () => {
      const verify = vi.fn(async () => ({ token: 'proof' }))
      const client = {
        methods: async () => ['email', 'totp'],
        send: async () => {},
        verifyEmail: async () => ({ token: '' }),
        verifyTotp: async () => ({ token: '' }),
        passkeyBegin: async () => ({ ceremony: '', options: {} }),
        passkeyFinish: async () => ({ token: '' }),
        oauthProviders: async () => [],
        oauthVerify: async () => ({ token: '' }),
        [factor]: verify,
      } as StepUpClient
      view(
        <StepUpDialog
          open
          onOpenChange={() => {}}
          title='Confirm'
          client={client}
          onVerified={() => {}}
        />
      )
      const field = await screen.findByLabelText(label)
      fireEvent.change(field, { target: { value: '123456' } })
      fireEvent.keyDown(field, { key: 'Enter', isComposing: true })
      fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 })
      expect(verify).not.toHaveBeenCalled()
      fireEvent.keyDown(field, { key: 'Enter' })
      await waitFor(() => expect(verify).toHaveBeenCalledWith('123456'))
    })
  }
})

describe('StepUpDialog deferred proof', () => {
  it('spends an earned proof once, so a retry earns a fresh one', async () => {
    const { client, resolve } = deferredClient()
    // The caller's action fails after the server has spent the proof.
    const onVerified = vi.fn(async () => {})
    view(
      <StepUpDialog
        open
        onOpenChange={() => {}}
        title='Confirm'
        client={client}
        onVerified={onVerified}
        submitLabel='Download'
      />
    )
    fireEvent.click(await screen.findByRole('button', { name: /github/i }))
    resolve('proof')
    const download = await screen.findByRole('button', { name: 'Download' })
    fireEvent.click(download)
    await waitFor(() => expect(onVerified).toHaveBeenCalledWith('proof'))
    // Pressing Download again must not resend the spent proof.
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Download' })).toBeNull()
    )
    expect(onVerified).toHaveBeenCalledTimes(1)
  })
})
