// A stand-in for Microsoft's sign-in and Microsoft Graph, for testing Hubbub's Microsoft 365 accounts without
// a real one (development builds only). The mock server serves it under /ms/:
//
//   PORT=8691 npm run mock-server
//   HUBBUB_MS_LOGIN_URL=http://127.0.0.1:8691/ms/login HUBBUB_MS_GRAPH_URL=http://127.0.0.1:8691/ms/graph/v1.0 npm run dev
//
// It signs in at once as "Alice Andersson" of the organization "Contoso" (any client ID), with the
// account's contacts and a company directory of a few hundred people (/users with $search, paging and
// pictures) and the people you work with (/me/people). Switches, as variables or POST /ms/mock?name=value:
//   MOCK_MS_PERSONAL=1   a personal (Outlook.com) account: its ID token names the consumers tenant
//   MOCK_MS_CONSENT=refuse   asking for User.ReadBasic.All is refused (needs an administrator's consent)
//   MOCK_MS_THROTTLE=n   every n-th directory request answers 429 with Retry-After: 1
//   MOCK_MS_MAIL=1       a few messages in the inbox (some replied to or forwarded); else it's empty
//   MOCK_MS_RULES=allow  inbox rules (messageRules) may be made without MailboxSettings.ReadWrite (as if given)
// Outlook's categories (labels, /me/outlook/masterCategories) need MailboxSettings.ReadWrite, as at Microsoft.

import { randomBytes } from 'node:crypto'
import { deflateSync } from 'node:zlib'

const WORK_TENANT = '72f988bf-0000-4000-8000-00000000c0de'
const CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad'
const DOMAIN = 'contoso.test'

const options = {
  personal: process.env.MOCK_MS_PERSONAL === '1',
  consent: process.env.MOCK_MS_CONSENT || 'allow',
  throttle: Number(process.env.MOCK_MS_THROTTLE || 0),
  mail: process.env.MOCK_MS_MAIL === '1',
  rules: process.env.MOCK_MS_RULES || 'scope'
}
/** Inbox rules made (blocked senders) */
const messageRules = []
/** What the stand-in was asked, for tests to look at (GET /ms/mock/log) */
const log = []
let directoryRequests = 0

// The directory: everyone in the organization (only the properties User.ReadBasic.All may read)
const FIRST = [
  'Adam',
  'Agnes',
  'Alva',
  'Anders',
  'Astrid',
  'Axel',
  'Bengt',
  'Birgitta',
  'Carl',
  'Dagny',
  'Ebba',
  'Elsa',
  'Emil',
  'Erik',
  'Frida',
  'Gustav',
  'Hanna',
  'Hugo',
  'Ingrid',
  'Isak',
  'Johan',
  'Karin',
  'Lars',
  'Lena',
  'Linnea',
  'Magnus',
  'Maja',
  'Nils',
  'Olof',
  'Pia',
  'Rut',
  'Sara',
  'Sven',
  'Tove',
  'Ulf',
  'Vera',
  'Viktor',
  'Wilma',
  'Yngve',
  'Åsa'
]
const LAST = ['Andersson', 'Berg', 'Dahl', 'Ek', 'Holm', 'Lind', 'Nyström', 'Öberg']
const fold = (s) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
const users = []
const idOf = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const addUser = (givenName, surname, mail) => {
  const n = users.length + 1
  users.push({
    id: idOf(n),
    displayName: `${givenName} ${surname}`.trim(),
    givenName,
    surname,
    mail,
    userPrincipalName: mail
  })
}
for (const l of LAST) for (const f of FIRST) addUser(f, l, `${fold(f)}.${fold(l)}@${DOMAIN}`)
// People also on the test Nextcloud (matched by address), and names that need care
addUser('Alice', 'Test', 'alice@example.test')
addUser('Bob', 'Test', 'bob@example.test')
addUser('Conan', 'O’Brien', `conan.obrien@${DOMAIN}`)
addUser('Dana "DJ"', 'Jones', `dana.jones@${DOMAIN}`)
addUser('Meeting room', 'Kilimanjaro', `room.kilimanjaro@${DOMAIN}`)
users.at(-1).givenName = null
users.at(-1).surname = null
users.at(-1).displayName = 'Meeting room Kilimanjaro'

