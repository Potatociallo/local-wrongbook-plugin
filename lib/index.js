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
const SHARED_DOWNLOAD = '/sdcard/Download/DSH-Go'

const DAY = 86_400_000
const INTERVALS = [1, 2, 4, 7, 15, 30]
const LIMITS = { subject: 40, title: 80, source: 60, points: 120, question: 1000, answer: 700, analysis: 1000, reason: 300 }
const DRAFT_KEYS = ['subject', 'title', 'source', 'points', 'question', 'answer', 'analysis', 'reason']
const FILTERS = ['all', 'todo', 'done']
const GROUP_BYS = ['subject', 'point']
const PAPER_LIMIT = 7600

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

function safePath(p) {
  return typeof p === 'string' && /^[A-Za-z0-9_\-./]{1,200}$/.test(p) && !p.split('/').includes('..') ? p : ''
}

function normalizeStored(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const now = Date.now()
  const createdAt = Number.isFinite(raw.createdAt) ? raw.createdAt : now
  const stage = Number.isInteger(raw.stage) && raw.stage >= 0 ? Math.min(raw.stage, INTERVALS.length - 1) : 0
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
    image: safePath(raw.image),
    diagram: safePath(raw.diagram),
    raw: typeof raw.raw === 'string' ? clip(raw.raw, 20000) : '',
    mastered: raw.mastered === true,
    dueAt: Number.isFinite(raw.dueAt) ? raw.dueAt : createdAt,
    stage,
    reviewCount: Number.isInteger(raw.reviewCount) && raw.reviewCount >= 0 ? raw.reviewCount : 0,
    lastReviewedAt: Number.isFinite(raw.lastReviewedAt) ? raw.lastReviewedAt : 0,
    createdAt,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
  }
}

function loadStore() {
  const stamp = fileStamp()
  if (store && stamp === storeStamp) return store
  store = { v: 1, dailyLimit: 5, reviewLog: [], items: [] }
  storeStamp = stamp
  if (!existsSync(DATA_FILE)) return store
  try {
    const parsed = JSON.parse(readFileSync(DATA_FILE, 'utf8'))
    if (Array.isArray(parsed?.items)) store.items = parsed.items.map(normalizeStored).filter(Boolean)
    if (Number.isInteger(parsed?.dailyLimit)) store.dailyLimit = Math.max(1, Math.min(parsed.dailyLimit, 20))
    if (Array.isArray(parsed?.reviewLog)) {
      store.reviewLog = parsed.reviewLog.filter((r) =>
        r && typeof r === 'object' && Number.isFinite(r.at) && typeof r.id === 'string' && (r.grade === 'right' || r.grade === 'wrong'),
      ).slice(-500)
    }
  } catch {
    try {
      copyFileSync(DATA_FILE, `${DATA_FILE}.broken-${Date.now()}`)
    } catch {}
  }
  return store
}

