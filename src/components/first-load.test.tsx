// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { act, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { FirstLoad } from './first-load'

// Each page waits, as one whose code is still coming does, until let through.
function start(options: { wrap: boolean }) {
  const waiting: Record<string, () => void> = {}
  const page = (path: string, text: string) =>
    createRoute({
      getParentRoute: () => root,
      path,
      loader: () => new Promise<void>((go) => (waiting[path] = go)),
      component: () => <p>{text}</p>,
    })
  const root = createRootRoute({
    component: () => <Outlet />,
    pendingComponent: () => <p>pending</p>,
  })
  const router = createRouter({
    routeTree: root.addChildren([page('/', 'first'), page('/next', 'second')]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
    InnerWrap: options.wrap ? FirstLoad : undefined,
  })
  render(<RouterProvider router={router as never} />)
  const open = (path: string) => act(async () => waiting[path]())
  return { router, open }
}

it('spins until the first page comes, and never again', async () => {
  const { router, open } = start({ wrap: true })
  await act(async () => {})
  expect(screen.getByRole('status')).toBeInTheDocument()

  await open('/')
  expect(await screen.findByText('first')).toBeInTheDocument()
  expect(screen.queryByRole('status')).toBeNull()

  await act(async () => void router.navigate({ to: '/next' as never }))
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.getByText('first')).toBeInTheDocument()

  await open('/next')
  expect(await screen.findByText('second')).toBeInTheDocument()
  expect(screen.queryByRole('status')).toBeNull()
})

// Why FirstLoad exists. If this fails, the router has learnt to draw the root's
// pendingComponent on first load and FirstLoad can go.
it('has no help from the router, which draws nothing while it waits', async () => {
  start({ wrap: false })
  await act(async () => {})
  expect(document.body.textContent).toBe('')
})