const SELF = {
  displayName: 'Alice Andersson',
  mail: `alice.andersson@${DOMAIN}`,
  userPrincipalName: `alice.andersson@${DOMAIN}`
}

// The people Alice works with (People.Read): with job titles, departments, offices and phones
const DEPARTMENTS = ['Sales', 'Engineering', 'Support', 'Finance']
const people = users.slice(0, 24).map((u, i) => ({
  id: u.id,
  displayName: u.displayName,
  givenName: u.givenName,
  surname: u.surname,
  jobTitle: ['Account manager', 'Developer', 'Support engineer', 'Controller'][i % 4],
  department: DEPARTMENTS[i % 4],
  officeLocation: i % 2 ? 'Stockholm' : 'Karlskrona',
  companyName: 'Contoso',
  userPrincipalName: u.userPrincipalName,
  scoredEmailAddresses: [{ address: u.mail, relevanceScore: 24 - i }],
  phones: [
    { type: 'business', number: `+46 8 555 ${String(100 + i).padStart(3, '0')}` },
    ...(i % 3 ? [] : [{ type: 'mobile', number: `+46 70 555 ${String(100 + i).padStart(3, '0')}` }])
  ],
  personType: { class: 'Person', subclass: 'OrganizationUser' }
}))
people.splice(3, 0, {
  id: 'ext-1',
  displayName: 'Petra Partner',
  scoredEmailAddresses: [{ address: 'petra@partner.test', relevanceScore: 20 }],
  phones: [],
  personType: { class: 'Person', subclass: 'PersonalContact' }
})
people.push({
  id: 'group-1',
  displayName: 'All staff',
  scoredEmailAddresses: [{ address: `all@${DOMAIN}`, relevanceScore: 1 }],
  personType: { class: 'Group', subclass: 'UnifiedGroup' }
})

const contacts = [
  {
    id: 'c1',
    displayName: 'Kim Customer',
    givenName: 'Kim',
    surname: 'Customer',
    emailAddresses: [{ address: 'kim@customer.test' }],
    businessPhones: [],
    homePhones: [],
    categories: [],
    changeKey: 'k1'
  },
  {
    id: 'c2',
    displayName: 'Agnes Andersson',
    givenName: 'Agnes',
    surname: 'Andersson',
    emailAddresses: [{ address: `agnes.andersson@${DOMAIN}` }],
    businessPhones: [],
    homePhones: [],
    categories: [],
    changeKey: 'k2'
  }
]

// Tokens: which scopes each was given
const codes = new Map()
const tokens = new Map()
/** A refresh token says what was agreed to, so it still works after the stand-in restarts */
const refreshOf = (scopes) => `${b64url(JSON.stringify(scopes))}.${randomBytes(8).toString('hex')}`
const scopesOfRefresh = (token) => {
  try {
    const scopes = JSON.parse(Buffer.from(String(token).split('.')[0], 'base64url').toString())
    return Array.isArray(scopes) ? scopes : undefined
  } catch {
    return undefined
  }
}
const OIDC = new Set(['openid', 'profile', 'offline_access', 'email'])

const b64url = (s) => Buffer.from(s).toString('base64url')
const idToken = () =>
  `${b64url('{"alg":"none","typ":"JWT"}')}.${b64url(
    JSON.stringify({
      tid: options.personal ? CONSUMER_TENANT : WORK_TENANT,
      name: SELF.displayName,
      preferred_username: SELF.mail
    })
  )}.`

function json(res, body, status = 200, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
  res.end(JSON.stringify(body))
}
const graphError = (res, status, code, message, headers) =>
  json(res, { error: { code, message } }, status, headers)

