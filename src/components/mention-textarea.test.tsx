// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { act, render, fireEvent, screen, waitFor } from '@testing-library/react'
import {
  extractMentionDisplayNames,
  highlightMentions,
  MentionTextarea,
  mentionIds,
  mentionMaximum,
  mentionToken,
  renderMentions,
  type MentionUser,
} from './mention-textarea'

function parse(html: string): DocumentFragment {
  const template = document.createElement('template')
  template.innerHTML = html
  return template.content
}

describe('highlightMentions', () => {
  it('wraps a mention token found in text', () => {
    expect(highlightMentions('<p>hi @[Ann Lee] there</p>')).toBe(
      '<p>hi <span class="text-primary font-medium">@Ann Lee</span> there</p>'
    )
  })

  it('leaves a token inside an attribute alone', () => {
    // A sanitiser lets an href or title through; splicing a span into the
    // attribute value would corrupt the element.
    const fragment = parse(
      highlightMentions('<a href="/search?q=@[x]" title="@[y]">link @[z]</a>')
    )
    const anchor = fragment.querySelector('a')!
    expect(anchor.getAttribute('href')).toBe('/search?q=@[x]')
    expect(anchor.getAttribute('title')).toBe('@[y]')
    expect(anchor.querySelectorAll('span')).toHaveLength(1)
    expect(anchor.querySelector('span')!.textContent).toBe('@z')
  })

  it('keeps the text around the token escaped', () => {
    expect(highlightMentions('a &lt;b&gt; @[c]')).toBe(
      'a &lt;b&gt; <span class="text-primary font-medium">@c</span>'
    )
  })

  it('reads a name holding an escaped ] or backslash whole', () => {
    expect(highlightMentions(`<p>${mentionToken('a]b\\c')} x</p>`)).toBe(
      '<p><span class="text-primary font-medium">@a]b\\c</span> x</p>'
    )
  })
})

// A name travels in its token with a backslash written `\\` and a `]`
// written `\]`, so a `]` in the name cannot end the token early.
describe('mention tokens', () => {
  const names = ['Ann Lee', 'a]b', 'x\\y', 'end\\', ']', 'a\\]b', 'Al $& x']

  it('escapes a backslash and a ] in the name, and nothing else', () => {
    expect(mentionToken('Ann Lee')).toBe('@[Ann Lee]')
    expect(mentionToken('a]b\\c')).toBe('@[a\\]b\\\\c]')
    expect(mentionToken('[x]')).toBe('@[[x\\]]')
  })

  it('reads back every name it writes', () => {
    const body = names.map((name) => `hi ${mentionToken(name)}`).join(' ')
    expect(extractMentionDisplayNames(body)).toEqual(names)
  })

  it('reads a token from before the escapes as it did', () => {
    expect(
      extractMentionDisplayNames('@[Ann Lee] and @[C:\\temp] and @[x]]')
    ).toEqual(['Ann Lee', 'C:\\temp', 'x'])
  })

  it('draws each name whole in a plain-text body', () => {
    const { container } = render(
      <p>
        {renderMentions(`hi ${mentionToken('a]b')}, ${mentionToken('Cy')}!`)}
      </p>
    )
    expect(
      Array.from(container.querySelectorAll('span'), (span) => span.textContent)
    ).toEqual(['@a]b', '@Cy'])
    expect(container.textContent).toBe('hi @a]b, @Cy!')
  })
})

describe('mentionIds', () => {
  const ann = { id: 'p1', name: 'Ann' }
  const bob = { id: 'p2', name: 'Bob' }
  const odd = { id: 'p3', name: 'Cy]' }

  it('names each picked person whose token is still in the text, once', () => {
    const text = `${mentionToken('Ann')} and ${mentionToken('Cy]')} ${mentionToken('Ann')}`
    expect(mentionIds(text, [ann, bob, odd, ann])).toEqual(['p1', 'p3'])
  })

  it('names no one for a token typed by hand or a longer name', () => {
    expect(mentionIds('@[Anna] @[Dee]', [ann])).toEqual([])
  })

  it('keeps both of two people picked under one name', () => {
    const other = { id: 'p4', name: 'Ann' }
    expect(mentionIds(mentionToken('Ann'), [ann, other])).toEqual(['p1', 'p4'])
  })

  it('names at most 50', () => {
    const many = Array.from({ length: 60 }, (_, index) => ({
      id: `p${index}`,
      name: `Person ${index}`,
    }))
    const text = many.map((person) => mentionToken(person.name)).join(' ')
    const ids = mentionIds(text, many)
    expect(ids).toHaveLength(50)
    expect(ids[49]).toBe('p49')
  })

  // Apps that merge an edit's picks with a comment's kept ids cut at the
  // same number, from the library rather than a copy of it.
  it('names the cut it makes for apps to make the same', () => {
    expect(mentionMaximum).toBe(50)
  })
})

const people = [{ id: 'p1', name: 'Alice' }]

function Harness({
  onKeyDown,
}: {
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void
}) {
  const [value, setValue] = useState('')
  return (
    <MentionTextarea
      value={value}
      onValueChange={setValue}
      people={people}
      onKeyDown={onKeyDown}
    />
  )
}

