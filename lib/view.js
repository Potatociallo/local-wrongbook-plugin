// Builds the view tree for the wrongbook panel. Plain JSON, no host dependencies.

const MAX_ROWS = 40
const MAX_GROUPS = 10

const clip = (value, max) => {
  const chars = [...String(value ?? '')]
  return chars.length > max ? `${chars.slice(0, Math.max(0, max - 1)).join('')}…` : chars.join('')
}

function firstLine(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s#>*\-_`~]+/, '').replace(/[*_`~]/g, '').trim())
    .find((l) => l !== '') ?? ''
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
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((term) => hay.includes(term))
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

const dueOf = (i, now) => (i.dueAt || i.createdAt || 0) <= now
const dueCount = (items, now) => items.filter((i) => !i.mastered && dueOf(i, now)).length

function tabs(active, due = 0) {
  return {
    type: 'options',
    id: 'setTab',
    selected: active,
    options: [
      { label: '错题', value: 'list' },
      { label: due > 0 ? `复习（${due}）` : '复习', value: 'review' },
      { label: '组卷', value: 'paper' },
    ],
  }
}

const root = (title, children) => ({ v: 2, type: 'stack', title, accent: 'app', style: { gap: 'M' }, children })

function listView(state, items, caps) {
  const now = Date.now()
  const todo = items.filter((i) => !i.mastered).length
  const due = dueCount(items, now)
  const children = [
    tabs('list', due),
    { type: 'text', text: `共 ${items.length} 题 · 待复习 ${due} · 已掌握 ${items.length - todo}`, tone: 'muted', style: { size: 'caption' } },
    { type: 'actions', items: [
      { label: '添加错题', action: 'add', icon: 'add' },
      { label: '导出备份', action: 'exportBackup', icon: 'download' },
      ...(caps?.features?.includes('files') ? [{ label: '导入备份', action: 'importBackup', icon: 'folder-open' }] : []),
    ] },
    {
      type: 'form',
      submit: 'search',
      submitLabel: '搜索',
      children: [
        { type: 'textField', label: '搜索错题', bind: 'data.search.query', placeholder: '题目、知识点、来源', maxLength: 60 },
      ],
    },
    { type: 'options', id: 'setFilter', selected: state.filter, options: [
      { label: '全部', value: 'all' }, { label: '未掌握', value: 'todo' }, { label: '已掌握', value: 'done' },
    ] },
    { type: 'options', id: 'setGroupBy', selected: state.groupBy, options: [
      { label: '按科目', value: 'subject' }, { label: '按知识点', value: 'point' },
    ] },
  ]

  if (!caps?.features?.includes('files')) {
    children.push({ type: 'callout', tone: 'info', text: '当前 App 不支持导入备份，可先导出保存。' })
  }
  if (items.length === 0) {
    children.push({
      type: 'emptyState',
      title: '错题本还是空的',
      message: '长按一条助手回复，点「存进错题本」；也可以点上面手动添加。',
      icon: 'book',
      action: { label: '添加错题', action: 'add' },
    })
    return root('错题本', children)
  }

  const filtered = filterItems(items, state)
  if (filtered.length === 0) {
    children.push({ type: 'callout', tone: 'info', text: '没有符合条件的错题。' })
    children.push({ type: 'actions', items: [{ label: '清除搜索和筛选', action: 'resetFilters' }] })
    return root('错题本', children)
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
        trailing: item.mastered ? '已掌握' : dueOf(item, now) ? '待复习' : '未掌握',
        tone: item.mastered ? 'good' : dueOf(item, now) ? 'warn' : undefined,
        icon: 'book',
        action: { id: 'open', args: { id: item.id } },
      })),
    })
    shown += rows.length
  }
  if (shown < filtered.length) {
    children.push({ type: 'callout', tone: 'info', text: `还有 ${filtered.length - shown} 道没显示，用搜索或筛选缩小范围。` })
  }
  if (state.query !== '' || state.filter !== 'all') {
    children.push({ type: 'actions', items: [{ label: '清除搜索和筛选', action: 'resetFilters' }] })
  }
  return root('错题本', children)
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

function diagramBlock(item) {
  if (typeof item.diagram !== 'string' || !/^frames\/[A-Za-z0-9_-]{1,40}$/.test(item.diagram)) return []
  return [
    { type: 'image', src: { $: 'data.anim.src' }, alt: '分步演示', caption: '分步演示' },
    { type: 'metric', label: '演示步骤', value: { $: 'data.anim.step' }, caption: '共 12 步' },
    {
      type: 'actions',
      items: [
        { label: '暂停 / 播放', action: 'animToggle' },
        { label: '下一步', action: 'animStep' },
        { label: '从头播放', action: 'animReset' },
      ],
    },
  ]
}

