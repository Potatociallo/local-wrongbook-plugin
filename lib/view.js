// Builds the view tree for the wrongbook panel. The host passes the current
// per-panel state and the saved items; everything here is plain JSON.

const MAX_ROWS = 40
const MAX_GROUPS = 10

const clip = (value, max) => {
  const chars = [...String(value ?? '')]
  return chars.length > max ? `${chars.slice(0, Math.max(0, max - 1)).join('')}…` : chars.join('')
}

function firstLine(text) {
  const line = String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s#>*\-_`~]+/, '').replace(/[*_`~]/g, '').trim())
    .find((l) => l !== '')
  return line ?? ''
}

function itemTitle(item) {
  return clip(item.title || firstLine(item.question) || firstLine(item.raw) || '未命名错题', 40)
}

function splitPoints(points) {
  const seen = new Set()
  const out = []
  for (const part of String(points ?? '').split(/[,，、;；\n]+/)) {
    const p = part.trim()
    if (p === '' || seen.has(p)) continue
    seen.add(p)
    out.push(p)
    if (out.length >= 8) break
  }
  return out
}

function subtitleFor(item, groupBy) {
  const parts = groupBy === 'point' ? [item.subject || '未分类', item.source] : [item.points, item.source]
  const line = parts.filter((p) => typeof p === 'string' && p.trim() !== '').join(' · ')
  return clip(line || '还没填来源和知识点', 50)
}

function matchesQuery(item, query) {
  if (query === '') return true
  const hay = [item.title, item.subject, item.question, item.answer, item.analysis, item.reason, item.points, item.source, item.raw]
    .join('\n')
    .toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => hay.includes(term))
}

function filterItems(items, state) {
  return items.filter((item) => {
    if (state.filter === 'todo' && item.mastered) return false
    if (state.filter === 'done' && !item.mastered) return false
    return matchesQuery(item, state.query)
  })
}

function groupItems(items, groupBy) {
  const map = new Map()
  for (const item of items) {
    const keys = groupBy === 'point' ? (splitPoints(item.points).length > 0 ? splitPoints(item.points) : ['未标知识点']) : [item.subject || '未分类']
    for (const key of keys) {
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(item)
    }
  }
  return [...map.entries()]
    .map(([label, list]) => ({ label, items: list }))
    .sort((a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label, 'zh'))
}