describe('MentionTextarea Enter handling while the dropdown is open', () => {
  function open() {
    const onKeyDown = vi.fn()
    render(<Harness onKeyDown={onKeyDown} />)
    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: '@Al' } })
    return { textarea, onKeyDown }
  }

  it('claims a bare Enter for the mention', () => {
    const { textarea, onKeyDown } = open()
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onKeyDown).not.toHaveBeenCalled()
    expect(textarea.value).toBe('@[Alice] ')
  })

  it('passes Ctrl+Enter and Cmd+Enter through to the composer', () => {
    const { textarea, onKeyDown } = open()
    fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true })
    fireEvent.keyDown(textarea, { key: 'Enter', metaKey: true })
    expect(onKeyDown).toHaveBeenCalledTimes(2)
    expect(textarea.value).toBe('@Al')
  })

  it('leaves an Enter an input method is composing with to the input method', () => {
    const { textarea, onKeyDown } = open()
    fireEvent.keyDown(textarea, { key: 'Enter', isComposing: true })
    // Safari marks the keystroke by its keyCode alone.
    fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 229 })
    expect(onKeyDown).not.toHaveBeenCalled()
    expect(textarea.value).toBe('@Al')
  })
})

describe('MentionTextarea Enter handling while composing', () => {
  it('does not hand the composer an Enter an input method is composing with', () => {
    const onKeyDown = vi.fn()
    render(<Harness onKeyDown={onKeyDown} />)
    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'にほん' } })
    fireEvent.keyDown(textarea, { key: 'Enter', isComposing: true })
    expect(onKeyDown).not.toHaveBeenCalled()
    // CONTROL: the Enter that sends, once the word is confirmed.
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onKeyDown).toHaveBeenCalledTimes(1)
  })
})

describe('MentionTextarea insertion', () => {
  it('inserts a name holding replacement patterns as written', () => {
    const names = ['Al $& x', 'Al $` y', "Al $' z", 'Al $1 w']
    for (const name of names) {
      function Named() {
        const [value, setValue] = useState('')
        return (
          <MentionTextarea
            value={value}
            onValueChange={setValue}
            people={[{ id: 'p9', name }]}
          />
        )
      }
      const { unmount } = render(<Named />)
      const textarea = screen.getByRole('textbox') as HTMLTextAreaElement
      fireEvent.change(textarea, { target: { value: 'hi @Al' } })
      fireEvent.keyDown(textarea, { key: 'Enter' })
      expect(textarea.value).toBe(`hi @[${name}] `)
      unmount()
    }
  })

  it('inserts a name holding ] or a backslash escaped, and reports the pick', () => {
    const picked = vi.fn()
    const person = { id: 'p9', name: 'Al]x\\y' }
    function Named() {
      const [value, setValue] = useState('')
      return (
        <MentionTextarea
          value={value}
          onValueChange={setValue}
          people={[person]}
          onMentionSelect={picked}
        />
      )
    }
    render(<Named />)
    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'hi @Al' } })
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(textarea.value).toBe('hi @[Al\\]x\\\\y] ')
    expect(extractMentionDisplayNames(textarea.value)).toEqual(['Al]x\\y'])
    expect(picked).toHaveBeenCalledWith(person)
  })
})

describe('MentionTextarea search', () => {
  it('drops an answer for a query the user has typed past', async () => {
    const pending: Record<string, (people: MentionUser[]) => void> = {}
    const search = vi.fn(
      (query: string) =>
        new Promise<MentionUser[]>((resolve) => {
          pending[query] = resolve
        })
    )
    function Searching() {
      const [value, setValue] = useState('')
      return (
        <MentionTextarea
          value={value}
          onValueChange={setValue}
          onSearchPeople={search}
        />
      )
    }
    render(<Searching />)
    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: '@al' } })
    await waitFor(() => expect(search).toHaveBeenCalledWith('al'))
    fireEvent.change(textarea, { target: { value: '@ali' } })
    await waitFor(() => expect(search).toHaveBeenCalledWith('ali'))
    await act(async () => pending.ali([{ id: 'p3', name: 'Alison' }]))
    await waitFor(() => expect(screen.getByText('Alison')).toBeTruthy())
    // The search for "al" answers last; its people are not for "@ali".
    await act(async () => pending.al([{ id: 'p4', name: 'Alan' }]))
    expect(screen.queryByText('Alan')).toBeNull()
    expect(screen.getByText('Alison')).toBeTruthy()
  })
})

describe('MentionTextarea sizing', () => {
  it('grows to its content and its border, so it does not scroll', () => {
    // jsdom lays nothing out: 96px of content and padding, 2px of border.
    const prototype = HTMLTextAreaElement.prototype
    const names = ['scrollHeight', 'offsetHeight', 'clientHeight'] as const
    const saved = names.map((name) =>
      Object.getOwnPropertyDescriptor(prototype, name)
    )
    const sizes = { scrollHeight: 96, offsetHeight: 42, clientHeight: 40 }
    for (const name of names) {
      Object.defineProperty(prototype, name, {
        configurable: true,
        get: () => sizes[name],
      })
    }
    try {
      render(
        <MentionTextarea
          value={'one\ntwo\nthree\nfour'}
          onValueChange={() => {}}
          people={people}
        />
      )
      expect(screen.getByRole('textbox').style.height).toBe('98px')
    } finally {
      names.forEach((name, index) => {
        const descriptor = saved[index]
        if (descriptor) Object.defineProperty(prototype, name, descriptor)
        else delete (prototype as unknown as Record<string, unknown>)[name]
      })
    }
  })
})