/** A solid square PNG (a stand-in picture) */
function png(size, [r, g, b]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (buf) => {
    let c = 0xffffffff
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc(body))
    return Buffer.concat([len, body, sum])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([
    Buffer.from([0]),
    Buffer.from(Array.from({ length: size }, () => [r, g, b]).flat())
  ])
  const raw = Buffer.concat(Array.from({ length: size }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}
const COLORS = [
  [0x0f, 0x6c, 0xbd],
  [0xc4, 0x3e, 0x8a],
  [0x0a, 0x8a, 0x9c],
  [0x6b, 0x4d, 0xc4]
]

/** Every third person has a picture; of those, every second only the original (no small sizes) */
const photoOf = (n, small) =>
  n % 3 === 1 && !(small && n % 2 === 0) ? png(small ? 96 : 240, COLORS[n % 4]) : null

/**
 * Graph's $search on directory objects: "property:words" clauses joined by OR (or AND), each matching
 * when a word of the property starts with each of the words. A backslash escapes a quote.
 */
function searchMatcher(search) {
  const clauses = []
  const re = /"((?:[^"\\]|\\.)*)"\s*(OR|AND)?\s*/gy
  let m
  let joiner = 'OR'
  let at = 0
  while ((m = re.exec(search))) {
    at = re.lastIndex
    const body = m[1].replace(/\\(.)/g, '$1')
    const colon = body.indexOf(':')
    if (colon < 0) return null
    clauses.push({
      prop: body.slice(0, colon),
      terms: fold(body.slice(colon + 1))
        .split(/[\s.@_'’"-]+/)
        .filter(Boolean)
    })
    if (m[2]) joiner = m[2]
  }
  if (!clauses.length || at !== search.length) return null
  const words = (v) =>
    fold(String(v ?? ''))
      .split(/[\s.@_'’"-]+/)
      .filter(Boolean)
  const one = (u, c) =>
    c.terms.every(
      (t) => words(u[c.prop]).some((w) => w.startsWith(t)) || fold(String(u[c.prop] ?? '')).startsWith(t)
    )
  return (u) => (joiner === 'AND' ? clauses.every((c) => one(u, c)) : clauses.some((c) => one(u, c)))
}

function pick(obj, select) {
  if (!select) return obj
  const out = {}
  for (const k of select.split(',')) if (k in obj) out[k] = obj[k]
  return out
}

function scopesOf(req) {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]
  return token ? tokens.get(token) : undefined
}

async function bodyOf(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  return Buffer.concat(chunks).toString()
}

// The inbox (MOCK_MS_MAIL): from colleagues (some with pictures in the directory) and from outside; one
// replied to and one forwarded, as Exchange keeps it (PidTagLastVerbExecuted: 102 replied, 104 forwarded)
const LAST_VERB = 'Integer 0x1081'
const mailbox = (() => {
  const at = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString().replace(/\.\d+Z$/, 'Z')
  const person = (u) => ({ emailAddress: { name: u.displayName, address: u.mail } })
  const one = (n, from, subject, preview, hours, extra = {}) => ({
    id: `msg-${n}`,
    subject,
    from,
    sender: from,
    toRecipients: [{ emailAddress: { name: SELF.displayName, address: SELF.mail } }],
    ccRecipients: [],
    receivedDateTime: at(hours),
    isRead: true,
    isDraft: false,
    flag: { flagStatus: 'notFlagged' },
    hasAttachments: false,
    bodyPreview: preview,
    internetMessageId: `<msg-${n}@${DOMAIN}>`,
    conversationId: `conv-${n}`,
    parentFolderId: 'inbox',
    categories: [],
    importance: 'normal',
    verb: 0,
    ...extra
  })
  return [
    one(1, person(users[0]), 'Design review agenda', 'Here is the agenda for Thursday.', 1, {
      verb: 102,
      categories: ['Customer', 'Project X']
    }),
    one(2, person(users[3]), 'Quarterly numbers', 'The numbers for the quarter are in.', 3, {
      verb: 104,
      isRead: false
    }),
    one(
      3,
      { emailAddress: { name: 'Winter offers', address: 'news@shop.example' } },
      'Winter offers',
      'Ten percent off.',
      5,
      {
        isRead: false
      }
    ),
    one(4, person(users[1]), 'Lunch on Friday?', 'Thai place again?', 26, { categories: ['Customer'] }),
    one(5, person(users[1]), 'Re: Lunch on Friday?', 'Booked for four.', 25, {
      conversationId: 'conv-4',
      verb: 103
    })
  ]
})()

/** Outlook's categories: their names and colours (preset0…preset24) */
let nextCategory = 3
const masterCategories = [
  { id: 'cat-1', displayName: 'Customer', color: 'preset4' },
  { id: 'cat-2', displayName: 'Project X', color: 'preset7' },
  { id: 'cat-3', displayName: 'Red category', color: 'preset0' }
]

/** Messages with a category ($filter=categories/any(c:c eq 'Name')), unread only too */
function withCategory(list, filter) {
  const name = /categories\/any\(\w+:\w+ eq '((?:[^']|'')*)'\)/.exec(filter)?.[1]?.replace(/''/g, "'")
  let out = name === undefined ? list : list.filter((x) => x.categories.includes(name))
  if (/isRead eq false/.test(filter)) out = out.filter((x) => !x.isRead)
  return out
}