function saveStore() {
  const data = store ?? { v: 1, dailyLimit: 5, reviewLog: [], items: [] }
  mkdirSync(DATA_DIR, { recursive: true })
  const tmp = `${DATA_FILE}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
  renameSync(tmp, DATA_FILE)
  storeStamp = fileStamp()
}

function sortedItems() {
  return loadStore().items.slice().sort((a, b) => b.createdAt - a.createdAt)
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

function createItem(draft, extra = {}) {
  const now = Date.now()
  const item = normalizeStored({ id: makeId(), ...draft, ...extra, createdAt: now, updatedAt: now, dueAt: now })
  loadStore().items.push(item)
  return item
}

function deriveTitle(raw) {
  const line =
    String(raw)
      .split(/\r?\n/)
      .map((l) => l.replace(/^[\s#>*\-_`~]+/, '').replace(/^[题目题干正确答案标准答案解析解题思路我的错因错误原因]+[：:\s]*/, '').replace(/[*_`~]/g, '').trim())
      .find((l) => l !== '') ?? ''
  return clip(line, 30)
}

// Heuristic splitting of a pasted assistant answer into notebook fields.
function autoParse(raw) {
  const draft = emptyDraft()
  draft.raw = raw
  draft.title = deriveTitle(raw)
  const lines = String(raw).replace(/\r/g, '').split('\n')
  const keys = [
    ['question', /题目|题干|问题[：:]/],
    ['answer', /正确答案|标准答案|答案[：:]/],
    ['analysis', /解析|解题思路|解答[：:]/],
    ['reason', /我的错因|错因|错误原因|为什么错[：:]/],
    ['points', /知识点|考点[：:]/],
    ['source', /来源|出处[：:]/],
  ]
  const buckets = {}
  let current = 'question'
  for (const line of lines) {
    const trimmed = line.trim()
    const hit = keys.find(([, re]) => re.test(trimmed))
    if (hit && trimmed.length <= 40) {
      current = hit[0]
      if (!buckets[current]) buckets[current] = []
      const rest = trimmed.replace(keys.find(([k]) => k === current)[1], '').replace(/^[：:\s]+/, '').trim()
      if (rest) buckets[current].push(rest)
      continue
    }
    if (!buckets[current]) buckets[current] = []
    buckets[current].push(line)
  }
  for (const [key] of keys) {
    if (Array.isArray(buckets[key])) draft[key] = clean(buckets[key].join('\n'), LIMITS[key])
  }
  // When no explicit markers appeared, keep the whole answer in question and leave rest blank.
  if (!keys.some(([k]) => draft[k] !== '')) draft.question = clean(raw, LIMITS.question)
  return draft
}

function reviewStats() {
  const log = loadStore().reviewLog || []
  const total = log.length
  const right = log.filter((r) => r.grade === 'right').length
  const wrongById = new Map()
  for (const r of log) {
    if (r.grade === 'wrong') wrongById.set(r.id, (wrongById.get(r.id) || 0) + 1)
  }
  const repeatedList = loadStore().items
    .filter((i) => (wrongById.get(i.id) || 0) >= 2 && !i.mastered)
    .map((i) => ({ ...i, wrongCount: wrongById.get(i.id) }))
    .sort((a, b) => b.wrongCount - a.wrongCount)
  return { total, accuracy: total ? Math.round((right / total) * 100) : 0, repeated: repeatedList.length, repeatedList }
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
      tab: 'list',
      mode: 'list',
      itemId: null,
      query: '',
      filter: 'all',
      groupBy: 'subject',
      draft: null,
      draftId: null,
      autoParsed: false,
      confirmDelete: false,
      dailyLimit: loadStore().dailyLimit || 5,
      reviewQueue: [],
      reviewIndex: 0,
      reviewRevealed: false,
      reviewRight: 0,
      reviewWrong: 0,
      paper: { subject: '', point: '', mastery: 'all', count: 10, answers: false, ab: false },
      paperText: '',
      paperTruncated: false,
      animFrame: 0,
      animPlaying: true,
    }
    states.set(key, state)
  }
  return state
}

const FRAME_COUNT = 12
const FRAME_MS = 280

function animState(state) {
  const items = loadStore().items
  let item = state.mode === 'detail' ? items.find((i) => i.id === state.itemId) : null
  if (!item && state.tab === 'review' && state.mode === 'list') {
    item = items.find((i) => i.id === state.reviewQueue?.[state.reviewIndex])
  }
  const dir = item?.diagram
  const valid = typeof dir === 'string' && /^frames\/[A-Za-z0-9_-]{1,40}$/.test(dir)
  const frame = state.animFrame % FRAME_COUNT
  return {
    src: valid ? `asset:${dir}/f${String(frame).padStart(2, '0')}.png` : '',
    step: frame + 1,
  }
}

function snapshot(state) {
  const edit = state.mode === 'edit' && state.draft ? { ...state.draft } : null
  return { search: { query: state.query || '' }, edit, paper: { ...state.paper }, anim: animState(state) }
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

function shuffle(list) {
  const out = list.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomBytes(4).readUInt32BE(0) % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function paperSection(title, rows, withAnswers, budget) {
  const lines = [`## ${title}`, '']
  let used = lines.join('\n').length
  let truncated = false
  rows.forEach((item, i) => {
    const q = (item.question || item.title || item.raw || '').trim()
    let block = `${i + 1}. ${q}`
    if (withAnswers) {
      if (item.answer) block += `\n\n   答案：${item.answer.trim()}`
      if (item.analysis) block += `\n\n   解析：${item.analysis.trim()}`
    }
    if (used + block.length + 2 > budget) {
      truncated = true
      return
    }
    lines.push(block, '')
    used += block.length + 2
  })
  return { text: lines.join('\n').trimEnd(), truncated }
}

function stamp() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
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

    const goList = (state) => {
      state.mode = 'list'
      state.tab = 'list'
      state.itemId = null
      state.draft = null
      state.draftId = null
      state.autoParsed = false
      state.confirmDelete = false
    }

    dshGo.panel('wrongbook', {
      view: (scope, caps) => {
        const state = getState(scope)
        const items = sortedItems()
        let item = null
        if (state.mode === 'detail' || state.mode === 'edit') {
          item = state.itemId ? items.find((i) => i.id === state.itemId) ?? null : null
          if (state.mode === 'detail' && !item) goList(state)
        }
        return buildView({ state, items, caps, item, stats: reviewStats() })
      },
      data: (scope, emit) => {
        const state = getState(scope)
        emit(snapshot(state))
        const remove = addEmitter(scope, emit)
        const timer = setInterval(() => {
          const s = states.get(stateKey(scope))
          if (!s || !s.animPlaying || animState(s).src === '') return
          if (s.animFrame >= FRAME_COUNT - 1) {
            s.animPlaying = false
            broadcast(scope)
            return
          }
          s.animFrame += 1
          broadcast(scope)
        }, FRAME_MS)
        timer.unref?.()
        return () => {
          clearInterval(timer)
          remove()
        }
      },
      actions: {
        animToggle: (scope) => {
          const state = getState(scope)
          state.animPlaying = !state.animPlaying
          if (state.animPlaying && state.animFrame >= FRAME_COUNT - 1) state.animFrame = 0
          broadcast(scope)
          return { patch: snapshot(state) }
        },
        animStep: (scope) => {
          const state = getState(scope)
          state.animPlaying = false
          state.animFrame = (state.animFrame + 1) % FRAME_COUNT
          broadcast(scope)
          return { patch: snapshot(state) }
        },
        animReset: (scope) => {
          const state = getState(scope)
          state.animFrame = 0
          state.animPlaying = true
          broadcast(scope)
          return { patch: snapshot(state) }
        },
        setTab: (scope, event) => {
          const state = getState(scope)
          const tab = event.value?.value
          if (!['list', 'review', 'paper'].includes(tab)) return { toast: '没有这个页面' }
          goList(state)
          state.tab = tab
          return commit(scope, state)
        },
        search: (scope, event) => {
          const state = getState(scope)
          const values = event.value?.values
          const raw = values && typeof values === 'object' ? values['data.search.query'] : ''
          state.query = clean(raw, 60)
          state.tab = 'list'
          return commit(scope, state)
        },
        resetFilters: (scope) => {
          const state = getState(scope)
          state.query = ''
          state.filter = 'all'
          state.tab = 'list'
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
        openFromReview: (scope, event) => {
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
          state.autoParsed = false
          state.confirmDelete = false
          return commit(scope, state)
        },
        edit: (scope) => {
          const state = getState(scope)
          const item = loadStore().items.find((i) => i.id === state.itemId)
          if (!item) return { toast: '找不到这道错题' }
          state.draftId = item.id
          state.draft = draftFromItem(item)
          state.autoParsed = false
          state.mode = 'edit'
          state.confirmDelete = false
          return commit(scope, state)
        },
        back: (scope) => {
          const state = getState(scope)
          if (state.mode === 'edit' && state.draftId && loadStore().items.some((i) => i.id === state.draftId)) {
            state.mode = 'detail'
            state.itemId = state.draftId
          } else {
            goList(state)
          }
          state.draft = null
          state.draftId = null
          state.autoParsed = false
          return commit(scope, state)
        },
        saveAll: (scope, event) => {
          const state = getState(scope)
          if (state.mode !== 'edit' || !state.draft) return { toast: '当前不在编辑状态' }
          const values = event.value?.values
          if (values === null || typeof values !== 'object') return { toast: '没有收到内容' }
          for (const key of DRAFT_KEYS) {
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
            for (const key of DRAFT_KEYS) item[key] = state.draft[key]
            item.updatedAt = Date.now()
          }
          saveStore()
          state.mode = 'detail'
          state.draft = null
          state.draftId = null
          state.autoParsed = false
          broadcast(scope)
          refreshPanels()
          return { patch: snapshot(state), refresh: true, toast: '已保存' }
        },
        toggleMastered: (scope) => {
          const state = getState(scope)
          const item = loadStore().items.find((i) => i.id === state.itemId)
          if (!item) return { toast: '找不到这道错题' }
          const now = Date.now()
          item.mastered = !item.mastered
          item.dueAt = item.mastered ? now + INTERVALS[INTERVALS.length - 1] * DAY : now
          item.updatedAt = now
          saveStore()
          broadcast(scope)
          return { patch: snapshot(state), refresh: true, toast: item.mastered ? '已标为掌握' : '已标为没掌握' }
        },
        reviewToday: (scope) => {
          const state = getState(scope)
          const item = loadStore().items.find((i) => i.id === state.itemId)
          if (!item) return { toast: '找不到这道错题' }
          item.dueAt = Date.now()
          item.updatedAt = Date.now()
          saveStore()
          return { refresh: true, toast: '已排到今天复习' }
        },
        reviewDelay: (scope) => {
          const state = getState(scope)
          const id = state.mode === 'detail' ? state.itemId : state.reviewQueue?.[state.reviewIndex]
          const item = id ? loadStore().items.find((i) => i.id === id) : null
          if (item) {
            item.dueAt = Math.max(Date.now(), item.dueAt || Date.now()) + DAY
            item.updatedAt = Date.now()
            saveStore()
          }
          if (state.mode === 'review') {
            state.reviewIndex += 1
            state.reviewRevealed = false
          }
          broadcast(scope)
          return { patch: snapshot(state), refresh: true, toast: '已延后一天' }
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
          const removed = state.itemId
          const index = loadStore().items.findIndex((i) => i.id === removed)
          if (index >= 0) {
            loadStore().items.splice(index, 1)
            saveStore()
          }
          state.confirmDelete = false
          goList(state)
          state.reviewQueue = state.reviewQueue.filter((id) => id !== removed)
          broadcast(scope)
          refreshPanels()
          return { patch: snapshot(state), refresh: true, toast: '已删除这道错题' }
        },

        startReview: (scope) => {
          const state = getState(scope)
          const now = Date.now()
          const limit = loadStore().dailyLimit || 5
          const due = sortedItems()
            .filter((i) => !i.mastered && (i.dueAt || i.createdAt || 0) <= now)
            .sort((a, b) => (a.dueAt || a.createdAt) - (b.dueAt || b.createdAt))
            .slice(0, limit)
          state.tab = 'review'
          state.mode = 'list'
          state.reviewQueue = due.map((i) => i.id)
          state.reviewIndex = 0
          state.reviewRevealed = false
          state.reviewRight = 0
          state.reviewWrong = 0
          return commit(scope, state)
        },
        startReviewEarly: (scope) => {
          const state = getState(scope)
          const limit = loadStore().dailyLimit || 5
          const early = sortedItems()
            .filter((i) => !i.mastered)
            .sort((a, b) => (a.dueAt || a.createdAt) - (b.dueAt || b.createdAt))
            .slice(0, limit)
          state.tab = 'review'
          state.mode = 'list'
          state.reviewQueue = early.map((i) => i.id)
          state.reviewIndex = 0
          state.reviewRevealed = false
          state.reviewRight = 0
          state.reviewWrong = 0
          return commit(scope, state)
        },
        reviewReveal: (scope) => {
          const state = getState(scope)
          state.reviewRevealed = true
          return commit(scope, state)
        },
        reviewNext: (scope) => {
          const state = getState(scope)
          state.reviewIndex += 1
          state.reviewRevealed = false
          return commit(scope, state)
        },
        reviewGrade: (scope, event) => {
          const state = getState(scope)
          const right = event.value?.grade === 'right'
          const id = state.reviewQueue?.[state.reviewIndex]
          const item = id ? loadStore().items.find((i) => i.id === id) : null
          let message = right ? '已记一次做对' : '明天再复习'
          if (item) {
            const now = Date.now()
            item.stage = right ? Math.min(item.stage + 1, INTERVALS.length - 1) : 0
            item.dueAt = now + INTERVALS[item.stage] * DAY
            item.reviewCount += 1
            item.lastReviewedAt = now
            if (right && item.stage === INTERVALS.length - 1) item.mastered = true
            item.updatedAt = now
            loadStore().reviewLog.push({ at: now, id: item.id, grade: right ? 'right' : 'wrong', stage: item.stage })
            if (loadStore().reviewLog.length > 500) loadStore().reviewLog = loadStore().reviewLog.slice(-500)
            saveStore()
            message = right ? `下次 ${INTERVALS[item.stage]} 天后复习` : '明天再复习'
          }
          if (right) state.reviewRight += 1
          else state.reviewWrong += 1
          state.reviewIndex += 1
          state.reviewRevealed = false
          broadcast(scope)
          return { patch: snapshot(state), refresh: true, toast: message }
        },

        openPaper: (scope) => {
          const state = getState(scope)
          state.tab = 'paper'
          state.mode = 'list'
          state.paperText = ''
          state.paperTruncated = false
          return commit(scope, state)
        },
        makePaper: (scope, event) => {
          const state = getState(scope)
          const values = event.value?.values ?? {}
          const subject = typeof values['data.paper.subject'] === 'string' ? values['data.paper.subject'] : ''
          const point = clean(values['data.paper.point'], 40)
          const mastery = ['all', 'todo', 'done'].includes(values['data.paper.mastery']) ? values['data.paper.mastery'] : 'all'
          const rawCount = values['data.paper.count']
          const count = Number.isInteger(rawCount) ? Math.max(1, Math.min(rawCount, 30)) : 10
          const answers = values['data.paper.answers'] === true
          const ab = values['data.paper.ab'] === true
          state.paper = { subject, point, mastery, count, answers, ab }

          const pool = shuffle(sortedItems().filter((i) => {
            if (subject && (i.subject || '未分类') !== subject) return false
            if (mastery === 'todo' && i.mastered) return false
            if (mastery === 'done' && !i.mastered) return false
            if (point) {
              const hay = `${i.points} ${i.title} ${i.question}`.toLowerCase()
              if (!hay.includes(point.toLowerCase())) return false
            }
            return Boolean((i.question || i.title || i.raw || '').trim())
          }))
          if (pool.length === 0) {
            state.paperText = ''
            state.paperTruncated = false
            return { ...commit(scope, state), toast: '没有符合范围的题目' }
          }
          const a = pool.slice(0, count)
          const b = ab ? pool.slice(count, count * 2) : []
          const title = ['# 错题练习卷', `范围：${subject || '全部科目'}${point ? ` · 知识点含「${point}」` : ''}${mastery === 'todo' ? ' · 仅未掌握' : mastery === 'done' ? ' · 仅已掌握' : ''}`, ''].join('\n')
          const sections = []
          sections.push(paperSection(ab ? 'A 卷' : '题目', a, answers, PAPER_LIMIT - title.length))
          if (b.length > 0) sections.push(paperSection('B 卷', b, answers, PAPER_LIMIT - title.length))
          state.paperText = `${title}\n\n${sections.map((s) => s.text).join('\n\n')}`.slice(0, PAPER_LIMIT)
          state.paperTruncated = sections.some((s) => s.truncated)
          return commit(scope, state)
        },
        copyPaper: (scope) => {
          const state = getState(scope)
          if (!state.paperText) return { toast: '先生成卷子' }
          return { copy: state.paperText.slice(0, 8000), toast: '卷子已复制' }
        },
        exportPaper: (scope) => {
          const state = getState(scope)
          if (!state.paperText) return { toast: '先生成卷子' }
          const name = `错题卷-${stamp()}.md`
          const content = `# ${name}\n\n${state.paperText}\n`
          for (const dir of [SHARED_DOWNLOAD, join(DATA_DIR, 'papers')]) {
            try {
              mkdirSync(dir, { recursive: true })
              writeFileSync(join(dir, name), content, 'utf8')
              return { toast: dir === SHARED_DOWNLOAD ? '已导出到 下载/DSH-Go' : '已导出到错题本目录' }
            } catch {}
          }
          return { toast: '导出失败，可改用复制卷子' }
        },

        exportBackup: () => {
          const name = `错题本备份-${stamp()}.json`
          const content = JSON.stringify(loadStore(), null, 2)
          for (const dir of [SHARED_DOWNLOAD, DATA_DIR]) {
            try {
              mkdirSync(dir, { recursive: true })
              writeFileSync(join(dir, name), content, 'utf8')
              return { toast: '备份已导出到 下载/DSH-Go' }
            } catch {}
          }
          return { toast: '备份导出失败' }
        },
        importBackup: () => ({ type: 'pickFile', action: 'importBackup', maxFiles: 1 }),
      },
    })

    // File selection callback: falls back to the declared panel id's on(handler).
    dshGo.on('wrongbook', async (scope, event) => {
      if (event.action !== 'importBackup') return
      const value = event.value ?? {}
      if (value.status !== 'selected' || !Array.isArray(value.files) || value.files.length === 0) {
        return { toast: '已取消导入' }
      }
      let text
      try {
        text = Buffer.from(dshGo.readPickedFile(value.files[0].handle)).toString('utf8')
      } catch {
        return { toast: '读不到备份文件' }
      }
      let parsed
      try {
        parsed = JSON.parse(text)
      } catch {
        return { toast: '备份文件格式不对' }
      }
      if (!parsed || !Array.isArray(parsed.items)) return { toast: '这不是错题本备份' }
      const incoming = parsed.items.map(normalizeStored).filter(Boolean)
      if (incoming.length === 0) return { toast: '备份里没有错题' }
      const cur = loadStore()
      const existing = new Set(cur.items.map((i) => i.id))
      let added = 0
      for (const item of incoming) {
        if (existing.has(item.id)) continue
        cur.items.push(item)
        existing.add(item.id)
        added += 1
      }
      if (Array.isArray(parsed.reviewLog)) cur.reviewLog = parsed.reviewLog.slice(-500)
      if (Number.isInteger(parsed.dailyLimit)) cur.dailyLimit = Math.max(1, Math.min(parsed.dailyLimit, 20))
      saveStore()
      refreshPanels()
      return [{ type: 'refresh', id: 'wrongbook' }, { type: 'toast', text: `已恢复 ${added} 道新错题` }]
    })

    dshGo.on('save-message', (scope) => {
      const raw = typeof scope.message === 'string' ? scope.message.trim() : ''
      if (raw === '') return { toast: '这条消息里没有文字' }
      const stored = clip(raw, 20000)
      if (loadStore().items.some((item) => item.raw === stored)) return { toast: '这条已经存过了' }
      const draft = autoParse(stored)
      const item = createItem(draft, { raw: stored })
      saveStore()
      const state = getState(scope)
      state.tab = 'list'
      state.mode = 'edit'
      state.itemId = item.id
      state.draftId = item.id
      state.draft = draftFromItem(item)
      state.autoParsed = true
      broadcast(scope)
      refreshPanels()
      return [{ type: 'open', page: 'panel:wrongbook' }, { type: 'toast', text: '已存好并自动拆好，核对后保存' }]
    })
  })
}