function dateText(ts) {
  if (!Number.isFinite(ts)) return '—'
  const d = new Date(ts)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

function detailView(state, item) {
  const children = [
    { type: 'actions', items: [
      { label: '返回', action: 'back', icon: 'list' },
      { label: '编辑', action: 'edit', icon: 'edit' },
      { label: item.mastered ? '标为未掌握' : '标为已掌握', action: 'toggleMastered', icon: item.mastered ? 'refresh' : 'check' },
      { label: '删除', action: 'delete', icon: 'delete' },
    ] },
    { type: 'text', text: itemTitle(item), style: { size: 'title', weight: 'bold' } },
    { type: 'row', children: [
      { type: 'tag', text: item.subject || '未分类' },
      { type: 'tag', text: item.mastered ? '已掌握' : '未掌握', tone: item.mastered ? 'good' : 'warn' },
      ...(item.source ? [{ type: 'tag', text: clip(item.source, 20), tone: 'muted' }] : []),
    ] },
    ...diagramBlock(item),
    section('题目', item.question || item.raw),
    { type: 'collapsible', label: '正确答案', children: [section('正确答案', item.answer)] },
    { type: 'collapsible', label: '解析', children: [section('解析', item.analysis)] },
    { type: 'collapsible', label: '我的错因', children: [section('我的错因', item.reason)] },
    { type: 'keyValue', items: [
      ['知识点', item.points || '—'],
      ['下次复习', dateText(item.dueAt)],
      ['间隔档位', `${(item.stage || 0) + 1}/6`],
      ['复习次数', item.reviewCount || 0],
    ] },
    { type: 'actions', items: [
      { label: '提前到今天', action: 'reviewToday', icon: 'today' },
      { label: '延后一天', action: 'reviewDelay', icon: 'clock' },
    ] },
  ]
  if (item.raw && item.question) {
    children.push({ type: 'collapsible', label: '原始回复', children: [{ type: 'codeBlock', code: String(item.raw).slice(0, 8000) }] })
  }
  if (state.confirmDelete) {
    children.push({ type: 'callout', tone: 'warn', text: '确定删除这道错题？删除后无法恢复。' })
    children.push({ type: 'confirm', id: 'deleteConfirm', confirmLabel: '删除', cancelLabel: '取消' })
  }
  return root('错题详情', children)
}

function editView(state) {
  const isNew = !state.draftId
  return root(isNew ? '新错题' : '编辑错题', [
    { type: 'actions', items: [
      { label: '全部保存', action: 'saveAll', icon: 'save' },
      { label: '返回', action: 'back', icon: 'reply' },
    ] },
    { type: 'callout', tone: state.autoParsed ? 'good' : 'info',
      text: state.autoParsed ? '已自动拆出题目和解析，核对后点「全部保存」。' : '一次改完，点「全部保存」即可。' },
    { type: 'form', label: '错题内容', submit: 'saveAll', submitLabel: '全部保存', children: [
      { type: 'textField', label: '科目', bind: 'data.edit.subject', placeholder: '化学、物理…', maxLength: 40 },
      { type: 'textField', label: '标题', bind: 'data.edit.title', placeholder: '方便在列表里认出这道题', maxLength: 80 },
      { type: 'textField', label: '来源', bind: 'data.edit.source', placeholder: '哪张卷子、第几题', maxLength: 60 },
      { type: 'textField', label: '知识点', bind: 'data.edit.points', placeholder: '多个用顿号或逗号隔开', maxLength: 120 },
      { type: 'textField', label: '题目', bind: 'data.edit.question', multiline: true, maxLines: 8, maxLength: 1000 },
      { type: 'textField', label: '正确答案', bind: 'data.edit.answer', multiline: true, maxLines: 4, maxLength: 700 },
      { type: 'textField', label: '解析', bind: 'data.edit.analysis', multiline: true, maxLines: 8, maxLength: 1000 },
      { type: 'textField', label: '我的错因', bind: 'data.edit.reason', multiline: true, maxLines: 4, maxLength: 300 },
    ] },
  ])
}

function reviewView(state, items, stats) {
  const queue = Array.isArray(state.reviewQueue) ? state.reviewQueue : []
  const index = Number.isInteger(state.reviewIndex) ? state.reviewIndex : 0
  const now = Date.now()
  const due = dueCount(items, now)
  const children = [
    tabs('review', due),
    { type: 'text', text: `待复习 ${due} · 今日安排 ${queue.length} 题 · 上限 ${state.dailyLimit || 5} 题`, tone: 'muted', style: { size: 'caption' } },
  ]
  if (stats.total > 0) {
    children.push({ type: 'text', text: `已复习 ${stats.total} 次 · 正确率 ${stats.accuracy}% · 反复错 ${stats.repeated} 题`, tone: 'muted', style: { size: 'caption' } })
  }
  if (queue.length === 0 || index >= queue.length) {
    children.push({
      type: 'emptyState',
      title: index >= queue.length && queue.length > 0 ? '这一轮复习完了' : '今天没有到期的错题',
      message: index >= queue.length && queue.length > 0
        ? `做对 ${state.reviewRight || 0} 题，做错 ${state.reviewWrong || 0} 题；做错的已排进明天。`
        : '按 1、2、4、7、15、30 天间隔安排，到期会自动出现在这里。',
      icon: 'check',
      action: { label: '开始今日复习', action: 'startReview' },
    })
    if (due === 0) {
      children.push({ type: 'actions', items: [{ label: '提前复习几题', action: 'startReviewEarly' }] })
    }
    if (stats.repeatedList.length > 0) {
      children.push({ type: 'collapsible', label: `反复错的题（${stats.repeatedList.length}）`, children: [
        { type: 'list', items: stats.repeatedList.slice(0, 12).map((i) => ({ title: itemTitle(i), subtitle: `错 ${i.wrongCount} 次`, action: { id: 'openFromReview', args: { id: i.id } } })) },
      ] })
    }
    return root('今日复习', children)
  }
  const item = items.find((i) => i.id === queue[index])
  if (!item) {
    children.push({ type: 'callout', tone: 'warn', text: '这道错题已经不在了。' })
    children.push({ type: 'actions', items: [{ label: '下一题', action: 'reviewNext' }] })
    return root('今日复习', children)
  }
  const stage = Number.isInteger(item.stage) ? item.stage : 0
  children.push({ type: 'progress', value: index, max: queue.length, label: `第 ${index + 1} / ${queue.length} 题`, caption: `间隔档位 ${stage + 1}/6` })
  children.push({ type: 'text', text: itemTitle(item), style: { size: 'subtitle', weight: 'semibold' } })
  children.push(...diagramBlock(item))
  children.push(section('题目', item.question || item.raw))
  if (state.reviewRevealed) {
    children.push({ type: 'divider' })
    children.push(section('正确答案', item.answer))
    children.push(section('解析', item.analysis))
    children.push(section('我的错因', item.reason))
    children.push({ type: 'actions', items: [
      { label: '做对了', action: 'reviewGrade', icon: 'check' },
      { label: '做错了', action: 'reviewGrade', icon: 'refresh' },
    ] })
  } else {
    children.push({ type: 'callout', tone: 'info', text: '先自己想一遍，再点「显示答案」。' })
    children.push({ type: 'actions', items: [
      { label: '显示答案', action: 'reviewReveal', icon: 'read' },
      { label: '今天先跳过', action: 'reviewDelay', icon: 'clock' },
    ] })
  }
  return root('今日复习', children)
}

function paperView(state, items) {
  const subjects = [...new Set(items.map((i) => i.subject || '未分类'))].sort((a, b) => a.localeCompare(b, 'zh')).slice(0, 20)
  const subjectOptions = [{ label: '全部科目', value: '' }, ...subjects.map((s) => ({ label: clip(s, 20), value: s }))]
  const children = [
    tabs('paper', dueCount(items, Date.now())),
    { type: 'form', label: '选择范围', submit: 'makePaper', submitLabel: '生成卷子', children: [
      { type: 'select', label: '科目', bind: 'data.paper.subject', options: subjectOptions },
      { type: 'textField', label: '知识点（可选）', bind: 'data.paper.point', placeholder: '填一个词来筛，如 守恒', maxLength: 40 },
      { type: 'segmented', label: '掌握状态', bind: 'data.paper.mastery', options: [
        { label: '全部', value: 'all' }, { label: '未掌握', value: 'todo' }, { label: '已掌握', value: 'done' },
      ] },
      { type: 'stepper', label: '题量（A 卷）', bind: 'data.paper.count', min: 1, max: 30 },
      { type: 'toggle', label: '附答案与解析', bind: 'data.paper.answers' },
      { type: 'toggle', label: '同时生成不重复的 B 卷', bind: 'data.paper.ab' },
    ] },
  ]
  if (state.paperText) {
    children.push({ type: 'divider' })
    children.push({ type: 'text', text: '卷子预览', style: { size: 'subtitle', weight: 'semibold' } })
    children.push({ type: 'codeBlock', language: 'markdown', code: state.paperText })
    if (state.paperTruncated) {
      children.push({ type: 'callout', tone: 'warn', text: '卷子太长，只显示了前面部分；出题量可少一点。' })
    }
    children.push({ type: 'actions', items: [
      { label: '复制卷子', action: 'copyPaper', icon: 'copy' },
      { label: '导出文件', action: 'exportPaper', icon: 'download' },
    ] })
  }
  return root('组卷', children)
}

function legacyView(items) {
  return { type: 'stack', title: '错题本', children: [
    { type: 'callout', tone: 'info', text: '请更新 App 后使用错题本的编辑和搜索功能。' },
    { type: 'list', items: items.slice(0, 50).map((item) => ({ title: itemTitle(item), subtitle: subtitleFor(item, 'subject'), trailing: item.mastered ? '已掌握' : '未掌握' })) },
  ] }
}

export function buildView({ state, items, caps, item, stats }) {
  const supportsV2 = Array.isArray(caps?.components) && caps.components.includes('form') && caps.components.includes('textField')
  if (!supportsV2) return legacyView(items)
  if (state.mode === 'detail' && item) return detailView(state, item)
  if (state.mode === 'edit') return editView(state)
  if (state.tab === 'review') return reviewView(state, items, stats || { total: 0, accuracy: 0, repeated: 0, repeatedList: [] })
  if (state.tab === 'paper') return paperView(state, items)
  return listView(state, items, caps)
}
