import { Editor, getSchema } from '@tiptap/core'
import { Node as PMNode, type Schema } from '@tiptap/pm/model'
import {
  prosemirrorToYXmlFragment,
  updateYFragment,
  yXmlFragmentToProseMirrorRootNode
} from '@tiptap/y-tiptap'
import { fromBase64, toBase64 } from 'lib0/buffer'
import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as syncProtocol from 'y-protocols/sync'
import * as Y from 'yjs'
import { docToMarkdown, markdownToHtml } from './markdown'
import { noteExtensions } from './schema'

// A note as a shared (Yjs) document, as Nextcloud Text keeps it: the document's elements in the "default"
// XML fragment, and changes sent as the messages of Yjs' own sync and awareness protocols, base64 encoded.

export const FIELD = 'default'
const MESSAGE_SYNC = 0
const MESSAGE_AWARENESS = 1

let schema: Schema | null = null

/** The schema of a note's document (Text's, see schema.ts) */
export const noteSchema = (): Schema => (schema ??= getSchema(noteExtensions()))

export const encode = (bytes: Uint8Array): string => toBase64(bytes)
export const decode = (text: string): Uint8Array => fromBase64(text)

/**
 * What a change holds that Hubbub's editor doesn't know (the names of blocks and marks only Text has).
 * Hubbub's editor would drop those for everyone, so a note with any stays with Text's own.
 */
export function unknownParts(update: Uint8Array, s: Schema = noteSchema()): string[] {
  const found = new Set<string>()
  for (const struct of Y.decodeUpdate(update).structs) {
    if (!(struct instanceof Y.Item)) continue
    const content = struct.content
    if (content instanceof Y.ContentType) {
      const type = content.type
      if (type instanceof Y.XmlElement && !s.nodes[type.nodeName]) found.add(type.nodeName)
    } else if (content instanceof Y.ContentFormat) {
      // Marks that may overlap themselves are kept as "name--hash"
      const name = content.key.split('--')[0]
      if (name !== 'ychange' && !s.marks[name]) found.add(name)
    }
  }
  return [...found]
}

/** A change to the document, as a sync message */
export function updateMessage(update: Uint8Array): string {
  const e = encoding.createEncoder()
  encoding.writeVarUint(e, MESSAGE_SYNC)
  syncProtocol.writeUpdate(e, update)
  return encode(encoding.toUint8Array(e))
}

/** A request for the whole document (a sync step 1 from nothing): the server answers with all it has */
export function queryMessage(): string {
  const e = encoding.createEncoder()
  encoding.writeVarUint(e, MESSAGE_SYNC)
  syncProtocol.writeSyncStep1(e, new Y.Doc())
  return encode(encoding.toUint8Array(e))
}

/** Where this editor's writer is and who they are (their awareness), as a message */
export function awarenessMessage(awareness: awarenessProtocol.Awareness): string {
  const e = encoding.createEncoder()
  encoding.writeVarUint(e, MESSAGE_AWARENESS)
  encoding.writeVarUint8Array(e, awarenessProtocol.encodeAwarenessUpdate(awareness, [awareness.clientID]))
  return encode(encoding.toUint8Array(e))
}

/**
 * A message from the server: a change to the document is returned (to check before it's applied), where
 * others are is applied to the awareness. Anything else (a request for state, which the server never
 * passes on) is left.
 */
export function readMessage(
  message: string,
  awareness: awarenessProtocol.Awareness,
  origin: unknown
): Uint8Array | null {
  const d = decoding.createDecoder(decode(message))
  const type = decoding.readVarUint(d)
  if (type === MESSAGE_SYNC) {
    const sync = decoding.readVarUint(d)
    if (sync === syncProtocol.messageYjsSyncStep2 || sync === syncProtocol.messageYjsUpdate)
      return decoding.readVarUint8Array(d)
    return null
  }
  if (type === MESSAGE_AWARENESS)
    awarenessProtocol.applyAwarenessUpdate(awareness, decoding.readVarUint8Array(d), origin)
  return null
}

/**
 * Markdown read into a document, as Text's editor reads it (setting it as content, so the writing
 * direction is set as Text sets it), with the empty paragraph Text ends a new document with
 */
export function markdownDoc(markdown: string): PMNode {
  const editor = new Editor({ element: document.createElement('div'), extensions: noteExtensions() })
  try {
    editor.commands.setContent(`${markdownToHtml(markdown)}<p/>`)
    return PMNode.fromJSON(editor.schema, editor.getJSON())
  } finally {
    editor.destroy()
  }
}

/**
 * A note's first shared document from its Markdown, as Text makes it: written by client 0, so that it's
 * the same wherever it's made (Text's editors each make it when they open a note no one has written in yet)
 */
export function initialState(markdown: string): Uint8Array {
  const base = new Y.Doc()
  base.clientID = 0
  prosemirrorToYXmlFragment(markdownDoc(markdown), base.getXmlFragment(FIELD))
  return Y.encodeStateAsUpdate(base)
}

/** The document as Markdown (only for a document without unknown parts: see unknownParts) */
export function docMarkdown(doc: Y.Doc): string {
  const fragment = doc.getXmlFragment(FIELD)
  if (!fragment.length) return ''
  return docToMarkdown(yXmlFragmentToProseMirrorRootNode(fragment, noteSchema()))
}

/**
 * Makes the document say what the Markdown says, by changing only what differs (a word typed in a
 * paragraph changes that word), so what others write meanwhile stays
 */
export function applyMarkdown(doc: Y.Doc, markdown: string, origin: unknown): void {
  const node = markdownDoc(markdown)
  doc.transact(() => {
    updateYFragment(doc, doc.getXmlFragment(FIELD), node, { mapping: new Map(), isOMark: new Map() })
  }, origin)
}

/** Whether a document's whole state holds anything */
export const isEmptyState = (update: Uint8Array): boolean => {
  const { structs, ds } = Y.decodeUpdate(update)
  return !structs.length && !ds.clients.size
}
