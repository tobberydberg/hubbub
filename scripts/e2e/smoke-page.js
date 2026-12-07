// The part of the end-to-end smoke test (scripts/e2e-smoke.mjs) that runs inside Hubbub's window, given to the
// app in HUBBUB_SCREENSHOT_JS. It drives the UI like a person would and returns what it saw; the runner
// decides whether that passes. Elements are found by structure (classes, ids, icons) rather than by their
// wording, so that changes to the text don't break it.
//
// The runner puts the values of E2E (server address, the message to send) in front of this file.
;(async () => {
  const E2E = window.__e2e
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const until = async (what, f, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
      try {
        const v = f()
        if (v) return v
      } catch {
        // not there yet
      }
    }
    throw new Error(`timed out waiting for ${what}`)
  }
  const $ = (s, r = document) => r.querySelector(s)
  const $$ = (s, r = document) => [...r.querySelectorAll(s)]
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
  /** Sets an input's value the way typing does, so React sees it */
  const type = (el, value) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }

  const errors = []
  const original = console.error
  console.error = (...a) => {
    errors.push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(' '))
    original(...a)
  }
  window.addEventListener('error', (e) => errors.push(`window error: ${e.message}`))
  window.addEventListener('unhandledrejection', (e) =>
    errors.push(`unhandled rejection: ${e.reason?.message ?? String(e.reason)}`)
  )

  const steps = []
  const step = async (name, fn) => {
    if (steps.some((s) => !s.ok)) return steps.push({ step: name, ok: false, error: 'skipped' })
    const started = Date.now()
    try {
      const r = await fn()
      steps.push({ step: name, ok: true, ms: Date.now() - started, ...(r === undefined ? {} : { r }) })
    } catch (e) {
      steps.push({ step: name, ok: false, ms: Date.now() - started, error: String(e?.message ?? e) })
    }
  }
  const roomNamed = (name) =>
    $$('.sidebar-item').find((e) => text($('.sidebar-item-name', e)) === name) ??
    $$('.sidebar-item').find((e) => text(e).includes(name))

  await step('the app starts on the welcome screen', async () => {
    await until('the welcome screen', () => $('.welcome'))
  })

  await step('signs in with an app password', async () => {
    $('.welcome .btn-primary').click()
    await until('the sign-in dialog', () => $('.modal #server-url'))
    // The link under the form switches to signing in with an app password
    $$('.modal .btn-link').at(-1).click()
    await until('the app password field', () => $('.modal #apppw'))
    type($('#server-url'), E2E.server)
    type($('#login'), 'alice')
    type($('#apppw'), 'e2e-app-password')
    await sleep(100)
    $('.modal form').requestSubmit()
    await until('the dialog to close', () => !$('.modal'), 20000)
  })

  await step('the conversation list renders', async () => {
    await until('the seeded conversations', () => roomNamed('Town Square') && roomNamed('Engineering'))
    return $$('.sidebar-item').length
  })

  await step('a conversation opens and shows its messages', async () => {
    roomNamed('Town Square').click()
    await until('the conversation header', () => text($('.ch-title')) === 'Town Square')
    await until('its messages', () => $$('.post-list [data-message-id]').length >= 5)
    if (!text($('.post-list')).includes('Good morning everyone')) throw new Error('first message missing')
    return $$('.post-list [data-message-id]').length
  })

  await step('a message is sent', async () => {
    const box = await until('the message box', () => $('.composer textarea'))
    box.focus()
    type(box, E2E.message)
    await sleep(100)
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    // Shown at once as pending, then as the message the server took
    await until(
      'the sent message from the server',
      () =>
        !$('.post.pending') && $$('.post-list [data-message-id]').some((e) => text(e).includes(E2E.message))
    )
    if (box.value) throw new Error('the message box was not emptied')
  })

  await step('Settings opens', async () => {
    const button = await until('the Settings button', () => $('.gh-icon-btn:has(svg.lucide-settings)'))
    button.click()
    await until('the settings pages', () => $$('.settings-nav button').length >= 3)
    const pages = $$('.settings-nav button').length
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await until('Settings to close', () => !$('.settings-nav'), 5000)
    return pages
  })

  // Whatever is still underway (the first sync of everything) gets a moment to fail
  await sleep(1500)
  return { steps, errors }
})()