/** A message as Graph gives it: the fields asked for, and the extended property when expanded */
function messageOut(msg, q) {
  const { verb, ...rest } = msg
  const out = pick(rest, q.get('$select'))
  out.id = msg.id
  if ((q.get('$expand') ?? '').includes('singleValueExtendedProperties') && verb)
    out.singleValueExtendedProperties = [{ id: LAST_VERB, value: String(verb) }]
  return out
}

/** A page of a folder's messages: unread only ($filter), newest or oldest first ($orderby), $top at a time */
function messagePage(list, q, url, req) {
  const filter = q.get('$filter') ?? ''
  let out = list.filter((x) => !/isRead eq false/.test(filter) || !x.isRead)
  if (/flagStatus eq 'flagged'/.test(filter)) out = out.filter((x) => x.flag.flagStatus === 'flagged')
  const asc = /receivedDateTime asc/.test(q.get('$orderby') ?? '')
  out = [...out].sort((a, b) => (asc ? 1 : -1) * a.receivedDateTime.localeCompare(b.receivedDateTime))
  const top = Number(q.get('$top') || 10)
  const skip = Number(q.get('$skip') || 0)
  const next = new URL(`${url.pathname}${url.search}`, `http://${req.headers.host}`)
  next.searchParams.set('$skip', String(skip + top))
  return {
    value: out.slice(skip, skip + top).map((x) => messageOut(x, q)),
    ...(skip + top < out.length ? { '@odata.nextLink': next.toString() } : {})
  }
}