function listView(state, items) {
  const todo = items.filter((i) => !i.mastered).length
  const done = items.length - todo
  const children = [
    {
      type: 'grid',
      columns: 3,
      children: [
        { type: 'metric', label: '错题', value: items.length },
        { type: 'metric', label: '未掌握', value: todo, tone: todo > 0 ? 'warn' : 'good' },
        { type: 'metric', label: '已掌握', value: done, tone: 'good' },
      ],
    },
    {
      type: 'form',
      submit: 'search',
      submitLabel: '搜索',
      children: [
        { type: 'textField', label: '搜索错题', bind: 'data.search.query', placeholder: '题目、知识点、来源', maxLength: 60 },
      ],
    },
    {
      type: 'options',
      id: 'setFilter',
      selected: state.filter,
      options: [
        { label: '全部', value: 'all' },
        { label: '未掌握', value: 'todo' },
        { label: '已掌握', value: 'done' },
      ],
    },
    {
      type: 'options',
      id: 'setGroupBy',
      selected: state.groupBy,
      options: [
        { label: '按科目', value: 'subject' },
        { label: '按知识点', value: 'point' },
      ],
    },
  ]

  if (items.length === 0) {
    children.push({
      type: 'emptyState',
      title: '错题本还是空的',
      message: '长按一条助手回复，点「存进错题本」；也可以点下面手动添加。',
      icon: 'book',
      action: { label: '添加错题', action: 'add' },
    })
    return { v: 2, type: 'stack', title: '错题本', accent: 'app', style: { gap: 'M' }, children }
  }

  const filtered = filterItems(items, state)
  if (filtered.length === 0) {
    children.push({ type: 'callout', tone: 'info', text: '没有符合条件的错题。' })
    children.push({
      type: 'actions',
      items: [
        { label: '添加错题', action: 'add', icon: 'add' },
        { label: '清除搜索和筛选', action: 'resetFilters' },
      ],
    })
    return { v: 2, type: 'stack', title: '错题本', accent: 'app', style: { gap: 'M' }, children }
  }

  const groups = groupItems(filtered, state.groupBy).slice(0, MAX_GROUPS)
  let shown = 0
  for (const group of groups) {
    if (shown >= MAX_ROWS) break
    const rows = group.items.slice(0, MAX_ROWS - shown)
    children.push({ type: 'text', text: `${clip(group.label, 30)} · ${group.items.length} 题`, style: { size: 'subtitle', weight: 'semibold' } })
    children.push({
      type: 'list',
      items: rows.map((item) => ({
        title: itemTitle(item),
        subtitle: subtitleFor(item, state.groupBy),
        trailing: item.mastered ? '已掌握' : '未掌握',
        tone: item.mastered ? 'good' : 'warn',
        icon: 'book',
        action: { id: 'open', args: { id: item.id } },
      })),
    })
    shown += rows.length
  }
  if (shown < filtered.length) {
    children.push({ type: 'callout', tone: 'info', text: `还有 ${filtered.length - shown} 道没显示，用搜索或筛选缩小范围。` })
  }
  const actions = [{ label: '添加错题', action: 'add', icon: 'add' }]
  if (state.query !== '' || state.filter !== 'all') actions.push({ label: '清除搜索和筛选', action: 'resetFilters' })
  children.push({ type: 'actions', items: actions })
  return { v: 2, type: 'stack', title: '错题本', accent: 'app', style: { gap: 'M' }, children }
}

function section(label, value) {
  const content = typeof value === 'string' ? value.trim() : ''
  return {
    type: 'stack',
    style: { gap: 'S' },
    children: [
      { type: 'text', text: label, style: { size: 'caption', weight: 'semibold', color: 'gray' } },
      content === ''
        ? { type: 'text', text: '还没填，点「编辑」补充', tone: 'muted', style: { size: 'body' } }
        : { type: 'text', text: clip(content, 2000), style: { size: 'body' } },
    ],
  }
}

function safeImagePath(image) {
  return typeof image === 'string' && image !== '' && /^[A-Za-z0-9_\-./]+$/.test(image) && !image.split('/').includes('..')
}

function detailView(state, item) {
  const children = [
    {
      type: 'actions',
      items: [
        { label: '返回列表', action: 'back', icon: 'list' },
        { label: '编辑', action: 'edit', icon: 'edit' },
      ],
    },
    { type: 'text', text: itemTitle(item), style: { size: 'title', weight: 'bold' } },
    {
      type: 'row',
      children: [
        { type: 'tag', text: item.subject || '未分类' },
        { type: 'tag', text: item.mastered ? '已掌握' : '未掌握', tone: item.mastered ? 'good' : 'warn' },
        ...(item.source ? [{ type: 'tag', text: clip(item.source, 20), tone: 'muted' }] : []),
      ],
    },
    { type: 'divider' },
    section('题目', item.question),
    section('正确答案', item.answer),
    section('解析', item.analysis),
    section('我的错因', item.reason),
    section('知识点', item.points),
    section('来源', item.source),
  ]
  if (safeImagePath(item.image)) {
    children.push({
      type: 'stack',
      style: { gap: 'S' },
      children: [
        { type: 'text', text: '原题照片', style: { size: 'caption', weight: 'semibold', color: 'gray' } },
        { type: 'image', src: `asset:${item.image}`, alt: '原题照片' },
      ],
    })
  }
  if (item.raw) {
    children.push({
      type: 'collapsible',
      label: '原始回复',
      children: [{ type: 'codeBlock', code: String(item.raw).slice(0, 8000) }],
    })
  }
  if (state.confirmDelete) {
    children.push({ type: 'callout', tone: 'warn', text: '确定删除这道错题？删除后无法恢复。' })
    children.push({ type: 'confirm', id: 'deleteConfirm', confirmLabel: '删除', cancelLabel: '取消' })
  }
  children.push({
    type: 'actions',
    items: [
      { label: item.mastered ? '标为未掌握' : '标为已掌握', action: 'toggleMastered', icon: item.mastered ? 'refresh' : 'check' },
      { label: '删除', action: 'delete', icon: 'delete' },
    ],
  })
  return { v: 2, type: 'stack', title: '错题本', accent: 'app', style: { gap: 'M' }, children }
}

