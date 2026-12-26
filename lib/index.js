// local-wrongbook: a small wrong-answer notebook for the dsh-go phone app.
// Data lives in $DSH_HOME/dsh-go/wrongbook/items.json on the host.

import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { buildView } from './view.js'

export const name = 'local-wrongbook'

const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const DATA_DIR = join(DSH_HOME, 'dsh-go', 'wrongbook')
const DATA_FILE = join(DATA_DIR, 'items.json')

const LIMITS = { subject: 40, title: 80, source: 60, points: 120, question: 1000, answer: 700, analysis: 1000, reason: 300 }
const GROUPS = {
  meta: ['subject', 'title', 'source', 'points'],
  question: ['question'],
  answer: ['answer'],
  analysis: ['analysis'],
  reason: ['reason'],
}
const DRAFT_KEYS = ['subject', 'title', 'source', 'points', 'question', 'answer', 'analysis', 'reason']
const FILTERS = ['all', 'todo', 'done']
const GROUP_BYS = ['subject', 'point']

const clip = (value, max) => [...String(value ?? '')].slice(0, max).join('')
const clean = (value, max) => (typeof value === 'string' ? clip(value.trim(), max) : '')

function makeId() {
  return `w${Date.now().toString(36)}${randomBytes(3).toString('hex')}`
}

let store = null
let storeStamp = ''

function fileStamp() {
  try {
    const s = statSync(DATA_FILE)
    return `${s.mtimeMs}:${s.size}`
  } catch {
    return 'missing'
  }
}

function normalizeStored(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const now = Date.now()
  const image = typeof raw.image === 'string' && /^[A-Za-z0-9_\-./]{1,200}$/.test(raw.image) && !raw.image.split('/').includes('..') ? raw.image : ''
  return {
    id: typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ? raw.id : makeId(),
    subject: clean(raw.subject, LIMITS.subject),
    title: clean(raw.title, LIMITS.title),
    question: clean(raw.question, LIMITS.question),
    answer: clean(raw.answer, LIMITS.answer),
    analysis: clean(raw.analysis, LIMITS.analysis),
    reason: clean(raw.reason, LIMITS.reason),
    points: clean(raw.points, LIMITS.points),
    source: clean(raw.source, LIMITS.source),
    image,
    raw: typeof raw.raw === 'string' ? clip(raw.raw, 20000) : '',
    mastered: raw.mastered === true,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
  }
}

function loadStore() {
  const stamp = fileStamp()
  if (store && stamp === storeStamp) return store
  store = { v: 1, items: [] }
  storeStamp = stamp
  if (!existsSync(DATA_FILE)) return store
  try {
    const parsed = JSON.parse(readFileSync(DATA_FILE, 'utf8'))
    if (Array.isArray(parsed?.items)) store.items = parsed.items.map(normalizeStored).filter(Boolean)
  } catch {
    // Keep the unreadable file aside so a later save never silently destroys it.
    try {
      copyFileSync(DATA_FILE, `${DATA_FILE}.broken-${Date.now()}`)
    } catch {}
  }
  return store
}