/** Handles /ms/… ; false when it isn't the stand-in's */
export async function microsoft(req, res, url) {
  const p = url.pathname
  const q = url.searchParams
  const m = req.method
  if (!p.startsWith('/ms/')) return false
  log.push({
    method: m,
    path: p,
    query: Object.fromEntries(q),
    consistency: req.headers.consistencylevel ?? null
  })
  if (log.length > 500) log.shift()

  // Switches for tests
  if (p === '/ms/mock' && m === 'POST') {
    if (q.has('personal')) options.personal = q.get('personal') === '1'
    if (q.has('consent')) options.consent = q.get('consent')
    if (q.has('throttle')) options.throttle = Number(q.get('throttle'))
    if (q.has('mail')) options.mail = q.get('mail') === '1'
    if (q.has('rules')) options.rules = q.get('rules')
    return (json(res, options), true)
  }
  if (p === '/ms/mock/log') return (json(res, log), true)

  // Signing in
  let r = /^\/ms\/login\/([\w.-]+)\/oauth2\/v2\.0\/(authorize|token)$/.exec(p)
  if (r && r[2] === 'authorize' && m === 'GET') {
    const back = new URL(q.get('redirect_uri'))
    const scopes = (q.get('scope') ?? '').split(/\s+/).filter(Boolean)
    back.searchParams.set('state', q.get('state') ?? '')
    if (options.consent === 'refuse' && scopes.some((s) => /^User\.ReadBasic\.All$/i.test(s))) {
      back.searchParams.set('error', 'consent_required')
      back.searchParams.set(
        'error_description',
        'AADSTS65001: The user or administrator has not consented to use the application with ID ' +
          `'${q.get('client_id')}' named 'Hubbub'. Send an interactive authorization request for this user and resource.\r\nTrace ID: 0`
      )
    } else {
      const code = randomBytes(12).toString('hex')
      codes.set(code, scopes)
      back.searchParams.set('code', code)
    }
    res.writeHead(302, { Location: back.toString() })
    res.end()
    return true
  }
  if (r && r[2] === 'token' && m === 'POST') {
    const form = new URLSearchParams(await bodyOf(req))
    let scopes
    if (form.get('grant_type') === 'authorization_code') {
      scopes = codes.get(form.get('code'))
      codes.delete(form.get('code'))
    } else if (form.get('grant_type') === 'refresh_token') {
      const had = scopesOfRefresh(form.get('refresh_token'))
      // Only what was agreed to can be asked for again
      const asked = (form.get('scope') ?? '').split(/\s+/).filter(Boolean)
      scopes =
        had && asked.every((s) => OIDC.has(s) || had.some((h) => h.toLowerCase() === s.toLowerCase()))
          ? had
          : undefined
    }
    if (!scopes) {
      json(
        res,
        { error: 'invalid_grant', error_description: 'AADSTS70008: The provided grant has expired.' },
        400
      )
      return true
    }
    const given = scopes.filter((s) => !OIDC.has(s))
    const access = randomBytes(16).toString('hex')
    const refresh = refreshOf(scopes)
    tokens.set(access, given)
    json(res, {
      token_type: 'Bearer',
      access_token: access,
      refresh_token: refresh,
      expires_in: 3600,
      scope: [...given, 'openid', 'profile', 'email'].join(' '),
      ...(scopes.includes('openid') ? { id_token: idToken() } : {})
    })
    return true
  }

  // Graph
  if (!p.startsWith('/ms/graph/v1.0/')) return (graphError(res, 404, 'NotFound', 'Not here'), true)
  const path = p.slice('/ms/graph/v1.0'.length)
  const scopes = scopesOf(req)
  if (!scopes) return (graphError(res, 401, 'InvalidAuthenticationToken', 'Access token is empty.'), true)
  const may = (s) => scopes.some((x) => x.toLowerCase() === s.toLowerCase())

  if (path === '/me' && m === 'GET') return (json(res, { id: 'self', ...SELF }), true)
  if (path === '/organization' && m === 'GET')
    return (json(res, { value: options.personal ? [] : [{ id: WORK_TENANT, displayName: 'Contoso' }] }), true)
  if (path === '/me/contacts' && m === 'GET') {
    if (!may('Contacts.ReadWrite'))
      return (graphError(res, 403, 'ErrorAccessDenied', 'Access is denied.'), true)
    return (json(res, { value: contacts }), true)
  }

  if (path === '/users' && m === 'GET') {
    if (options.personal || !may('User.ReadBasic.All'))
      return (
        graphError(
          res,
          403,
          'Authorization_RequestDenied',
          'Insufficient privileges to complete the operation.'
        ),
        true
      )
    directoryRequests++
    if (options.throttle && directoryRequests % options.throttle === 0)
      return (graphError(res, 429, 'TooManyRequests', 'Too many requests', { 'Retry-After': '1' }), true)
    const search = q.get('$search')
    if ((search || q.get('$count')) && req.headers.consistencylevel !== 'eventual')
      return (
        graphError(
          res,
          400,
          'Request_UnsupportedQuery',
          "Request with $search query parameter only works through MSGraph with a special request header: 'ConsistencyLevel: eventual'"
        ),
        true
      )
    let list = users
    if (search) {
      const match = searchMatcher(search)
      if (!match)
        return (
          graphError(
            res,
            400,
            'Request_UnsupportedQuery',
            'Syntax error: character is not valid at position.'
          ),
          true
        )
      list = list.filter(match)
    }
    if ((q.get('$orderby') ?? '').startsWith('displayName'))
      list = [...list].sort((a, b) => a.displayName.localeCompare(b.displayName, 'sv'))
    const top = Math.min(Number(q.get('$top') || 100), 999)
    const skip = Number(q.get('$skiptoken') || 0)
    const page = list.slice(skip, skip + top).map((u) => pick(u, q.get('$select')))
    // As Graph does, a whole address (the one asked at)
    const next = new URL(`${url.pathname}${url.search}`, `http://${req.headers.host}`)
    next.searchParams.set('$skiptoken', String(skip + top))
    return (
      json(res, {
        ...(q.get('$count') === 'true' ? { '@odata.count': list.length } : {}),
        value: page,
        ...(skip + top < list.length ? { '@odata.nextLink': next.toString() } : {})
      }),
      true
    )
  }

  r = /^\/users\/([^/]+)\/(photo|photos\/96x96)\/\$value$/.exec(path)
  if (r && m === 'GET') {
    if (!may('User.ReadBasic.All'))
      return (graphError(res, 403, 'ErrorAccessDenied', 'Access is denied.'), true)
    const n = users.findIndex((u) => u.id === decodeURIComponent(r[1])) + 1
    const image = n ? photoOf(n, r[2] !== 'photo') : null
    // Someone with only the original: no small sizes (as for a user without a mailbox)
    if (!image && n && photoOf(n, false))
      return (graphError(res, 404, 'ResourceNotFound', 'Resource could not be discovered.'), true)
    if (!image) return (graphError(res, 404, 'ImageNotFound', 'The photo wasn’t found.'), true)
    res.writeHead(200, { 'Content-Type': 'image/png' })
    res.end(image)
    return true
  }

  if (path === '/me/people' && m === 'GET') {
    if (!may('People.Read')) return (graphError(res, 403, 'ErrorAccessDenied', 'Access is denied.'), true)
    const term = fold((q.get('$search') ?? '').replace(/^"|"$/g, ''))
    const list = term
      ? people.filter((x) =>
          [x.displayName, ...(x.scoredEmailAddresses ?? []).map((e) => e.address)].some(
            (v) =>
              fold(v)
                .split(/[\s.@]+/)
                .some((w) => w.startsWith(term)) || fold(v).startsWith(term)
          )
        )
      : people
    return (
      json(res, { value: list.slice(0, Number(q.get('$top') || 10)).map((x) => pick(x, q.get('$select'))) }),
      true
    )
  }

  // Outlook's categories: listed, made, recoloured and taken away (renaming one isn't possible, as at Microsoft)
  if (/^\/me\/outlook\/masterCategories(\/|$)/.test(path)) {
    if (!may('MailboxSettings.ReadWrite'))
      return (
        graphError(res, 403, 'ErrorAccessDenied', 'Access is denied. Check credentials and try again.'),
        true
      )
    const id = decodeURIComponent(path.split('/')[4] ?? '')
    const found = masterCategories.find((c) => c.id === id)
    if (!id && m === 'GET') return (json(res, { value: masterCategories }), true)
    if (!id && m === 'POST') {
      const body = JSON.parse((await bodyOf(req)) || '{}')
      const name = String(body.displayName ?? '').trim()
      if (!name || masterCategories.some((c) => c.displayName.toLowerCase() === name.toLowerCase()))
        return (
          graphError(res, 409, 'ErrorDuplicateCategoryName', 'A category with this name already exists.'),
          true
        )
      const made = { id: `cat-${++nextCategory}`, displayName: name, color: String(body.color ?? 'none') }
      masterCategories.push(made)
      return (json(res, made, 201), true)
    }
    if (!found)
      return (graphError(res, 404, 'ErrorItemNotFound', 'The specified object was not found.'), true)
    if (m === 'GET') return (json(res, found), true)
    if (m === 'PATCH') {
      const body = JSON.parse((await bodyOf(req)) || '{}')
      if (body.displayName !== undefined && body.displayName !== found.displayName)
        return (graphError(res, 400, 'ErrorInvalidRequest', 'The displayName can’t be changed.'), true)
      if (body.color) found.color = String(body.color)
      return (json(res, found), true)
    }
    if (m === 'DELETE') {
      masterCategories.splice(masterCategories.indexOf(found), 1)
      res.writeHead(204)
      res.end()
      return true
    }
  }

  // Messages (with MOCK_MS_MAIL): changed (read, starred, replied) and read one by one
  if (/^\/me\/messages(\/|$)/.test(path)) {
    if (!may('Mail.ReadWrite')) return (graphError(res, 403, 'ErrorAccessDenied', 'Access is denied.'), true)
    const [, , , rawId, part] = path.split('/')
    if (!rawId && m === 'GET') {
      const conversation = /conversationId eq '([^']*)'/.exec(q.get('$filter') ?? '')?.[1]
      const list = withCategory(
        options.mail ? mailbox.filter((x) => !conversation || x.conversationId === conversation) : [],
        q.get('$filter') ?? ''
      )
      return (
        json(res, {
          value: list.slice(0, Number(q.get('$top') || 1000)).map((x) => messageOut(x, q)),
          ...(q.get('$count') === 'true' ? { '@odata.count': list.length } : {})
        }),
        true
      )
    }
    const msg = options.mail && mailbox.find((x) => x.id === decodeURIComponent(rawId ?? ''))
    if (!msg) return (graphError(res, 404, 'ErrorItemNotFound', 'The specified object was not found.'), true)
    if (m === 'PATCH' && !part) {
      const body = JSON.parse((await bodyOf(req)) || '{}')
      if (typeof body.isRead === 'boolean') msg.isRead = body.isRead
      if (body.flag?.flagStatus) msg.flag = { flagStatus: body.flag.flagStatus }
      if (Array.isArray(body.categories)) msg.categories = body.categories.map(String)
      for (const p of body.singleValueExtendedProperties ?? [])
        if (p.id?.toLowerCase() === LAST_VERB.toLowerCase()) msg.verb = Number(p.value)
      return (json(res, messageOut(msg, new URLSearchParams())), true)
    }
    // Moved to another folder (Junk Email, say)
    if (m === 'POST' && part === 'move') {
      const body = JSON.parse((await bodyOf(req)) || '{}')
      msg.parentFolderId = String(body.destinationId ?? msg.parentFolderId)
      return (json(res, messageOut(msg, new URLSearchParams()), 201), true)
    }
    if (m === 'GET' && part === '$value') {
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      res.end(
        `From: ${msg.from.emailAddress.name} <${msg.from.emailAddress.address}>\r\nTo: ${SELF.displayName} <${SELF.mail}>\r\n` +
          `Subject: ${msg.subject}\r\nMessage-ID: ${msg.internetMessageId}\r\nDate: ${new Date(msg.receivedDateTime).toUTCString()}\r\n` +
          `Content-Type: text/plain; charset=utf-8\r\n\r\n${msg.bodyPreview}\r\n`
      )
      return true
    }
    if (m === 'GET' && !part) return (json(res, messageOut(msg, q)), true)
    return (graphError(res, 400, 'ErrorInvalidRequest', 'Not in the stand-in'), true)
  }

  // Inbox rules: made and taken away (Outlook needs MailboxSettings.ReadWrite for them)
  const rule = /^\/me\/mailFolders\/inbox\/messageRules(?:\/([^/]+))?$/.exec(path)
  if (rule) {
    if (!may('MailboxSettings.ReadWrite') && options.rules !== 'allow')
      return (
        graphError(res, 403, 'ErrorAccessDenied', 'Access is denied. Check credentials and try again.'),
        true
      )
    if (m === 'GET' && !rule[1]) return (json(res, { value: messageRules }), true)
    if (m === 'POST' && !rule[1]) {
      const made = {
        id: `rule-${randomBytes(4).toString('hex')}`,
        ...JSON.parse((await bodyOf(req)) || '{}')
      }
      messageRules.push(made)
      return (json(res, made, 201), true)
    }
    const at = messageRules.findIndex((x) => x.id === decodeURIComponent(rule[1] ?? ''))
    if (m === 'DELETE' && at >= 0) {
      messageRules.splice(at, 1)
      res.writeHead(204)
      res.end()
      return true
    }
    return (
      graphError(res, 404, 'ErrorItemNotFound', 'The specified object was not found in the store.'),
      true
    )
  }

  // An empty mailbox, so Mail can be turned on (to write mail and see suggestions); with MOCK_MS_MAIL, a few
  // messages in the inbox
  if (m === 'GET' && /^\/me\/mailFolders(\/|$)/.test(path)) {
    if (!may('Mail.ReadWrite')) return (graphError(res, 403, 'ErrorAccessDenied', 'Access is denied.'), true)
    const inFolder = (id) => (options.mail ? mailbox.filter((x) => x.parentFolderId === id) : [])
    const folder = (id, displayName) => ({
      id,
      displayName,
      parentFolderId: 'root',
      childFolderCount: 0,
      unreadItemCount: inFolder(id).filter((x) => !x.isRead).length,
      totalItemCount: inFolder(id).length
    })
    if (path === '/me/mailFolders')
      return (
        json(res, {
          value: [
            folder('inbox', 'Inbox'),
            folder('sentitems', 'Sent Items'),
            folder('drafts', 'Drafts'),
            folder('junkemail', 'Junk Email')
          ]
        }),
        true
      )
    const listed = /^\/me\/mailFolders\/([^/]+)\/messages$/.exec(path)
    if (listed) return (json(res, messagePage(inFolder(decodeURIComponent(listed[1])), q, url, req)), true)
    if (/\/(messages|childFolders)(\/delta)?$/.test(path)) return (json(res, { value: [] }), true)
    const id = path.split('/')[3]
    return (json(res, folder(id, id)), true)
  }

  return (graphError(res, 404, 'ResourceNotFound', `Resource not found for the segment '${path}'.`), true)
}