function editForm(label, field, submitLabel, children) {
  return { type: 'form', label, submit: { id: 'saveField', args: { field } }, submitLabel, children }
}

function editInput(label, key, extra = {}) {
  return { type: 'textField', label, bind: `data.edit.${key}`, ...extra }
}

function editView(state, draft) {
  const isNew = !state.draftId
  const children = [
    {
      type: 'actions',
      items: [
        { label: '完成', action: 'finish', icon: 'check' },
        { label: '返回', action: 'back', icon: 'reply' },
      ],
    },
    { type: 'text', text: isNew ? '新错题' : '编辑错题', style: { size: 'title', weight: 'bold' } },
    { type: 'callout', tone: 'info', text: '每改完一块，点下面的「保存…」；没保存就返回，这次的修改会丢掉。' },
    editForm('基本信息', 'meta', '保存基本信息', [
      editInput('科目', 'subject', { placeholder: '化学、物理…', maxLength: 40 }),
      editInput('标题', 'title', { placeholder: '方便在列表里认出这道题', maxLength: 80 }),
      editInput('来源', 'source', { placeholder: '哪张卷子、第几题', maxLength: 60 }),
      editInput('知识点', 'points', { placeholder: '多个用顿号或逗号隔开', maxLength: 120 }),
    ]),
    editForm('题目', 'question', '保存题目', [
      editInput('题目内容', 'question', { multiline: true, maxLines: 8, maxLength: 1000, placeholder: '题干写在这里' }),
    ]),
    editForm('正确答案', 'answer', '保存答案', [
      editInput('正确答案', 'answer', { multiline: true, maxLines: 4, maxLength: 700, placeholder: '标准答案' }),
    ]),
    editForm('解析', 'analysis', '保存解析', [
      editInput('解析 / 解题思路', 'analysis', { multiline: true, maxLines: 8, maxLength: 1000, placeholder: '一步一步怎么解' }),
    ]),
    editForm('我的错因', 'reason', '保存错因', [
      editInput('我的错因', 'reason', { multiline: true, maxLines: 4, maxLength: 300, placeholder: '当时为什么错，下次注意什么' }),
    ]),
  ]
  return { v: 2, type: 'stack', title: '错题本', accent: 'app', style: { gap: 'M' }, children }
}

function legacyView(items) {
  const children = [{ type: 'callout', tone: 'info', text: '请更新 App 后使用错题本的编辑和搜索功能。' }]
  if (items.length === 0) {
    children.push({ type: 'text', text: '错题本还是空的。', tone: 'muted' })
  } else {
    children.push({
      type: 'list',
      items: items.slice(0, 50).map((item) => ({
        title: itemTitle(item),
        subtitle: subtitleFor(item, 'subject'),
        trailing: item.mastered ? '已掌握' : '未掌握',
      })),
    })
  }
  return { type: 'stack', title: '错题本', children }
}

export function buildView({ state, items, caps, item }) {
  const supportsV2 = Array.isArray(caps?.components) && caps.components.includes('form') && caps.components.includes('textField')
  if (!supportsV2) return legacyView(items)
  if (state.mode === 'detail' && item) return detailView(state, item)
  if (state.mode === 'edit') return editView(state, state.draft ?? {})
  return listView(state, items)
}