function saveStore() {
  const data = store ?? { v: 1, items: [] }
  mkdirSync(DATA_DIR, { recursive: true })
  const tmp = `${DATA_FILE}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
  renameSync(tmp, DATA_FILE)
  storeStamp = fileStamp()
}

function sortedItems() {
  return loadStore()
    .items.slice()
    .sort((a, b) => b.createdAt - a.createdAt)
}

function emptyDraft() {
  const draft = {}
  for (const key of DRAFT_KEYS) draft[key] = ''
  return draft
}

function draftFromItem(item) {
  const draft = {}
  for (const key of DRAFT_KEYS) draft[key] = typeof item[key] === 'string' ? item[key] : ''
  return draft
}

function createItem(draft) {
  const now = Date.now()
  const item = normalizeStored({ id: makeId(), ...draft, createdAt: now, updatedAt: now })
  loadStore().items.push(item)
  return item
}

function deriveTitle(raw) {
  const line =
    String(raw)
      .split(/\r?\n/)
      .map((l) => l.replace(/^[\s#>*\-_`~]+/, '').replace(/[*_`~]/g, '').trim())
      .find((l) => l !== '') ?? ''
  return clip(line, 30)
}

const states = new Map()
const emitters = new Map()

function stateKey(scope) {
  return typeof scope?.sessionId === 'string' && scope.sessionId !== '' ? scope.sessionId : 'global'
}

function getState(scope) {
  const key = stateKey(scope)
  let state = states.get(key)
  if (!state) {
    state = {
      mode: 'list',
      itemId: null,
      query: '',
      filter: 'all',
      groupBy: 'subject',
      draft: null,
      draftId: null,
      confirmDelete: false,
    }
    states.set(key, state)
  }
  return state
}

function snapshot(state) {
  const edit = state.mode === 'edit' && state.draft ? { ...state.draft } : null
  return { search: { query: state.query || '' }, edit }
}

function addEmitter(scope, emit) {
  const key = stateKey(scope)
  let set = emitters.get(key)
  if (!set) {
    set = new Set()
    emitters.set(key, set)
  }
  set.add(emit)
  return () => {
    set.delete(emit)
    if (set.size === 0) emitters.delete(key)
  }
}

function broadcast(scope) {
  const set = emitters.get(stateKey(scope))
  if (!set) return
  const data = snapshot(getState(scope))
  for (const emit of [...set]) emit(data)
}

export function apply(ctx) {
  loadStore()
  ctx.inject(['dshGo'], (ctx) => {
    const dshGo = ctx.dshGo

    const refreshPanels = () => {
      try {
        dshGo.refresh('wrongbook', {})
      } catch {}
    }

    const commit = (scope, state) => {
      broadcast(scope)
      return { patch: snapshot(state), refresh: true }
    }

    dshGo.panel('wrongbook', {
      view: (scope, caps) => {
        const state = getState(scope)
        const items = sortedItems()
        let item = null
        if (state.mode === 'detail' || state.mode === 'edit') {
          item = state.itemId ? items.find((i) => i.id === state.itemId) ?? null : null
          if (state.mode === 'detail' && !item) {
            state.mode = 'list'
            state.itemId = null
          }
        }
        return buildView({ state, items, caps, item })
      },
      data: (scope, emit) => {
        const state = getState(scope)
        emit(snapshot(state))
        return addEmitter(scope, emit)
      },
      actions: {
        search: (scope, event) => {
          const state = getState(scope)
          const values = event.value?.values
          const raw = values && typeof values === 'object' ? values['data.search.query'] : ''
          state.query = clean(raw, 60)
          state.mode = 'list'
          return commit(scope, state)
        },
        resetFilters: (scope) => {
          const state = getState(scope)
          state.query = ''
          state.filter = 'all'
          state.mode = 'list'
          return commit(scope, state)
        },
        setFilter: (scope, event) => {
          const state = getState(scope)
          const value = event.value?.value
          if (!FILTERS.includes(value)) return { toast: '没有这个筛选条件' }
          state.filter = value
          return commit(scope, state)
        },
        setGroupBy: (scope, event) => {
          const state = getState(scope)
          const value = event.value?.value
          if (!GROUP_BYS.includes(value)) return { toast: '没有这种分类方式' }
          state.groupBy = value
          return commit(scope, state)
        },
        open: (scope, event) => {
          const state = getState(scope)
          const item = loadStore().items.find((i) => i.id === event.value?.id)
          if (!item) return { toast: '这道错题已经不在了' }
          state.mode = 'detail'
          state.itemId = item.id
          state.confirmDelete = false
          return commit(scope, state)
        },
        add: (scope) => {
          const state = getState(scope)
          state.mode = 'edit'
          state.itemId = null
          state.draftId = null
          state.draft = emptyDraft()
          state.confirmDelete = false
          return commit(scope, state)
        },
        edit: (scope) => {
          const state = getState(scope)
          const item = loadStore().items.find((i) => i.id === state.itemId)
          if (!item) return { toast: '找不到这道错题' }
          state.draftId = item.id
          state.draft = draftFromItem(item)
          state.mode = 'edit'
          state.confirmDelete = false
          return commit(scope, state)
        },
        back: (scope) => {
          const state = getState(scope)
          if (state.mode === 'edit') {
            if (state.draftId && loadStore().items.some((i) => i.id === state.draftId)) {
              state.mode = 'detail'
              state.itemId = state.draftId
            } else {
              state.mode = 'list'
              state.itemId = null
            }
            state.draft = null
            state.draftId = null
          } else {
            state.mode = 'list'
            state.itemId = null
          }
          state.confirmDelete = false
          return commit(scope, state)
        },
        finish: (scope) => {
          const state = getState(scope)
          if (state.mode === 'edit') {
            if (state.draftId && loadStore().items.some((i) => i.id === state.draftId)) {
              state.mode = 'detail'
              state.itemId = state.draftId
            } else {
              state.mode = 'list'
              state.itemId = null
            }
            state.draft = null
            state.draftId = null
          }
          state.confirmDelete = false
          return commit(scope, state)
        },
        toggleMastered: (scope) => {
          const state = getState(scope)
          const item = loadStore().items.find((i) => i.id === state.itemId)
          if (!item) return { toast: '找不到这道错题' }
          item.mastered = !item.mastered
          item.updatedAt = Date.now()
          saveStore()
          broadcast(scope)
          return {
            patch: snapshot(state),
            refresh: true,
            toast: item.mastered ? '已标为掌握' : '已标为没掌握',
          }
        },
        delete: (scope) => {
          const state = getState(scope)
          if (!loadStore().items.some((i) => i.id === state.itemId)) return { toast: '找不到这道错题' }
          state.confirmDelete = true
          return commit(scope, state)
        },
        deleteConfirm: (scope, event) => {
          const state = getState(scope)
          if (event.value?.confirmed !== true) {
            state.confirmDelete = false
            return commit(scope, state)
          }
          const index = loadStore().items.findIndex((i) => i.id === state.itemId)
          if (index >= 0) {
            loadStore().items.splice(index, 1)
            saveStore()
          }
          state.confirmDelete = false
          state.mode = 'list'
          state.itemId = null
          state.draft = null
          state.draftId = null
          broadcast(scope)
          refreshPanels()
          return { patch: snapshot(state), refresh: true, toast: '已删除这道错题' }
        },
        saveField: (scope, event) => {
          const state = getState(scope)
          if (state.mode !== 'edit' || !state.draft) return { toast: '当前不在编辑状态' }
          const field = event.value?.field
          const keys = GROUPS[field]
          const values = event.value?.values
          if (!Array.isArray(keys) || values === null || typeof values !== 'object') return { toast: '没有收到内容' }
          for (const key of keys) {
            const raw = values[`data.edit.${key}`]
            if (typeof raw !== 'string') return { toast: '没有收到内容' }
            state.draft[key] = clean(raw, LIMITS[key])
          }
          let item = state.draftId ? loadStore().items.find((i) => i.id === state.draftId) : null
          if (!item) {
            item = createItem(state.draft)
            state.draftId = item.id
            state.itemId = item.id
          } else {
            for (const key of keys) item[key] = state.draft[key]
            item.updatedAt = Date.now()
          }
          saveStore()
          broadcast(scope)
          return { patch: snapshot(state), toast: '已保存' }
        },
      },
    })

    dshGo.on('save-message', (scope) => {
      const raw = typeof scope.message === 'string' ? scope.message.trim() : ''
      if (raw === '') return { toast: '这条消息里没有文字' }
      const stored = clip(raw, 20000)
      if (loadStore().items.some((item) => item.raw === stored)) return { toast: '这条已经存过了' }
      const now = Date.now()
      loadStore().items.push(
        normalizeStored({ id: makeId(), raw: stored, title: deriveTitle(stored), createdAt: now, updatedAt: now }),
      )
      saveStore()
      refreshPanels()
      return { toast: '已存进错题本' }
    })
  })
}
