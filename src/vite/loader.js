// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The module loader each app page carries inline (see mochi-plugin.js).
//
// Inside the shell's sandboxed frame the page's origin is opaque, and Chrome's
// HTTP cache neither stores nor serves anything for such a document: every
// page view downloaded the app's whole bundle again. The shell page is the
// server's own origin and its cache works, so when the shell offers to (it
// names the frames it makes 'mochi:bridge') the code is fetched through it
// and run from the text it hands back. Native ES modules cannot run that way
// - a module evaluated from text has no URL its relative imports could
// resolve against - so the bundles are built as System.register modules,
// which this loads, keeping each module's own URL for its imports and
// import.meta.url.
//
// Outside the shell, under a shell without the bridge, and for anything the
// shell will not carry, each module loads as a plain script from its URL.
//
// manifest names, for each chunk, every chunk it statically imports, directly
// or not, so they are all asked for at once rather than one level at a time.
// styles are the app's stylesheets: outside the shell a blocking <link>, as
// the page had before, and in the frame taken through the shell too and in
// place before the app runs. Their order is kept: the shared stylesheet
// (shared-style.js) comes before the app's own.
//
// shared holds React's files, which every app takes from the same fixed
// files rather than bundling its own (see shared-react.js): names maps each
// bare name the build left external to its file, and files each file to the
// SHA-256 of its bytes (base64), both relative to the entry. Each keeps its
// address in the app's own folder, so the files' imports of each other always
// resolve there. In the frame, its text is first asked of the shell from
// menu, the folder every app's copy also sits in, which the browser then
// keeps once for all of them; it runs only when its digest is the one this
// app was built with. Anything else - a shell that will not carry it, a menu
// without it, other bytes under its name, no Web Crypto - and the app's own
// copy runs, as if menu had none. shared.fonts does the same for the app's
// fonts: files each font to its SHA-256, menu the folder menu keeps the same
// fonts in. A face the page draws with is fetched from menu's copy where the
// bytes match, so the browser keeps one copy for every app.
//
// rooted says the app declares its own assets folder, served to anyone at
// /<app>/assets/ (mochi-plugin.js reads it from app.json). Outside the shell,
// core gives an item's page the item's own address as its base
// (/feeds/<fingerprint>/), so the same file had a different address under
// every item, and a visitor who is not signed in downloaded the app's code
// again for each item opened as a new page. Where rooted, the code and the
// stylesheets are resolved against the app's own folder instead, named by
// the mochi:app meta. A page on a custom domain (mochi:domain) keeps its
// base, its route's own path, and in the shell's frame core already gives the
// app's folder as the base and writes no meta. Nothing else the page resolves
// against its base changes.
//
// This function's source is inlined into the page, so it uses nothing from
// its module.
export function loader(manifest, entry, styles, shared, rooted) {
  'use strict'

  // A load failure reads as the browser's own for a failed dynamic import, so
  // lib/web's page-load recovery treats it the same way.
  function failure(url) {
    return new Error('Failed to fetch dynamically imported module: ' + url)
  }

  var origin = new URL(location.href).origin
  var bridged =
    window.parent !== window &&
    window.name === 'mochi:bridge' &&
    origin !== 'null'

  // What the code and the stylesheets are resolved against.
  function folder() {
    if (!rooted) return document.baseURI
    var app = document.querySelector('meta[name="mochi:app"]')
    var name = app && app.getAttribute('content')
    if (
      !name ||
      !/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(name) ||
      document.querySelector('meta[name="mochi:domain"]')
    )
      return document.baseURI
    return new URL('/' + name + '/', location.href).href
  }
  var place = folder()

  // Chunk URL -> the URLs of every chunk it imports statically.
  var closures = Object.create(null)
  var base = new URL(entry, place)
  var files = manifest[0].map(function (file) {
    return new URL(file, base).href
  })
  manifest[1].forEach(function (pair) {
    closures[files[pair[0]]] = pair[1].map(function (dependency) {
      return files[dependency]
    })
  })

  // --- Fetching ---

  var waiting = Object.create(null)
  var moving = Object.create(null) // request id -> renews its wait
  var carrying = Object.create(null) // URL -> Promise of its text, or null
  var asking = Object.create(null) // request id -> asks for it again
  if (bridged) {
    window.addEventListener('message', function (event) {
      if (event.source !== window.parent || event.origin !== origin) return
      var data = event.data
      if (!data) return
      // The shell ended the frame's requests at its load, which comes after
      // this page asked for its scripts: those of this page's are asked for
      // again.
      if (data.type === 'fetch.ended') {
        if (!Array.isArray(data.ids)) return
        data.ids.forEach(function (id) {
          if (typeof id === 'string' && asking[id]) asking[id]()
        })
        return
      }
      if (typeof data.id !== 'string') return
      if (data.type === 'fetch.progress') {
        if (moving[data.id]) moving[data.id]()
        return
      }
      if (data.type !== 'fetch.result') return
      var settle = waiting[data.id]
      if (!settle) return
      delete waiting[data.id]
      settle(data)
    })
  }

  function identifier() {
    var bytes = crypto.getRandomValues(new Uint8Array(16))
    var text = ''
    for (var i = 0; i < bytes.length; i++)
      text += (bytes[i] + 256).toString(16).slice(1)
    return text
  }

  // The script's text as the shell fetched it, from the top window's cache, or
  // null when the shell will not carry it and the script loads natively. A
  // shared file's text comes from menu's copy where that is the same bytes.
  function carried(url, kind) {
    if (!bridged) return Promise.resolve(null)
    kind = kind || /javascript/i
    if (carrying[url]) return carrying[url]
    return (carrying[url] = fetched(url, kind).then(function (body) {
      return body && new TextDecoder().decode(body)
    }))
  }

  // The bytes of url as the shell fetched them, as requested() gives them;
  // for a shared file or font, menu's copy where that is the same bytes.
  function fetched(url, kind) {
    var copy = menu[url]
    if (!copy) return requested(url, kind)
    return requested(copy.url, kind, MENU_PATIENCE)
      .then(function (body) {
        return verified(body, copy.digest)
      })
      .then(function (body) {
        return body === null ? requested(url, kind) : body
      })
  }

  // Shared file or font URL in the app's own folder -> { url, digest }:
  // menu's copy of it and the SHA-256 its bytes must have. Empty without Web
  // Crypto (plain HTTP away from localhost, say): menu's bytes could not be
  // checked, so they are not asked for, and the app's own copy is the only
  // one.
  var subtle = window.crypto && window.crypto.subtle
  var menu = Object.create(null)
  function copies(files, folder) {
    Object.keys((subtle && files) || {}).forEach(function (file) {
      var address = new URL(file, base)
      var name = address.pathname.slice(address.pathname.lastIndexOf('/') + 1)
      menu[address.href] = {
        url: new URL(folder + name, location.href).href,
        digest: files[file],
      }
    })
  }
  if (shared) {
    copies(shared.files, shared.menu)
    // Fonts sit in menu's assets folder itself, where its own stylesheet
    // names them (mochi-plugin.js, MENU_FONTS).
    if (shared.fonts) copies(shared.fonts.files, shared.fonts.menu)
  }

  // How long menu's copy has to start arriving before the app's own is asked
  // for instead. Menu's copy is the one to try, not the one the page needs: a
  // request lost on the way would otherwise hold the page for the full minute
  // below before the app's own was even asked for, and then that one's too.
  // Once bytes come, the usual 15 s between reports applies.
  var MENU_PATIENCE = 10000

  // body when its SHA-256 is digest, else null.
  function verified(body, digest) {
    if (!body) return Promise.resolve(null)
    return subtle.digest('SHA-256', body).then(
      function (hash) {
        var bytes = new Uint8Array(hash)
        var text = ''
        for (var i = 0; i < bytes.length; i++)
          text += String.fromCharCode(bytes[i])
        return btoa(text) === digest ? body : null
      },
      function () {
        return null
      }
    )
  }

  // The bytes of url as the shell fetched them, from the top window's cache,
  // or null when it will not carry it or answers anything but a 200 whose
  // content type kind matches. patience is how long the first bytes may take
  // (default a minute).
  function requested(url, kind, patience) {
    return new Promise(function (resolve) {
      var id = identifier()
      // The shell answers every request, refusals included; this is for one
      // that is lost, and long enough that a slow link is not taken for one:
      // a minute for the first bytes, and once a shell that reports progress
      // says they are coming, 15 s between its reports, so a download is
      // ended only once it stops moving. A request given up on is ended, so
      // it is not downloaded twice.
      var timer
      function wait(time) {
        clearTimeout(timer)
        timer = setTimeout(function () {
          delete waiting[id]
          delete moving[id]
          delete asking[id]
          try {
            window.parent.postMessage({ type: 'fetch.abort', id: id }, origin)
          } catch (error) {
            // The shell has gone; nothing to end.
          }
          resolve(null)
        }, time)
      }
      // A shell that does not report progress passes over the ask.
      var message = {
        type: 'fetch',
        id: id,
        url: url,
        method: 'GET',
        headers: [],
        progress: true,
      }
      wait(patience || 60000)
      moving[id] = function () {
        wait(15000)
      }
      asking[id] = function () {
        wait(patience || 60000)
        try {
          window.parent.postMessage(message, origin)
        } catch (error) {
          // The timer ends it.
        }
      }
      waiting[id] = function (reply) {
        clearTimeout(timer)
        delete moving[id]
        delete asking[id]
        var type = ''
        var headers = Array.isArray(reply.headers) ? reply.headers : []
        for (var i = 0; i < headers.length; i++) {
          if (String(headers[i][0]).toLowerCase() === 'content-type')
            type = String(headers[i][1])
        }
        resolve(
          reply.status === 200 &&
            Object.prototype.toString.call(reply.body) ===
              '[object ArrayBuffer]' &&
            kind.test(type)
            ? reply.body
            : null
        )
      }
      try {
        window.parent.postMessage(message, origin)
      } catch (error) {
        clearTimeout(timer)
        delete waiting[id]
        delete moving[id]
        delete asking[id]
        resolve(null)
      }
    })
  }

  // Ask for a chunk before it is needed: through the shell, or as a preload
  // the script element later takes up.
  var hinted = Object.create(null)
  function prefetch(url) {
    if (registry[url]) return
    if (bridged) {
      carried(url)
      return
    }
    if (hinted[url]) return
    hinted[url] = true
    var link = document.createElement('link')
    link.rel = 'preload'
    link.as = 'script'
    link.crossOrigin = 'anonymous'
    link.href = url
    document.head.appendChild(link)
  }

  // --- Registration ---

  var registrations = Object.create(null) // URL -> [dependencies, declare]
  var evaluating = null // URL of the text being evaluated

  function register(dependencies, declare) {
    var url = evaluating
    if (!url) {
      var script = document.currentScript
      url = script && script.src
    }
    if (url) registrations[url] = [dependencies, declare]
  }

  function registration(url) {
    var found = registrations[url]
    delete registrations[url]
    if (!found) throw failure(url)
    return found
  }

  function script(url) {
    return new Promise(function (resolve, reject) {
      var element = document.createElement('script')
      // CORS mode, as a module script was: inside the sandboxed frame every
      // URL is cross-origin, and a classic script's errors would reach
      // window.onerror only as "Script error.".
      element.crossOrigin = 'anonymous'
      element.src = url
      element.addEventListener('error', function () {
        element.remove()
        reject(failure(url))
      })
      element.addEventListener('load', function () {
        element.remove()
        try {
          resolve(registration(url))
        } catch (error) {
          reject(error)
        }
      })
      document.head.appendChild(element)
    })
  }

  function instantiate(url) {
    return carried(url).then(function (text) {
      if (text === null) return script(url)
      delete carrying[url]
      evaluating = url
      try {
        ;(0, eval)(text + '\n//# sourceURL=' + url)
      } finally {
        evaluating = null
      }
      return registration(url)
    })
  }

  // --- Linking and execution, as SystemJS's core does it ---

  var registry = Object.create(null) // URL -> load record

  var bare = Object.create(null) // bare name -> its file's URL
  var names = (shared && shared.names) || {}
  Object.keys(names).forEach(function (name) {
    bare[name] = new URL(names[name], base).href
  })

  function resolve(specifier, parent) {
    return bare[specifier] || new URL(specifier, parent).href
  }

  function record(url) {
    var load = registry[url]
    if (load) return load
    var importers = []
    var namespace = Object.create(null)
    if (typeof Symbol !== 'undefined' && Symbol.toStringTag) {
      Object.defineProperty(namespace, Symbol.toStringTag, { value: 'Module' })
    }
    ;(closures[url] || []).forEach(prefetch)

    var instantiated = Promise.resolve()
      .then(function () {
        return instantiate(url)
      })
      .then(
        function (registered) {
          function bind(name, value) {
            load.hoisted = true
            var changed = false
            if (typeof name === 'string') {
              if (!(name in namespace) || namespace[name] !== value) {
                namespace[name] = value
                changed = true
              }
            } else {
              for (var key in name) {
                var next = name[key]
                if (!(key in namespace) || namespace[key] !== next) {
                  namespace[key] = next
                  changed = true
                }
              }
              if (name && name.__esModule)
                namespace.__esModule = name.__esModule
            }
            if (changed) {
              for (var i = 0; i < importers.length; i++) {
                if (importers[i]) importers[i](namespace)
              }
            }
            return value
          }
          var declared = registered[1](bind, {
            import: function (specifier) {
              return load_module(resolve(specifier, url))
            },
            meta: { url: url },
          })
          load.execute = declared.execute || function () {}
          return [registered[0], declared.setters || []]
        },
        function (error) {
          load.execute = null
          load.error = error
          forget(load)
          throw error
        }
      )

    var linked = instantiated.then(function (instantiation) {
      return Promise.all(
        instantiation[0].map(function (dependency, i) {
          var setter = instantiation[1][i]
          var other = record(resolve(dependency, url))
          other.parents.push(load)
          return Promise.resolve(other.instantiated).then(function () {
            if (setter) {
              other.importers.push(setter)
              if (other.hoisted || !other.instantiated) setter(other.namespace)
            }
            return other
          })
        })
      ).then(function (dependencies) {
        load.dependencies = dependencies
      })
    })
    // A chunk whose dependency failed to arrive never ran, so it is dropped
    // too. Its importer can fail on another dependency first and never link
    // it, and it would then answer the next import() with the old failure
    // without asking for that dependency again. Whoever imports this chunk
    // hears of the failure through link_all; handled here, it does not also
    // reach the console as an uncaught rejection.
    linked.catch(function () {
      if (load.error) return
      load.execute = null
      forget(load)
    })

    load = registry[url] = {
      url: url,
      importers: importers,
      parents: [], // the loads that import this one, for forget
      forgotten: false,
      namespace: namespace,
      instantiated: instantiated,
      linked: linked,
      hoisted: false,
      dependencies: undefined,
      execute: undefined,
      error: undefined,
      executing: undefined,
      completed: undefined,
    }
    return load
  }

  function link_all(load, seen) {
    // A dropped load is never taken as linked, and so never as run: its
    // importer fails and is dropped in turn, rather than running against it.
    // Before seen, as a fresh load under the same URL may already be there.
    if (load.forgotten) return Promise.reject(failure(load.url))
    if (seen[load.url]) return
    seen[load.url] = true
    return Promise.resolve(load.linked)
      .then(function () {
        return Promise.all(
          load.dependencies.map(function (dependency) {
            return link_all(dependency, seen)
          })
        )
      })
      .catch(function (error) {
        if (load.error) throw error
        load.execute = null
        forget(load)
        throw error
      })
  }

  // A chunk that failed to arrive is dropped, with each chunk it left unable
  // to run, so the next import() asks for the file again rather than answering
  // with the old failure. A dropped connection or a server restart is usually
  // over by the next click, and code that loads on first use (the image zoom,
  // the map, the create form) retries on the next open. Only loads that never
  // ran are dropped: one that ran stays, as running it again would make a
  // second copy of the module. A chunk whose code threw as it ran keeps its
  // error, since it would throw again.
  //
  // Each chunk that imports a dropped one and has not run is dropped with it.
  // A chunk links once its own imports have arrived, not once theirs have, so
  // in a chain of three (P imports L, L imports A, A imports D) a failed D
  // drops A while L stays linked to it. Kept, L would run on the next import()
  // against A's empty exports, and A would never run at all.
  function forget(load) {
    if (load.forgotten) return
    load.forgotten = true
    if (registry[load.url] === load) delete registry[load.url]
    delete carrying[load.url]
    load.parents.forEach(function (parent) {
      // Not run yet: one that ran, or threw, has no execute left
      if (!parent.execute) return
      parent.execute = null
      forget(parent)
    })
  }

  var context = Object.freeze(Object.create(null))

  // Dependencies first, unless they are already running (a cycle). A
  // promise only when something in the graph awaits at its top level.
  function execute(load, seen) {
    if (seen[load.url]) return
    seen[load.url] = true
    if (!load.execute) {
      if (load.error) throw load.error
      if (load.executing) return load.executing
      return
    }
    var run = load.execute
    load.execute = null

    var pending
    load.dependencies.forEach(function (dependency) {
      try {
        var waited = execute(dependency, seen)
        if (waited) (pending = pending || []).push(waited)
      } catch (error) {
        load.error = error
        throw error
      }
    })
    if (pending) return Promise.all(pending).then(go)
    return go()

    function go() {
      try {
        var result = run.call(context)
        if (result) {
          result = result.then(
            function () {
              load.completed = load.namespace
              load.executing = null
            },
            function (error) {
              load.error = error
              load.executing = null
              throw error
            }
          )
          return (load.executing = result)
        }
        load.completed = load.namespace
        load.linked = load.instantiated = undefined
      } catch (error) {
        load.error = error
        throw error
      }
    }
  }

  function load_module(url) {
    var load = record(url)
    if (load.completed) return Promise.resolve(load.completed)
    return (load.completed = link_all(load, {})
      .then(function () {
        return execute(load, {})
      })
      .then(function () {
        return load.namespace
      }))
  }

  // --- Stylesheets ---

  // Until the app's own stylesheet arrives the frame's document has no colour
  // scheme, and a dark shell then paints the frame's canvas white.
  var scheme = document.createElement('style')
  scheme.textContent = ':root.dark{color-scheme:dark}'
  document.head.appendChild(scheme)

  function linked(url) {
    return new Promise(function (resolve) {
      var link = document.createElement('link')
      link.rel = 'stylesheet'
      link.crossOrigin = 'anonymous'
      link.href = url
      link.addEventListener('load', resolve)
      link.addEventListener('error', resolve)
      document.head.appendChild(link)
    })
  }

  // The addresses a stylesheet names - its fonts and images - made absolute
  // against its own address, as a <link> resolves them. A constructed sheet
  // resolves them against the page's instead: Chrome ignores the baseURL its
  // constructor takes.
  function absolute(text, url) {
    return text.replace(
      /url\(\s*(['"]?)([^'")]+)\1\s*\)/g,
      function (whole, quote, address) {
        if (/^(#|[a-z][a-z0-9+.-]*:)/i.test(address)) return whole
        try {
          return 'url(' + quote + new URL(address, url).href + quote + ')'
        } catch (error) {
          return whole
        }
      }
    )
  }

  // --- Fonts ---

  // An adopted sheet's fonts are fetched by the frame itself, which the
  // browser's cache never serves, so every face in use was downloaded again on
  // every page view. Each @font-face rule is taken out of the sheet and its
  // face registered from here instead, with a placeholder source: a font with
  // no glyphs, from a blob address. The browser loads a placeholder only when
  // the page draws characters in its face's range, as it would the real font,
  // and that face's bytes are then fetched through the shell and put in its
  // place - from the face's own address where the shell will not carry them.
  // A local() or data: source would not do: the browser resolves those as soon
  // as the face is added, so every face would be fetched, used or not.
  var BLANK =
    'AAEAAAAKAIAAAwAgT1MvMlO/Ut8AAACsAAAAVmNtYXAADAAmAAABBAAAACRnbHlmAAAAAAAAASgAAAAMaGVhZF8eQOUAAAE0AAAANmhoZWEDIgEuAAABbAAAACRobXR4AfQAAAAAAZAAAAAEbG9jYQAAAAYAAAGUAAAABG1heHAAAgACAAABmAAAACBuYW1lABQEhwAAAbgAAAAUcG9zdP+fADIAAAHMAAAAIAABAfQBkAAFAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABOT05FAED/////AyD/OAAAAyAAyAAAAAAAAAAAAAAAAAABAAMAAQAAAAwABAAYAAAAAgACAAAAAP//AAD//wABAAAAAAAAAAAAAAAAAAAAAQAAAAEAADYvaoVfDzz1AAsD6AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAgAAAAAAAAABAAADIP84AAAB9AAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAQH0AAAAAAAGAAEAAAABAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAABABIAAwABBAkAAQACAAAAeAADAAAAAAAA/5wAMgAAAAAAAAAAAAAAAAAAAAAAAAAA'
  var blank = null
  // The descriptors a face registered from here carries, each by its name in
  // a rule and in the font loading API. A rule declaring any other keeps its
  // face in the sheet, where the browser reads all of them.
  var descriptions = [
    ['font-style', 'style'],
    ['font-weight', 'weight'],
    ['font-stretch', 'stretch'],
    ['unicode-range', 'unicodeRange'],
    ['font-display', 'display'],
    ['font-feature-settings', 'featureSettings'],
    ['font-variation-settings', 'variationSettings'],
    ['ascent-override', 'ascentOverride'],
    ['descent-override', 'descentOverride'],
    ['line-gap-override', 'lineGapOverride'],
    ['size-adjust', 'sizeAdjust'],
  ]
  var described = { 'font-family': true, src: true }
  descriptions.forEach(function (pair) {
    described[pair[0]] = true
  })

  // A face swapped in loaded is announced as the browser announces one it
  // loads itself, so a page that measures text once its fonts are in measures
  // again: document.fonts.ready settled on the placeholder, and a face built
  // from its bytes is loaded before it is added, which the set announces
  // nothing for.
  function announce(face) {
    var event
    try {
      event = new FontFaceSetLoadEvent('loadingdone', { fontfaces: [face] })
    } catch (error) {
      event = new Event('loadingdone')
      event.fontfaces = [face]
    }
    try {
      document.fonts.dispatchEvent(event)
    } catch (error) {
      // A set that takes no listeners has none to tell.
    }
  }

  // The formats a browser that has the font loading API reads. A source in
  // any other (embedded-opentype, svg) is passed over for the next.
  var formats = /^(woff2|woff|truetype|opentype)(-variations)?$/i

  // Where a stretch of CSS text that may hold braces, semicolons or commas of
  // its own ends: a string, a comment or a parenthesised group (a url() or a
  // format()). The index after it, or -1 when text at i opens none.
  function skipped(text, i) {
    var c = text[i]
    if (c === '"' || c === "'") {
      for (var j = i + 1; j < text.length; j++) {
        if (text[j] === '\\') j++
        else if (text[j] === c) return j + 1
      }
      return text.length
    }
    if (c === '/' && text[i + 1] === '*') {
      var end = text.indexOf('*/', i + 2)
      return end < 0 ? text.length : end + 2
    }
    if (c === '(') {
      var depth = 0
      for (var k = i; k < text.length; k++) {
        var d = text[k]
        if (d === '(') depth++
        else if (d === ')') {
          if (--depth === 0) return k + 1
        } else if (d === '\\') k++
        else if (d === '"' || d === "'" || (d === '/' && text[k + 1] === '*'))
          k = skipped(text, k) - 1
      }
      return text.length
    }
    return -1
  }

  // text cut at each separator that stands outside strings, comments and
  // parentheses: a data: address holds semicolons and commas of its own.
  function pieces(text, separator) {
    var out = []
    var start = 0
    for (var i = 0; i < text.length; i++) {
      var next = skipped(text, i)
      if (next >= 0) i = next - 1
      else if (text[i] === '\\') i++
      else if (text[i] === separator) {
        out.push(text.slice(start, i))
        start = i + 1
      }
    }
    out.push(text.slice(start))
    return out
  }

  // The index of the brace closing the block text opens at open, or -1.
  function closing(text, open) {
    var depth = 0
    for (var i = open; i < text.length; i++) {
      var next = skipped(text, i)
      if (next >= 0) i = next - 1
      else if (text[i] === '\\') i++
      else if (text[i] === '{') depth++
      else if (text[i] === '}' && --depth === 0) return i
    }
    return -1
  }

  // A function's argument in a source entry, url(...) or format(...), quoted
  // or not, or null.
  function argument(entry, name) {
    var match = new RegExp(
      name + '\\(\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\'")\\s]*))\\s*\\)',
      'i'
    ).exec(entry)
    if (!match) return null
    return match[1] !== undefined
      ? match[1]
      : match[2] !== undefined
        ? match[2]
        : match[3]
  }

  // The address of the first source in a src list the browser would read: a
  // url() in one of the formats above, or naming none and not an EOT file.
  function chosen(source) {
    var entries = pieces(source, ',')
    for (var i = 0; i < entries.length; i++) {
      var address = argument(entries[i], 'url')
      if (!address) continue
      var format = argument(entries[i], 'format')
      if (
        format !== null ? formats.test(format) : !/\.eot([?#]|$)/i.test(address)
      )
        return address
    }
    return null
  }

  // A top-level @font-face rule's face, registered with a placeholder; the
  // rule's text in its place, '' when the face was taken, else the rule.
  function face(whole, body) {
    var declared = {}
    pieces(body, ';').forEach(function (part) {
      var colon = part.indexOf(':')
      if (colon > 0)
        declared[part.slice(0, colon).trim().toLowerCase()] = part
          .slice(colon + 1)
          .trim()
    })
    var named = (declared['font-family'] || '').trim()
    var quoted = /^(['"])([\s\S]*)\1$/.exec(named)
    var family = quoted ? quoted[2] : named
    var source = declared.src || ''
    var address = chosen(source)
    // A face read from the sheet's own text costs no download to defer.
    if (!family || !address || /^(data|blob):/i.test(address)) return whole
    for (var name in declared) {
      if (!described[name]) return whole
    }
    var descriptors = {}
    descriptions.forEach(function (pair) {
      if (declared[pair[0]]) descriptors[pair[1]] = declared[pair[0]]
    })
    try {
      var placeholder = new FontFace(family, 'url(' + blank + ')', descriptors)
      document.fonts.add(placeholder)
    } catch (error) {
      return whole
    }
    function swap() {
      fetched(address, /font|woff|truetype|opentype/i).then(function (bytes) {
        try {
          document.fonts.delete(placeholder)
          var real = new FontFace(family, bytes || source, descriptors)
          document.fonts.add(real)
          // A face loaded from its own address is the browser's to announce.
          if (bytes)
            real.loaded.then(
              function () {
                announce(real)
              },
              function () {}
            )
        } catch (error) {
          // A face that cannot be built falls back to the next family.
        }
      })
    }
    placeholder.loaded.then(swap, swap)
    return ''
  }

  // The sheet with its top-level @font-face rules taken out and their faces
  // registered. A rule inside another (@media, @supports, @layer) holds only
  // where that rule says, which a face registered from here would not, so it
  // stays in the sheet and its font is fetched by the frame as before.
  function deferred(text) {
    if (!document.fonts || typeof FontFace !== 'function') return text
    if (blank === null) {
      try {
        var binary = atob(BLANK)
        var bytes = new Uint8Array(binary.length)
        for (var b = 0; b < binary.length; b++) bytes[b] = binary.charCodeAt(b)
        blank = URL.createObjectURL(new Blob([bytes], { type: 'font/ttf' }))
      } catch (error) {
        blank = ''
      }
    }
    if (!blank) return text
    var out = ''
    var from = 0
    var depth = 0
    for (var i = 0; i < text.length; i++) {
      var next = skipped(text, i)
      if (next >= 0) {
        i = next - 1
      } else if (text[i] === '\\') {
        i++
      } else if (text[i] === '{') {
        depth++
      } else if (text[i] === '}') {
        depth = Math.max(0, depth - 1)
      } else if (
        text[i] === '@' &&
        depth === 0 &&
        /^@font-face\s*\{/i.test(text.slice(i, i + 64))
      ) {
        var open = text.indexOf('{', i)
        var close = closing(text, open)
        if (close < 0) break
        out +=
          text.slice(from, i) +
          face(text.slice(i, close + 1), text.slice(open + 1, close))
        from = close + 1
        i = close
      }
    }
    return out + text.slice(from)
  }

  // In place, from the shell's copies where it can be, in the order given:
  // the shared stylesheet before the app's own, which may override it. All
  // adopted, or all linked, as adopted sheets always follow linked ones.
  function adopted(urls) {
    return Promise.all(
      urls.map(function (url) {
        return carried(url, /css/i)
      })
    ).then(function (texts) {
      var sheets = []
      if (document.adoptedStyleSheets) {
        try {
          for (var i = 0; i < urls.length; i++) {
            if (texts[i] === null) throw new Error('not carried')
            var sheet = new CSSStyleSheet()
            sheet.replaceSync(deferred(absolute(texts[i], urls[i])))
            sheets.push(sheet)
          }
          document.adoptedStyleSheets =
            document.adoptedStyleSheets.concat(sheets)
          return
        } catch (error) {
          // A sheet the shell would not carry, or a browser without
          // constructed sheets: the <link>s below.
        }
      }
      return Promise.all(urls.map(linked))
    })
  }

  var urls = (styles || []).map(function (style) {
    return new URL(style, place).href
  })
  var styled = Promise.resolve()
  if (bridged) {
    styled = adopted(urls)
  } else {
    // Written while the page is still being read, so it blocks the first
    // paint as the page's own <link> did.
    urls.forEach(function (url) {
      document.write(
        '<link rel="stylesheet" crossorigin href="' +
          url.replace(/"/g, '&quot;') +
          '">'
      )
    })
  }

  window.System = { register: register }

  // The code is fetched while the stylesheets are, and runs once they are in.
  record(base.href)
  styled
    .then(function () {
      return load_module(base.href)
    })
    .catch(function (error) {
      // Reported as an uncaught error, as a failed module script is.
      setTimeout(function () {
        throw error
      })
    })
}
