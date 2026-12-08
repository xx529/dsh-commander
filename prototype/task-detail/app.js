/* ==========================================================================
   任务明细 · 居中双列弹窗原型
   纯静态、零依赖；数据字段对齐 TaskView / TaskDetailView / TaskTimelineView。
   这是抛弃型原型：按钮不落库，筛选/展开/关闭只改内存状态。
   ========================================================================== */

(function () {
  'use strict'

  /* ---------------------------------------------------------------- helpers */
  const $ = (sel, root = document) => root.querySelector(sel)
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel))
  const TZ = 'Asia/Shanghai'
  const NOW = Date.parse('2026-12-05T22:52:00+08:00')
  const at = (hhmm) => Date.parse(`2026-12-05T${hhmm}:00+08:00`)

  const h = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

  const icon = (name, cls = '') => `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`
  const dot = () => '<span class="dot"></span>'

  function dateParts(ts) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(new Date(ts))
    const pick = (type) => parts.find((part) => part.type === type)?.value ?? ''
    return { month: pick('month'), day: pick('day'), hour: pick('hour'), minute: pick('minute') }
  }
  function fmtClock(ts) {
    if (ts === undefined || ts === null) return ''
    const p = dateParts(ts)
    return `${p.hour}:${p.minute}`
  }
  function fmtAbs(ts) {
    if (ts === undefined || ts === null) return ''
    const p = dateParts(ts)
    return `${p.month}-${p.day} ${p.hour}:${p.minute}`
  }
  function fmtDate(ts) {
    if (ts === undefined || ts === null) return ''
    const p = dateParts(ts)
    return `${Number(p.month)} 月 ${Number(p.day)} 日`
  }
  function fmtRelative(ts) {
    if (ts === undefined || ts === null) return ''
    const diff = NOW - ts
    if (diff < 0) {
      const mins = Math.ceil(-diff / 60000)
      return mins < 60 ? `${mins} 分钟后` : `${Math.ceil(mins / 60)} 小时后`
    }
    const mins = Math.floor(diff / 60000)
    if (mins < 1) return '刚刚'
    if (mins < 60) return `${mins} 分钟前`
    const hours = Math.floor(mins / 60)
    if (hours < 24) return `${hours} 小时前`
    return `${Math.floor(hours / 24)} 天前`
  }
  function fmtDuration(ms) {
    if (!ms || ms < 0) return ''
    const mins = Math.round(ms / 60000)
    if (mins < 60) return `${mins} 分`
    return `${Math.floor(mins / 60)} 小时 ${mins % 60} 分`
  }
  function fmtRange(start, end) {
    if (start === undefined) return ''
    if (end === undefined) return fmtClock(start)
    return `${fmtClock(start)} – ${fmtClock(end)}`
  }
  function timeHtml(ts) {
    if (ts === undefined) return ''
    return `<span class="tl-time" title="${h(fmtAbs(ts))}:00 · ${h(fmtDate(ts))}">
      <span class="abs">${h(fmtAbs(ts))}</span><span class="sep"></span><span class="rel">${h(fmtRelative(ts))}</span>
    </span>`
  }

  const STATUS = {
    draft: '草稿', proposed: '待派发', queued: '待运行', running: '运行中', blocked: '受阻',
    review: '待验收', done: '已验收', cancelled: '已取消', archived: '已归档',
  }
  const PRIORITY = { low: '低', normal: '普通', high: '高', urgent: '紧急' }
  const SESSION_STATUS = { queued: '排队中', running: '运行中', idle: '空闲', missing: '会话已删除' }
  const MATERIAL_STATE = { ok: '可预览', missing: '文件缺失', too_large: '文件过大', unsupported: '格式不支持', unverified: '未验证' }
  const ACTOR = {
    commander: { label: '指挥官', icon: 'orb' },
    user: { label: '人', icon: 'user' },
    host: { label: '系统', icon: 'system' },
    session: { label: '工作会话', icon: 'terminal' },
  }

  /* Type taxonomy: real TaskTimelineView.type values, plus display grouping. */
  const TYPES = {
    created: { label: '创建', icon: 'spark', tone: '', filter: 'state' },
    status: { label: '状态变更', icon: 'status', tone: 'brand', filter: 'state' },
    edit: { label: '元数据', icon: 'edit', tone: '', filter: 'state' },
    user_edit: { label: '人工改动', icon: 'edit', tone: '', filter: 'state' },
    dispatch: { label: '派发', icon: 'send', tone: 'brand', filter: 'dispatch' },
    continue: { label: '继续派发', icon: 'send', tone: 'brand', filter: 'dispatch' },
    session_stop: { label: '会话回复', icon: 'terminal', tone: 'success', filter: 'session' },
    report: { label: '报告', icon: 'doc', tone: '', filter: 'report' },
    accept: { label: '验收通过', icon: 'check-circle', tone: 'success', filter: 'review' },
    rework: { label: '返工', icon: 'refresh', tone: 'warning', filter: 'review' },
    continue_request: { label: '看板批注', icon: 'note', tone: '', filter: 'note' },
    set_dependencies: { label: '依赖变更', icon: 'link', tone: '', filter: 'dep' },
    block: { label: '受阻', icon: 'alert', tone: 'danger', filter: 'risk' },
    recover: { label: '恢复', icon: 'shield', tone: 'success', filter: 'risk' },
    cancel: { label: '取消', icon: 'x-circle', tone: 'danger', filter: 'risk' },
  }
  const FIELD_LABEL = {
    title: '标题', priority: '优先级', progress: '进度', capabilityNeeds: '能力项',
    dependsOn: '依赖', status: '状态', round: '轮次',
  }

  function typeMeta(item) {
    return TYPES[item.type] ?? { label: item.type ?? '事件', icon: 'info', tone: '', filter: 'state' }
  }
  function actorOf(item) {
    if (item.type === 'session_stop') return 'session'
    if (item.actor === 'user' || item.actor === 'commander' || item.actor === 'host') return item.actor
    const text = item.text ?? ''
    if (text.startsWith('用户') || text.startsWith('看板')) return 'user'
    if (text.startsWith('指挥官') || text.startsWith('整理报告')) return 'commander'
    if (item.type === 'created') return 'commander'
    if (item.type === 'dispatch' || item.type === 'continue') return 'host'
    return 'host'
  }
  function typeChip(item, forceTone) {
    const meta = typeMeta(item)
    const tone = forceTone ?? meta.tone
    return `<span class="tl-kind"${tone ? ` data-tone="${tone}"` : ''}>${h(meta.label)}</span>`
  }
  function statusPill(status) {
    return `<span class="status-pill" data-status="${h(status)}"><i></i>${h(STATUS[status] ?? status ?? '未知')}</span>`
  }
  function priorityTag(priority) {
    return `<span class="priority-tag" data-priority="${h(priority)}"><i></i>${h(PRIORITY[priority] ?? priority ?? '普通')}优先级</span>`
  }
  function canArchive(task) {
    return ['review', 'done', 'cancelled'].includes(task.status ?? '')
  }
  function canCancel(task) {
    return !['done', 'cancelled', 'archived'].includes(task.status ?? '')
  }
  function canPause(task) {
    return ['running', 'queued', 'blocked'].includes(task.status ?? '') && (task.primarySessionId ?? '') !== ''
  }
  function roundLabel(round) {
    return round === undefined || round === null ? '未开始' : `第 ${round} 轮`
  }
  function valueText(value) {
    if (value === undefined || value === null || value === '') return '—'
    if (typeof value === 'string') return value
    if (Array.isArray(value)) return value.length === 0 ? '—' : value.join('、')
    if (typeof value === 'object') {
      if (typeof value.label === 'string') return value.label
      return JSON.stringify(value)
    }
    return String(value)
  }

  /* ------------------------------------------------------------------ data */
  const WORKSPACES = [
    { id: 'htdot', name: 'HtDot', path: '~/Documents/GitHub/HtDot', allowed: true },
    { id: 'research', name: 'Research', path: '~/Documents/GitHub/dsh-commander', allowed: true },
    { id: 'mira', name: 'Mira', path: '~/Documents/GitHub/Mira', allowed: true },
  ]
  const RELATED_TASKS = [
    { id: 'task_abc123', title: '验收证据链字段缺失', status: 'done' },
    { id: 'task_dep2', title: '整理原型截图与差异表', status: 'review' },
    { id: 'task_down1', title: '把双列布局落回生产组件', status: 'proposed' },
    { id: 'task_down2', title: '补时间线虚拟化与懒加载', status: 'proposed' },
  ]

  function makeAcceptance(id, text, verify, evidence, state) {
    return { id, text, verify, evidence, source: 'commander', state }
  }
  function makeMaterial(id, kind, title, extra = {}) {
    return { id, kind, title, source: 'commander', state: 'ok', acceptanceIds: [], ...extra }
  }

  const DEFAULT_ACCEPTANCE = [
    makeAcceptance(
      'acc_01',
      '左列只保留当前轮事实：去掉重复标题、能力模块和独立操作块；依赖并入首卡',
      '在 1440×900 视口检查标题只出现一次、无能力/操作模块、依赖在首卡内',
      'shots/01-default-two-column.png、shots/02-left-long.png',
      'evidence_present',
    ),
    makeAcceptance(
      'acc_02',
      'timeline 只按轮次筛选；角色图标表达谁；整卡点击展开详情',
      '检查轮次 chip、事件行角色 icon、点击卡片后的详情展开与收起',
      'shots/04-event-expanded.png、shots/05-round-filter.png',
      'evidence_present',
    ),
    makeAcceptance(
      'acc_03',
      '窄屏（<960px）降级单列后，仍能完成验收与继续派发',
      '820px 视口打开同一任务，确认头部与底部操作区固定、左列在上',
      '',
      'insufficient',
    ),
  ]

  const DEFAULT_MATERIALS = [
    makeMaterial('mat_01', 'file', '任务明细原型 · 双列稿', {
      path: 'prototype/task-detail/index.html', description: '本轮审阅入口', meta: { mime: 'text/html', bytes: 48210 },
    }),
    makeMaterial('mat_02', 'image', '默认双列 · 1440×960', {
      path: 'prototype/task-detail/shots/01-default-two-column.png', meta: { mime: 'image/png', bytes: 612400 },
    }),
    makeMaterial('mat_03', 'file', '设计说明与差异表', {
      path: 'prototype/task-detail/README.md', description: '旧 drawer → 新 modal 的取舍', meta: { mime: 'text/markdown', bytes: 16800 },
    }),
    makeMaterial('mat_04', 'link', '仓库 · dsh-commander', {
      url: 'https://github.com/xx529/dsh-commander', description: '真实字段与契约来源',
    }),
  ]

  function makeDefaultScenario() {
    const task = {
      id: 'task_mc4k2x9f3a',
      title: '任务明细改为居中双列弹窗',
      goal: '把任务明细从右侧抽屉改成页面正中的双列弹窗：左列只保留当前轮的概览、依赖、工作区与会话、验收与材料，右列承载可按轮次筛选、按轮次分组、点击卡片展开的事件时间线。先出设计原型，不改生产代码。',
      status: 'review',
      priority: 'high',
      workspaceId: 'htdot',
      workspaceIds: ['research', 'htdot'],
      round: 3,
      version: 12,
      createdAt: at('17:58'),
      updatedAt: at('21:43'),
      lastActivityAt: at('21:42'),
      primarySessionId: 'sess_6f18e03a1b2c',
      primarySessionTitle: '任务明细双列弹窗与时间线',
      sessionCount: 3,
      acceptanceCount: 3,
      evidenceInsufficientCount: 1,
      dependsOn: ['task_abc123', 'task_dep2'],
      waitingFor: ['task_dep2'],
      ready: false,
      hasPendingDependents: true,
      pendingContinue: false,
      pendingDispatch: false,
      runtime: {
        round: 3, startedAt: at('21:14'), endedAt: at('21:42'),
        elapsedMs: 1680000, steps: 86, sessionRunning: false, sessionLive: true, turnStateKnown: true,
      },
      capability: { status: 'applied', enabledCount: 4, disabledCount: 1, durationMs: 1240, degraded: false },
    }

    const sessions = [
      {
        sessionId: 'sess_9f8e7d6c5b4a', workspaceId: 'research', workspaceName: 'Research',
        sessionTitle: '布局方案与字段盘点', role: 'work', mode: 'new', status: 'idle', round: 1,
      },
      {
        sessionId: 'sess_a1b2c3d4e5f6', workspaceId: 'htdot', workspaceName: 'HtDot',
        sessionTitle: '双列结构草图与验收证据', role: 'work', mode: 'attach', status: 'idle', round: 2,
      },
      {
        sessionId: 'sess_6f18e03a1b2c', workspaceId: 'htdot', workspaceName: 'HtDot',
        sessionTitle: '任务明细双列弹窗与时间线', role: 'work', mode: 'attach', status: 'idle', round: 3,
      },
    ]

    const dispatch1 = {
      id: 'dec_1', createdAt: at('18:12'), round: 1, kind: 'initial', outcome: 'confirmed', confirmedBy: 'user',
      finalTarget: { workspaceId: 'research', mode: 'new', sessionId: 'sess_9f8e7d6c5b4a' },
      brief: '先读 packages/dsh-commander/src/client 里任务明细相关组件，盘点真实字段与事件类型；给出两列布局的结构草图，不要改生产代码。重点回答：左列放什么、右列 timeline 如何分组、窄屏怎么降级。',
      userRequest: { text: '任务明细现在不好看，也不方便。先帮我盘一下字段，给一个双列方案。', at: at('18:08'), source: 'chat' },
    }
    const dispatch2 = {
      id: 'dec_2', createdAt: at('18:40'), round: 2, kind: 'continue', outcome: 'confirmed', confirmedBy: 'user',
      finalTarget: { workspaceId: 'htdot', mode: 'attach', sessionId: 'sess_a1b2c3d4e5f6' },
      brief: '按第 1 轮结论继续：左列固定当前轮元数据，右列 timeline 按轮次分组；把验收项、材料、工作区与会话放进左列。时间线要能看出谁做的、对任务有什么影响。补一组 1440 宽和 820 宽的结构草图。',
      userRequest: { text: '双列可以，但时间线还是乱。先把左列字段定下来，timeline 重新设计。', at: at('18:36'), source: 'board' },
    }
    const dispatch3 = {
      id: 'dec_3', createdAt: at('21:14'), round: 3, kind: 'continue', outcome: 'confirmed', confirmedBy: 'user',
      finalTarget: { workspaceId: 'htdot', mode: 'attach', sessionId: 'sess_6f18e03a1b2c' },
      brief: '按审阅结论做成居中弹窗：遮罩、Esc、点遮罩关闭；桌面双列，左列元数据独立滚动，右列 timeline 独立滚动。timeline 只按轮次筛选，角色图标表达谁，事件卡点击展开，绝对+相对时间，风险事件克制强调。补空态、窄屏、长列表处理说明。',
      userRequest: { text: '右侧弹窗改成正中央；分两列，左边元数据，右边 timeline；timeline 重新设计。先做设计给我过目。', at: at('21:08'), source: 'chat' },
    }

    const history1 = {
      round: 1, at: at('18:31'),
      items: [
        makeAcceptance('acc_r1_1', '盘点清任务/轮次/验收项/材料/事件字段', '对照 types.ts 与 schema.ts', '字段清单 1 份', 'evidence_present'),
        makeAcceptance('acc_r1_2', '给出双列结构草图', '桌面与窄屏各一张', '', 'insufficient'),
      ],
      reportSummary: { text: '字段盘点完成：TaskDetailView 已有 acceptance / acceptanceHistory / reportMaterials / dispatches / timeline / sessions，不需要新增字段。双列草图只出了一版桌面稿，窄屏还没画。', at: at('18:31'), round: 1 },
      materials: [
        makeMaterial('mat_r1_1', 'file', '字段盘点.md', { path: 'notes/task-detail-fields.md', meta: { mime: 'text/markdown', bytes: 8200 } }),
        makeMaterial('mat_r1_2', 'image', '双列结构草图', { path: 'notes/task-detail-sketch.png', meta: { mime: 'image/png', bytes: 224000 } }),
      ],
    }
    const history2 = {
      round: 2, at: at('19:06'),
      items: [
        makeAcceptance('acc_r2_1', '左列字段与优先级确定', '列元数据、依赖、验收、材料、能力五组', '结构图 v2', 'evidence_present'),
        makeAcceptance('acc_r2_2', 'timeline 事件类型与角色标注完成', '覆盖状态/派发/会话/报告/验收/批注/依赖/风险', '事件矩阵 1 份', 'evidence_present'),
      ],
      reportSummary: { text: '左列确定为元数据、工作区与会话、依赖、验收、材料、能力六组；timeline 用类型 chip + 角色 chip + 影响行，按轮次分组。窄屏降级单列。', at: at('19:06'), round: 2 },
      materials: [
        makeMaterial('mat_r2_1', 'file', '左列字段表.md', { path: 'notes/meta-fields.md', meta: { mime: 'text/markdown', bytes: 6100 } }),
        makeMaterial('mat_r2_2', 'image', '双列结构 v2', { path: 'notes/task-detail-v2.png', meta: { mime: 'image/png', bytes: 301000 } }),
        makeMaterial('mat_r2_3', 'file', '事件矩阵.csv', { path: 'notes/event-matrix.csv', meta: { mime: 'text/csv', bytes: 4800 } }),
      ],
    }

    const timeline = [
      { at: at('17:58'), type: 'created', actor: 'commander', text: '任务已创建（draft）' },
      {
        at: at('18:05'), type: 'set_dependencies', actor: 'commander',
        text: '指挥官设置依赖：新增 验收证据链字段缺失、整理原型截图与差异表',
        deps: { added: ['task_abc123', 'task_dep2'], removed: [] },
        changes: [{ field: 'dependsOn', before: [], after: ['task_abc123', 'task_dep2'] }],
      },
      {
        at: at('18:12'), type: 'dispatch', actor: 'host', round: 1, sessionId: 'sess_9f8e7d6c5b4a',
        text: '第 1 轮派发到「Research」（new）· confirmed',
      },
      {
        at: at('18:26'), type: 'session_stop', actor: 'host', round: 1, sessionId: 'sess_9f8e7d6c5b4a', seq: 128,
        text: '工作会话回合结束，最后回复已回传（seq 128）',
      },
      {
        at: at('18:31'), type: 'report', actor: 'commander', round: 1,
        text: '整理报告：outcome=partial，验收 2 条（证据不足 1），材料 2 项',
      },
      {
        at: at('18:34'), type: 'rework', actor: 'user', round: 1,
        text: '用户退回第 1 轮：窄屏草图缺失，验收不通过',
      },
      {
        at: at('18:36'), type: 'continue_request', actor: 'user', round: 2,
        text: '用户请求继续派发：补窄屏草图，并把左列字段按「元数据 / 依赖 / 验收 / 材料 / 能力」分组',
      },
      {
        at: at('18:40'), type: 'continue', actor: 'host', round: 2, sessionId: 'sess_a1b2c3d4e5f6',
        text: '第 2 轮派发到「HtDot」（attach）· confirmed',
      },
      {
        at: at('19:02'), type: 'session_stop', actor: 'host', round: 2, sessionId: 'sess_a1b2c3d4e5f6', seq: 342,
        text: '工作会话回合结束，最后回复已回传（seq 342）',
      },
      {
        at: at('19:06'), type: 'report', actor: 'commander', round: 2,
        text: '整理报告：outcome=delivered，验收 2 条（证据不足 0），材料 3 项',
      },
      {
        at: at('21:08'), type: 'continue_request', actor: 'user', round: 3,
        text: '用户请求继续派发：按审阅结论改成居中双列弹窗，时间线按轮次分组，风险事件克制强调',
      },
      {
        at: at('21:14'), type: 'continue', actor: 'host', round: 3, sessionId: 'sess_6f18e03a1b2c',
        text: '第 3 轮派发到「HtDot」（attach）· confirmed',
      },
      {
        at: at('21:15'), type: 'status', actor: 'host', round: 3,
        text: '状态 queued → running（工作会话回合开始）',
        changes: [{ field: 'status', before: 'queued', after: 'running' }],
      },
      {
        at: at('21:38'), type: 'session_stop', actor: 'host', round: 3, sessionId: 'sess_6f18e03a1b2c', seq: 864,
        text: '工作会话回合结束，最后回复已回传（seq 864）',
      },
      {
        at: at('21:42'), type: 'report', actor: 'commander', round: 3,
        text: '整理报告：outcome=delivered，验收 3 条（证据不足 1），材料 4 项',
      },
      {
        at: at('21:43'), type: 'status', actor: 'commander', round: 3,
        text: '状态 running → review（等待人验收）',
        changes: [{ field: 'status', before: 'running', after: 'review' }],
      },
    ]

    const detail = {
      task,
      acceptance: DEFAULT_ACCEPTANCE,
      acceptanceHistory: [history1, history2],
      reportSummary: {
        text: '居中弹窗与双列结构已经完成：左列只保留当前轮的概览、依赖、工作区与会话、验收和材料；右列按轮次分组展示 timeline，只按轮次筛选，角色图标表达谁，点击卡片展开详情。还差窄屏 820px 的验收截图，补齐后这一轮可以验收。',
        at: at('21:42'), round: 3,
      },
      reportMaterials: DEFAULT_MATERIALS,
      capabilities: {
        policy: 'auto', executor: 'auto', status: 'applied',
        enabled: ['browser', 'filesystem', 'git', 'terminal'],
        disabled: ['network'], disabledCount: 1, unclosableCount: 0, durationMs: 1240,
        degraded: false, at: at('21:14'),
      },
      dispatch: dispatch3,
      dispatches: [dispatch1, dispatch2, dispatch3],
      timeline,
      sessions,
      boardEdits: [],
      dependsOn: ['task_abc123', 'task_dep2'],
      waitingFor: ['task_dep2'],
      ready: false,
      pendingDispatch: false,
      rev: 34,
    }
    return { task, detail, workspaces: WORKSPACES, relatedTasks: RELATED_TASKS, sessions }
  }

  function clone(value) {
    return typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value))
  }

  function makeLongLeftScenario() {
    const scenario = makeDefaultScenario()
    const { task, detail } = scenario
    detail.acceptance = [
      ...detail.acceptance,
      makeAcceptance('acc_04', '左列长验收文本在 390px 宽内换行不溢出，证据可单独展开', '塞入 6 条验收，检查长文本与证据截断', '截图 02-left-long.png', 'evidence_present'),
      makeAcceptance('acc_05', '材料列表超过 8 项时仍保持行高稳定', '检查 8 个材料的标题截断与状态列', '材料区人工核对', 'evidence_present'),
      makeAcceptance('acc_06', '工作区/会话只显示当前轮，依赖并入首卡后不挤压验收项', '切到第 4 轮检查工作区与会话是否同步，检查首卡依赖区', '', 'insufficient'),
    ]
    task.acceptanceCount = 6
    task.evidenceInsufficientCount = 2
    detail.reportMaterials = [
      ...detail.reportMaterials,
      makeMaterial('mat_05', 'file', '验收清单 · 6 条', { path: 'notes/acceptance-6.md', meta: { mime: 'text/markdown', bytes: 9200 } }),
      makeMaterial('mat_06', 'image', '左列长内容 · 底部', { path: 'shots/02-left-long-bottom.png', meta: { mime: 'image/png', bytes: 540000 } }),
      makeMaterial('mat_07', 'link', 'DSH 文档 · 看板', { url: 'https://github.com/xx529/dsh-commander/blob/master/docs/architecture/task-state-machine-final.md' }),
      makeMaterial('mat_08', 'file', '旧抽屉组件摘录.tsx', { path: 'packages/dsh-commander/src/client/BoardPage.tsx', meta: { mime: 'text/tsx', bytes: 99356 } }),
    ]
    detail.capabilities.enabled = ['browser', 'filesystem', 'git', 'terminal', 'screenshot', 'pdf', 'spreadsheet', 'image']
    detail.capabilities.disabled = ['network', 'shell']
    detail.capabilities.disabledCount = 2
    detail.dependsOn = ['task_abc123', 'task_dep2', 'task_down1', 'task_down2']
    detail.waitingFor = ['task_dep2', 'task_down1']
    task.dependsOn = detail.dependsOn
    task.waitingFor = detail.waitingFor
    scenario.sessions.push({
      sessionId: 'sess_4c3b2a1d0e9f', workspaceId: 'mira', workspaceName: 'Mira',
      sessionTitle: '历史会话 · 旧抽屉字段对照', role: 'work', mode: 'new', status: 'idle', round: 1,
    })
    task.sessionCount = 4
    scenario.workspaces = [...WORKSPACES, { id: 'live', name: 'Live', path: '~/Documents/GitHub/Live', allowed: true }]
    task.workspaceIds = ['research', 'htdot', 'live']
    scenario.relatedTasks = [
      ...RELATED_TASKS,
      { id: 'task_old1', title: '旧抽屉字段对照', status: 'done' },
    ]
    return scenario
  }

  function makeLongTimelineScenario() {
    const scenario = makeDefaultScenario()
    const { task, detail } = scenario
    task.round = 6
    task.version = 28
    task.updatedAt = at('21:43')
    task.runtime = { ...task.runtime, round: 6, startedAt: at('20:05'), endedAt: at('21:42'), elapsedMs: 5820000, steps: 241 }
    task.acceptanceCount = 3
    task.evidenceInsufficientCount = 1
    detail.rev = 71

    const roundTimes = [
      { req: '08:14', dispatch: '08:20', stop: '08:48', report: '08:52' },
      { req: '10:02', dispatch: '10:08', stop: '10:40', report: '10:46' },
      { req: '11:58', dispatch: '12:04', stop: '12:36', report: '12:42' },
      { req: '14:50', dispatch: '14:56', stop: '15:28', report: '15:34' },
      { req: '17:50', dispatch: '17:56', stop: '18:28', report: '18:34' },
      { req: '21:08', dispatch: '21:14', stop: '21:38', report: '21:42' },
    ]
    const sessions = []
    const dispatches = []
    const timeline = [
      { at: at('07:58'), type: 'created', actor: 'commander', text: '任务已创建（draft）' },
      {
        at: at('08:05'), type: 'set_dependencies', actor: 'commander',
        text: '指挥官设置依赖：新增 验收证据链字段缺失、整理原型截图与差异表',
        deps: { added: ['task_abc123', 'task_dep2'], removed: [] },
        changes: [{ field: 'dependsOn', before: [], after: ['task_abc123', 'task_dep2'] }],
      },
    ]
    const history = []
    const targets = ['Research', 'HtDot', 'Research', 'HtDot', 'Research', 'HtDot']
    const ids = ['sess_9f8e7d6c5b4a', 'sess_a1b2c3d4e5f6', 'sess_6f18e03a1b2c', 'sess_2b3c4d5e6f70', 'sess_7a8b9c0d1e2f', 'sess_3c4d5e6f7081']
    for (let r = 1; r <= 6; r += 1) {
      const times = roundTimes[r - 1]
      const workspaceId = targets[r - 1] === 'Research' ? 'research' : 'htdot'
      const sessionId = ids[r - 1]
      if (r > 1) {
        timeline.push({
          at: at(times.req), type: 'continue_request', actor: 'user', round: r,
          text: `用户请求继续派发：第 ${r - 1} 轮结论已看，继续补 ${r % 2 === 0 ? '窄屏与空态' : '事件筛选与风险强调'}`,
        })
      }
      timeline.push({
        at: at(times.dispatch), type: r === 1 ? 'dispatch' : 'continue', actor: 'host', round: r, sessionId,
        text: `第 ${r} 轮${r === 1 ? '派发' : '继续派发'}到「${targets[r - 1]}」（${r === 1 ? 'new' : 'attach'}）· confirmed`,
      })
      timeline.push({
        at: at(times.stop), type: 'session_stop', actor: 'host', round: r, sessionId, seq: 120 + r * 96,
        text: `工作会话回合结束，最后回复已回传（seq ${120 + r * 96}）`,
      })
      timeline.push({
        at: at(times.report), type: 'report', actor: 'commander', round: r,
        text: `整理报告：outcome=${r === 2 ? 'partial' : 'delivered'}，验收 ${r === 6 ? 3 : 2} 条（证据不足 ${r === 2 || r === 6 ? 1 : 0}），材料 ${r + 1} 项`,
      })
      if (r === 2) {
        timeline.push({
          at: at(times.report) + 30000, type: 'rework', actor: 'user', round: r,
          text: '用户退回第 2 轮：窄屏草图缺失，验收不通过',
        })
      }
      if (r === 3 || r === 5) {
        timeline.push({
          at: at(times.report) + 60000, type: 'edit', actor: 'user', round: r,
          text: `用户改板：优先级「普通」→「${r === 3 ? '高' : '紧急'}」`,
          changes: [{ field: 'priority', before: 'normal', after: r === 3 ? 'high' : 'urgent' }],
        })
      }
      const items = [
        makeAcceptance(`acc_l${r}_1`, `第 ${r} 轮交付物可复核`, '打开报告材料逐项核对', r === 2 ? '' : '材料已核对', r === 2 ? 'insufficient' : 'evidence_present'),
        makeAcceptance(`acc_l${r}_2`, `第 ${r} 轮结构满足当轮目标`, '对照轮次 brief', '结构截图 1 张', 'evidence_present'),
      ]
      const mats = [
        makeMaterial(`mat_l${r}_1`, 'image', `第 ${r} 轮结构截图`, { path: `shots/round-${r}.png`, meta: { mime: 'image/png', bytes: 240000 + r * 1000 } }),
        makeMaterial(`mat_l${r}_2`, 'file', `第 ${r} 轮记录.md`, { path: `notes/round-${r}.md`, meta: { mime: 'text/markdown', bytes: 5000 + r * 100 } }),
      ]
      if (r === 6) {
        history.push({ round: r, at: at(times.report), items, reportSummary: { text: `第 ${r} 轮整理完成，进入待验收。`, at: at(times.report), round: r }, materials: mats })
      } else {
        history.push({ round: r, at: at(times.report), items, reportSummary: { text: `第 ${r} 轮整理完成：大部分结构已稳定，留下 1 条证据待补。`, at: at(times.report), round: r }, materials: mats })
      }
      sessions.push({
        sessionId, workspaceId, workspaceName: targets[r - 1],
        sessionTitle: r === 1 ? '布局方案与字段盘点' : `第 ${r} 轮 · 结构修订`, role: 'work', mode: r === 1 ? 'new' : 'attach', status: 'idle', round: r,
      })
      dispatches.push({
        id: `dec_${r}`, createdAt: at(times.dispatch), round: r, kind: r === 1 ? 'initial' : 'continue', outcome: 'confirmed', confirmedBy: 'user',
        finalTarget: { workspaceId, mode: r === 1 ? 'new' : 'attach', sessionId },
        brief: r === 6
          ? '按审阅结论做成居中弹窗：遮罩、Esc、点遮罩关闭；桌面双列，左列元数据独立滚动，右列 timeline 独立滚动。timeline 只按轮次筛选，角色图标表达谁，事件卡点击展开，绝对+相对时间，风险事件克制强调。补空态、窄屏、长列表处理说明。'
          : `第 ${r} 轮：在上一轮结构上补${r % 2 === 0 ? '窄屏、空态与小数据量' : '事件筛选、风险强调与长列表'}，保持左列字段顺序不变。`,
        userRequest: { text: r === 6 ? '右侧弹窗改成正中央；分两列，左边元数据，右边 timeline；timeline 重新设计。先做设计给我过目。' : `第 ${r} 轮继续：${r % 2 === 0 ? '补窄屏和空态' : '补筛选和风险强调'}。`, at: at(times.req), source: r === 6 ? 'chat' : 'board' },
      })
    }
    timeline.push({
      at: at('21:43'), type: 'status', actor: 'commander', round: 6,
      text: '状态 running → review（等待人验收）',
      changes: [{ field: 'status', before: 'running', after: 'review' }],
    })
    task.primarySessionId = ids[5]
    task.primarySessionTitle = '第 6 轮 · 结构修订'
    task.sessionCount = sessions.length
    detail.timeline = timeline
    detail.sessions = sessions
    detail.dispatches = dispatches
    detail.dispatch = dispatches[dispatches.length - 1]
    detail.acceptanceHistory = history.slice(0, 5)
    detail.reportSummary = {
      text: '第 6 轮已按审阅结论完成居中双列弹窗与 timeline 重设计。默认双列、左列长内容、长 timeline、卡片展开、轮次筛选、空态、窄屏、受阻九种状态都已出图。仍需你拍板弹窗宽度、左列宽度与长列表加载策略。',
      at: at('21:42'), round: 6,
    }
    detail.reportMaterials = [
      makeMaterial('mat_l6_1', 'file', '任务明细原型 · 双列稿', { path: 'prototype/task-detail/index.html', meta: { mime: 'text/html', bytes: 48210 } }),
      makeMaterial('mat_l6_2', 'image', '默认双列 · 1440×960', { path: 'shots/01-default-two-column.png', meta: { mime: 'image/png', bytes: 612400 } }),
      makeMaterial('mat_l6_3', 'image', '长 timeline · 1440×960', { path: 'shots/03-long-timeline.png', meta: { mime: 'image/png', bytes: 590000 } }),
      makeMaterial('mat_l6_4', 'file', '设计说明与差异表', { path: 'prototype/task-detail/README.md', meta: { mime: 'text/markdown', bytes: 16800 } }),
    ]
    detail.capabilities.at = at('21:14')
    task.dependsOn = ['task_abc123', 'task_dep2']
    task.waitingFor = ['task_dep2']
    task.acceptanceCount = 3
    task.evidenceInsufficientCount = 1
    return scenario
  }

  function makeEmptyScenario() {
    const task = {
      id: 'task_new7d2c4b1a',
      title: '把任务明细的原型结论写成设计说明',
      goal: '整理本轮任务明细原型的取舍与待确认点，写成可以直接交给实现的设计说明。',
      status: 'proposed',
      priority: 'normal',
      workspaceId: 'htdot',
      workspaceIds: [],
      round: undefined,
      version: 1,
      createdAt: at('22:49'),
      updatedAt: at('22:49'),
      lastActivityAt: at('22:49'),
      primarySessionId: undefined,
      sessionCount: 0,
      acceptanceCount: 0,
      evidenceInsufficientCount: 0,
      dependsOn: [],
      waitingFor: [],
      ready: true,
      hasPendingDependents: false,
      pendingContinue: false,
      pendingDispatch: false,
      capability: null,
    }
    const detail = {
      task,
      acceptance: [],
      acceptanceHistory: [],
      reportMaterials: [],
      capabilities: null,
      dispatch: null,
      dispatches: [],
      timeline: [],
      sessions: [],
      boardEdits: [],
      dependsOn: [],
      waitingFor: [],
      ready: true,
      pendingDispatch: false,
      rev: 1,
    }
    return { task, detail, workspaces: WORKSPACES, relatedTasks: [], sessions: [] }
  }

  function makeRiskScenario() {
    const scenario = makeDefaultScenario()
    const { task, detail } = scenario
    task.status = 'blocked'
    task.updatedAt = at('22:40')
    task.lastActivityAt = at('22:40')
    task.block = { reason: '工作会话连续 2 次未产出可验收内容，指挥官标记受阻', code: 'report_blocked', since: at('22:40') }
    task.acceptanceCount = 1
    task.evidenceInsufficientCount = 1
    detail.acceptance = [
      makeAcceptance('acc_risk_1', '失败/受阻事件在 timeline 中有明确视觉标记，但不把危险色当装饰', '构造受阻任务，检查事件标记、影响行与底部操作', '', 'insufficient'),
    ]
    detail.reportSummary = {
      text: '第 3 轮工作会话连续两次没有回传可验收内容，只留下过程日志。按契约标记受阻，等待人工处理，不自动重试。',
      at: at('22:40'), round: 3,
    }
    detail.timeline = [
      ...detail.timeline.filter((item) => item.at <= at('21:15')),
      {
        at: at('21:42'), type: 'report', actor: 'commander', round: 3,
        text: '整理报告：outcome=blocked，验收 1 条（证据不足 1），材料 1 项',
      },
      {
        at: at('22:40'), type: 'block', actor: 'commander', round: 3,
        text: '任务受阻：工作会话连续 2 次未产出可验收内容',
        reason: '工作会话连续 2 次未产出可验收内容，指挥官标记受阻',
      },
    ]
    detail.capabilities.degraded = true
    detail.capabilities.reason = 'session_report_missing'
    detail.capabilities.errorCode = 'E_REPORT_EMPTY'
    detail.capabilities.attempts = 2
    return scenario
  }

  function buildScenario(state) {
    if (state === 'long-left') return makeLongLeftScenario()
    if (state === 'long-timeline') return makeLongTimelineScenario()
    if (state === 'empty') return makeEmptyScenario()
    if (state === 'risk') return makeRiskScenario()
    return makeDefaultScenario()
  }

  /* --------------------------------------------------------------- derived */
  function workspaceMeta(scenario, id) {
    return scenario.workspaces.find((ws) => ws.id === id) ?? { id, name: id || '未指定', path: '' }
  }
  function relatedMeta(scenario, id) {
    return scenario.relatedTasks.find((row) => row.id === id) ?? { id, title: id, status: 'unknown' }
  }
  function roundData(scenario, round) {
    const { task, detail } = scenario
    if (round === undefined || round === null) {
      return { acceptance: [], materials: [], summary: undefined }
    }
    if (round === task.round) {
      return { acceptance: detail.acceptance ?? [], materials: detail.reportMaterials ?? [], summary: detail.reportSummary }
    }
    const history = (detail.acceptanceHistory ?? []).find((row) => row.round === round)
    return { acceptance: history?.items ?? [], materials: history?.materials ?? [], summary: history?.reportSummary }
  }
  function acceptanceSummary(items) {
    const rows = items ?? []
    const good = rows.filter((row) => row.state === 'evidence_present').length
    return { good, total: rows.length }
  }
  function dispatchForRound(scenario, round) {
    return (scenario.detail.dispatches ?? []).find((row) => row.round === round)
  }
  function sessionForRound(scenario, round) {
    return (scenario.detail.sessions ?? []).find((row) => row.round === round)
  }
  function currentRoundSessions(task) {
    if (task.round === undefined || task.round === null) return []
    return (scenario.detail.sessions ?? []).filter((row) => row.round === task.round)
  }
  function roundTarget(scenario, round) {
    const dispatch = dispatchForRound(scenario, round)
    if (dispatch?.finalTarget?.workspaceId) return workspaceMeta(scenario, dispatch.finalTarget.workspaceId).name
    const session = sessionForRound(scenario, round)
    return session?.workspaceName ?? session?.workspaceId ?? ''
  }
  function roundRange(scenario, round) {
    const rows = (scenario.detail.timeline ?? []).filter((item) => item.round === round)
    if (rows.length === 0) return ''
    const times = rows.map((item) => item.at).filter(Boolean)
    return fmtRange(Math.min(...times), Math.max(...times))
  }

  function parseOutcome(text) {
    const match = /outcome=([a-z_]+)/.exec(text ?? '')
    return match?.[1]
  }
  function parseCount(text, prefix) {
    const match = new RegExp(`${prefix}\\s*(\\d+)\\s*条`).exec(text ?? '')
    if (match?.[1] !== undefined) return Number(match[1])
    const fallback = new RegExp(`${prefix}\\s*(\\d+)`).exec(text ?? '')
    return fallback?.[1] !== undefined ? Number(fallback[1]) : undefined
  }
  function parseMaterialCount(text) {
    const match = /材料\s*(\d+)\s*项/.exec(text ?? '')
    return match?.[1] !== undefined ? Number(match[1]) : undefined
  }
  function parseEvidenceGap(text) {
    const match = /证据不足\s*(\d+)/.exec(text ?? '')
    return match?.[1] !== undefined ? Number(match[1]) : 0
  }
  function outcomeLabel(outcome) {
    return { delivered: '交付完成', partial: '部分完成', blocked: '受阻', no_progress: '没有进展' }[outcome] ?? outcome ?? ''
  }

  function riskOf(item) {
    if (item.type === 'block' || item.type === 'cancel') return 'danger'
    if (item.type === 'rework') return 'warning'
    if (item.type === 'report') {
      if (parseOutcome(item.text) === 'blocked') return 'danger'
      if (parseEvidenceGap(item.text) > 0) return 'warning'
    }
    if (item.type === 'status' && /blocked|受阻/.test(item.text ?? '')) return 'danger'
    return null
  }

  function summaryOf(item, scenario) {
    const text = item.text ?? ''
    switch (item.type) {
      case 'created':
        return '指挥官创建任务，初始状态为草稿。'
      case 'status': {
        const changes = (item.changes ?? []).filter((change) => change.field === 'status')
        if (changes.length > 0) {
          const change = changes[0]
          const to = change.after
          if (to === 'review') return '任务转入<strong>待验收</strong>，等待人确认后才会进入已验收。'
          if (to === 'blocked') return '任务转入<strong>受阻</strong>，等待人工处理。'
          if (to === 'running') return '工作会话开始执行，任务转入<strong>运行中</strong>。'
          return `任务状态从 ${h(STATUS[change.before] ?? change.before)} 变为 <strong>${h(STATUS[to] ?? to)}</strong>。`
        }
        return text
      }
      case 'edit':
      case 'user_edit': {
        const rows = (item.changes ?? []).filter((change) => change.field)
        if (rows.length === 0) return text
        return rows.map((change) => `${h(FIELD_LABEL[change.field] ?? change.field)}：${h(valueText(change.before))} → <strong>${h(valueText(change.after))}</strong>`).join('；')
      }
      case 'dispatch':
      case 'continue': {
        const round = item.round ?? 1
        const target = roundTarget(scenario, round)
        const dispatch = dispatchForRound(scenario, round)
        const mode = dispatch?.finalTarget?.mode
        return `第 ${round} 轮${item.type === 'continue' ? '继续' : ''}派发到「${h(target)}」${mode === 'attach' ? '，沿用现有工作会话' : mode === 'new' ? '，新建工作会话' : ''}。`
      }
      case 'session_stop': {
        return '工作会话回合结束，最后一条回复已回传给指挥官；验收项尚未整理前不会出现。'
      }
      case 'report': {
        const outcome = parseOutcome(text)
        const acceptance = parseCount(text, '验收')
        const materials = parseMaterialCount(text)
        const gap = parseEvidenceGap(text)
        const lead = outcome === 'delivered' ? '工作会话交付完成'
          : outcome === 'partial' ? '工作会话部分完成'
            : outcome === 'blocked' ? '工作会话受阻'
              : outcome === 'no_progress' ? '工作会话本轮没有进展'
                : '工作会话回合结束'
        const bits = []
        if (acceptance !== undefined) bits.push(`整理出 ${acceptance} 条验收`)
        if (materials !== undefined) bits.push(`${materials} 项材料`)
        const head = bits.length > 0 ? `${lead}；指挥官${bits.join('、')}。` : `${lead}；指挥官整理了本轮报告。`
        return gap > 0 ? `${head}<strong>${gap} 条验收证据不足</strong>，当前不能验收通过。` : head
      }
      case 'accept': {
        const round = item.round ?? 1
        const by = item.actor === 'commander' ? '指挥官' : '人'
        return `第 ${round} 轮验收通过（${by}确认），任务进入已验收。`
      }
      case 'rework':
        return '本轮被退回返工，等待指挥官重新派发。'
      case 'continue_request':
        return `人从看板留下继续派发批注，任务状态保持 ${h(STATUS[scenario.task.status] ?? scenario.task.status)}。`
      case 'set_dependencies': {
        const added = item.deps?.added ?? []
        const removed = item.deps?.removed ?? []
        const parts = []
        if (added.length > 0) parts.push(`新增 ${added.map((id) => relatedMeta(scenario, id).title).map(h).join('、')}`)
        if (removed.length > 0) parts.push(`移除 ${removed.map((id) => relatedMeta(scenario, id).title).map(h).join('、')}`)
        return `更新任务依赖：${parts.join('；') || text}。`
      }
      case 'block':
        return '任务被标记为<strong>受阻</strong>，等待人工处理。'
      case 'recover':
        return '任务从受阻恢复，重新进入可派发状态。'
      case 'cancel':
        return '任务被取消，关联工作会话停止。'
      default:
        return h(text)
    }
  }

  function impactOf(item) {
    switch (item.type) {
      case 'status': {
        const to = (item.changes ?? []).find((change) => change.field === 'status')?.after
        if (to === 'review') return { tone: 'warning', text: '任务进入待验收；人验收前不会解锁下游任务。' }
        if (to === 'blocked') return { tone: 'danger', text: '任务停止推进，直到人工恢复；不会自动重试。' }
        if (to === 'running') return { tone: 'brand', text: '工作会话开始消耗轮次与能力；产出由下一份报告收口。' }
        return null
      }
      case 'report': {
        const gap = parseEvidenceGap(item.text)
        if (gap > 0) return { tone: 'warning', text: `${gap} 条验收证据不足，任务不能验收通过，需要继续派发补证据。` }
        if (parseOutcome(item.text) === 'delivered') return { tone: 'success', text: '本轮交付完成，验收项已整理，可进入人验收。' }
        return null
      }
      case 'continue_request':
        return { tone: 'neutral', text: '只通知指挥官，不会直接派发；任务保持待验收。' }
      case 'set_dependencies':
        return { tone: 'neutral', text: '依赖全部验收前，派发会被拒绝；不会自动改依赖任务状态。' }
      case 'block':
        return { tone: 'danger', text: '任务已停止推进；恢复前不会自动派发，也不会自动重试。' }
      case 'accept':
        return { tone: 'success', text: '任务完成，下游依赖被解锁。' }
      case 'cancel':
        return { tone: 'danger', text: '任务终止；关联工作会话按取消路径停止。' }
      case 'rework':
        return { tone: 'warning', text: '任务回到待继续派发，需要指挥官确认后才进入下一轮。' }
      case 'session_stop':
        return { tone: 'neutral', text: '等待指挥官整理报告；此时还没有新的验收项。' }
      default:
        return null
    }
  }

  function eventKey(item, index) {
    return `ev_${index}_${item.type ?? 'x'}_${item.at ?? 0}`
  }

  function sortedTimeline(scenario) {
    return [...(scenario.detail.timeline ?? [])]
      .map((item, index) => ({ ...item, _key: eventKey(item, index) }))
      .sort((left, right) => (left.at ?? Infinity) - (right.at ?? Infinity))
  }

  function filterTimeline(scenario, ui) {
    const all = sortedTimeline(scenario)
    if (ui.round === 'all') return all
    return all.filter((item) => item.round === Number(ui.round))
  }

  function groupTimeline(scenario, events) {
    const groups = []
    const byKey = new Map()
    for (const item of events) {
      const key = item.round === undefined || item.round === null ? 'task' : `r${item.round}`
      if (!byKey.has(key)) {
        const group = { key, round: item.round, events: [] }
        byKey.set(key, group)
        groups.push(group)
      }
      byKey.get(key).events.push(item)
    }
    return groups.sort((left, right) => {
      if (left.round === undefined) return -1
      if (right.round === undefined) return 1
      return left.round - right.round
    })
  }

  /* ------------------------------------------------------------------ render */
  const DEFAULT_STATE = {
    round: 'all',
    expanded: new Set(),
    collapsed: new Set(),
    goalExpanded: false,
    menuOpen: false,
  }

  let scenario = null
  let ui = { ...DEFAULT_STATE, expanded: new Set(), collapsed: new Set() }
  let currentState = 'default'
  let modalOpen = true
  let pendingFocus = null
  let autoScrollPending = true

  function renderHead(task) {
    const workspace = workspaceMeta(scenario, task.workspaceId)
    const menu = ui.menuOpen ? `
      <div class="menu-pop" data-menu>
        ${task.primarySessionId ? `<button type="button" data-action="open-session">${icon('terminal')}打开主会话</button>` : ''}
        <button type="button" data-action="copy-id">${icon('copy')}复制任务 ID</button>
        ${(canPause(task) || canArchive(task) || canCancel(task)) ? '<div class="menu-sep"></div>' : ''}
        ${canPause(task) ? `<button type="button" data-action="pause">${icon('pause')}暂停工作会话</button>` : ''}
        ${canArchive(task) ? `<button type="button" data-action="archive">${icon('archive')}归档任务</button>` : ''}
        ${canCancel(task) ? `<button type="button" class="danger" data-action="cancel">${icon('trash')}取消任务</button>` : ''}
      </div>` : ''
    return `
      <header class="modal-head">
        <div class="modal-identity">
          <div class="modal-kicker">
            <span>任务详情</span><span class="sep">/</span><span>看板 · ${h(STATUS[task.status] ?? task.status)}</span><span class="sep">/</span>
            <span class="task-id">${h(task.id)}</span>
          </div>
          <div class="modal-title-row">
            <h2 class="modal-title" id="task-modal-title">${h(task.title)}</h2>
            ${statusPill(task.status)}
          </div>
          <div class="modal-submeta">
            ${priorityTag(task.priority)}
            <span class="dot-sep"></span>
            <span>${h(roundLabel(task.round))}</span>
            <span class="dot-sep"></span>
            <span>v${h(task.version ?? 0)}${scenario.detail.rev !== undefined ? ` · rev ${h(scenario.detail.rev)}` : ''}</span>
            <span class="dot-sep"></span>
            <span>${h(workspace.name)}</span>
            <span class="dot-sep"></span>
            <span title="${h(fmtAbs(task.updatedAt))}">更新于 ${h(fmtClock(task.updatedAt))} · ${h(fmtRelative(task.updatedAt))}</span>
          </div>
        </div>
        <div class="modal-head-actions">
          ${task.primarySessionId ? `<button type="button" class="btn" data-action="open-session" title="打开主会话">${icon('terminal')}<span>打开主会话</span></button>` : ''}
          <div class="menu-wrap">
            <button type="button" class="icon-btn" data-action="toggle-menu" aria-label="更多操作" aria-haspopup="menu" aria-expanded="${ui.menuOpen}">${icon('more')}</button>
            ${menu}
          </div>
          <button type="button" class="icon-btn" data-close aria-label="关闭任务详情">${icon('close')}</button>
        </div>
      </header>`
  }

  function stageState(status) {
    const order = ['proposed', 'running', 'review', 'done']
    const index = status === 'draft' || status === 'proposed' ? 0 : status === 'queued' || status === 'running' || status === 'blocked' ? 1 : status === 'review' ? 2 : 3
    return { order, index }
  }

  function renderStage(task) {
    const stages = [
      { key: 'proposed', label: '待派发' },
      { key: 'running', label: '运行中' },
      { key: 'review', label: '待验收' },
      { key: 'done', label: '已验收' },
    ]
    const { index } = stageState(task.status)
    const terminal = task.status === 'done' || task.status === 'cancelled' || task.status === 'archived'
    return `<div class="stage-rail" aria-label="任务阶段">
      ${stages.map((stage, i) => {
        const state = terminal ? (i === 3 ? 'active' : 'done') : i < index ? 'done' : i === index ? 'active' : 'todo'
        const blocked = task.status === 'blocked' && i === index
        return `<span class="stage" data-state="${state}" data-blocked="${blocked}"><i></i>${h(stage.label)}</span>`
      }).join('')}
    </div>`
  }

  function renderWorkspaceRows(task) {
    const round = task.round
    const dispatch = round === undefined || round === null ? undefined : dispatchForRound(scenario, round)
    const session = round === undefined || round === null ? undefined : currentRoundSessions(task)[0]
    const workspaceId = dispatch?.finalTarget?.workspaceId ?? session?.workspaceId ?? task.workspaceId
    if (workspaceId === undefined || workspaceId === '') return '<div class="dep-note">还没有绑定工作区。</div>'
    const ws = workspaceMeta(scenario, workspaceId)
    const hasRound = round !== undefined && round !== null
    const actionAttrs = hasRound
      ? ` data-action="jump-round" data-round="${h(round)}" role="button" tabindex="0" title="定位第 ${h(round)} 轮事件"`
      : ''
    return `<div class="entity-list">
      <div class="entity-row is-current${hasRound ? ' clickable' : ''}"${actionAttrs}>
        <span class="entity-icon">${icon('folder')}</span>
        <div class="entity-main">
          <div class="entity-title"><b>${h(ws.name)}</b>${hasRound ? `<span class="tag brand">第 ${h(round)} 轮</span>` : '<span class="tag">建议</span>'}</div>
          <div class="entity-sub"><span class="mono" title="${h(ws.path)}">${h(ws.path || '未记录路径')}</span> · ${hasRound ? '本轮目标工作区' : '尚未派发'}</div>
        </div>
        <span class="entity-action entity-action-hint">${icon(hasRound ? 'arrow-down' : 'info', 'icon-sm')}</span>
      </div>
    </div>`
  }

  function renderSessionRows(task) {
    const rows = currentRoundSessions(task)
    if (rows.length === 0) {
      return `<div class="dep-note">${task.round === undefined || task.round === null ? '尚未派发；本轮还没有工作会话。' : '本轮还没有工作会话。'}</div>`
    }
    return `<div class="entity-list">${rows.map((row) => {
      const primary = row.sessionId === task.primarySessionId
      return `<div class="entity-row is-current clickable" data-action="open-session" data-session-id="${h(row.sessionId ?? '')}" role="button" tabindex="0" title="打开工作会话">
        <span class="entity-icon">${icon('terminal')}</span>
        <div class="entity-main">
          <div class="entity-title"><b>${h(row.sessionTitle || '未命名会话')}</b>${primary ? '<span class="tag brand">主会话</span>' : `<span class="tag">第 ${h(row.round ?? '—')} 轮</span>`}</div>
          <div class="entity-sub">${h(row.workspaceName || row.workspaceId)} · <span class="mono">${h(row.sessionId)}</span> · ${h(SESSION_STATUS[row.status] ?? row.status ?? '未知')}</div>
        </div>
        <span class="entity-action entity-action-hint">${icon('external', 'icon-sm')}</span>
      </div>`
    }).join('')}</div>`
  }

  function renderDependencies(task) {
    const deps = task.dependsOn ?? []
    const waiting = task.waitingFor ?? []
    const rows = deps.map((id) => {
      const meta = relatedMeta(scenario, id)
      const isWaiting = waiting.includes(id)
      return `<div class="dep-row">
        <span class="dep-state ${meta.status === 'done' ? 'done' : isWaiting ? 'waiting' : ''}"></span>
        <span class="dep-title">${h(meta.title)}</span>
        <span class="dep-meta">${isWaiting ? '等待验收' : h(STATUS[meta.status] ?? meta.status)}</span>
      </div>`
    }).join('')
    const waitingText = waiting.length > 0
      ? `等待 ${waiting.map((id) => relatedMeta(scenario, id).title).map(h).join('、')} 验收`
      : '依赖已满足'
    return `
      ${deps.length === 0 ? '<div class="dep-note">没有前置依赖。</div>' : `<div class="entity-list">${rows}</div>`}
      <div class="dep-note ${waiting.length > 0 ? 'warning' : 'success'}">${icon(waiting.length > 0 ? 'clock' : 'check')}${h(waitingText)}${task.ready === true ? ' · 已就绪' : ''}</div>
      ${task.pendingDispatch === true ? '<div class="dep-note">有未决的派发确认，处理前不能继续派发。</div>' : ''}
      ${task.block?.reason ? `<div class="dep-note danger">${icon('alert')}${h(task.block.reason)}</div>` : ''}`
  }

  function renderAcceptance(task) {
    const items = scenario.detail.acceptance ?? []
    if (items.length === 0) return '<div class="dep-note">还没有验收项；报告整理后出现。</div>'
    const summary = acceptanceSummary(items)
    const percent = summary.total === 0 ? 0 : Math.round((summary.good / summary.total) * 100)
    return `
      <div class="acc-progress">
        <div class="acc-bar"><i style="width:${percent}%" data-warn="${summary.good < summary.total}"></i></div>
        <span>${summary.good}/${summary.total} 有证据</span>
      </div>
      <div class="acc-list">${items.map((item) => {
        const good = item.state === 'evidence_present'
        return `<div class="acc-item" data-state="${h(item.state ?? 'insufficient')}">
          ${icon(good ? 'check-circle' : 'alert')}
          <div class="acc-main">
            <div class="acc-text">${h(item.text ?? '')}</div>
            ${item.evidence ? `<div class="acc-evidence"><b>证据</b> ${h(item.evidence)}</div>` : '<div class="acc-evidence empty">尚未提供证据</div>'}
            ${item.verify ? `<div class="acc-verify"><span>验证</span> ${h(item.verify)}</div>` : ''}
          </div>
        </div>`
      }).join('')}</div>`
  }

  function materialIcon(kind) {
    return kind === 'image' ? 'image' : kind === 'link' ? 'link' : 'file'
  }
  function renderMaterials() {
    const items = scenario.detail.reportMaterials ?? []
    if (items.length === 0) return '<div class="dep-note">还没有报告材料。</div>'
    return `<div class="mat-list">${items.map((item) => `
      <div class="mat-row">
        <span class="mat-icon">${icon(materialIcon(item.kind))}</span>
        <div class="mat-main">
          <div class="mat-title" title="${h(item.title)}">${h(item.title)}</div>
          <div class="mat-meta">${h(item.kind === 'link' ? '链接' : item.kind === 'image' ? '图片' : '文件')}${item.meta?.mime ? ` · ${h(item.meta.mime)}` : ''}${item.acceptanceIds?.length ? ` · 关联 ${h(item.acceptanceIds.length)} 条验收` : ''}</div>
        </div>
        <span class="mat-state ${item.state === 'ok' ? 'ok' : item.state === 'missing' ? 'missing' : ''}">${h(MATERIAL_STATE[item.state] ?? item.state ?? '')}</span>
      </div>`).join('')}</div>`
  }

  function renderMetaPane(task) {
    const goal = (task.goal ?? '').trim()
    const runtime = task.runtime
    const acceptance = scenario.detail.acceptance ?? []
    const summary = acceptanceSummary(acceptance)
    const roundName = task.round === undefined || task.round === null ? '尚未派发' : `第 ${task.round} 轮`
    const sessions = currentRoundSessions(task)
    return `
      <aside class="meta-pane" aria-label="任务元数据">
        <div class="summary-card">
          <div class="summary-top">
            ${statusPill(task.status)}
            ${priorityTag(task.priority)}
            <span class="cap-badge">${h(roundLabel(task.round))}</span>
            <span class="cap-badge">v${h(task.version ?? 0)}</span>
          </div>
          <div class="summary-goal-row">
            <p class="summary-goal${goal === '' ? ' summary-goal-empty' : ''}" data-open="${ui.goalExpanded}">${goal === '' ? '还没有填写目标。' : h(goal)}</p>
            ${goal !== '' ? `<button type="button" class="link-btn" data-action="toggle-goal" hidden>${ui.goalExpanded ? '收起' : '展开'}</button>` : ''}
          </div>
          <dl class="summary-facts">
            <div class="fact"><dt>当前轮次</dt><dd>${h(roundLabel(task.round))}</dd></div>
            <div class="fact"><dt>本轮运行</dt><dd>${runtime ? `${h(fmtDuration(runtime.elapsedMs))} · ${h(runtime.steps)} 步` : '尚未派发'}</dd></div>
            <div class="fact"><dt>更新时间</dt><dd title="${h(fmtAbs(task.updatedAt))}">${h(fmtClock(task.updatedAt))} · ${h(fmtRelative(task.updatedAt))}</dd></div>
            <div class="fact"><dt>版本</dt><dd>v${h(task.version ?? 0)}${scenario.detail.rev !== undefined ? ` · rev ${h(scenario.detail.rev)}` : ''}</dd></div>
          </dl>
          ${renderStage(task)}
          <div class="summary-deps">
            <div class="summary-deps-head">
              ${icon('link')}<span>依赖与等待</span>
              <span class="summary-deps-count">${h((task.dependsOn ?? []).length)} 前置 · ${h((task.waitingFor ?? []).length)} 未满足</span>
            </div>
            ${renderDependencies(task)}
          </div>
        </div>

        <section class="meta-section">
          <div class="meta-sec-head">${icon('folder')}<span class="meta-sec-title">工作区与会话</span><span class="meta-sec-count">${roundName} · ${h(sessions.length)} 个会话</span></div>
          <div class="meta-sec-sub">点击工作区定位本轮事件，点击会话打开工作会话</div>
          ${renderWorkspaceRows(task)}
          <div style="height:8px"></div>
          ${renderSessionRows(task)}
        </section>

        <section class="meta-section" data-section="acceptance">
          <div class="meta-sec-head">${icon('check-circle')}<span class="meta-sec-title">验收项</span><span class="meta-sec-count">${h(roundName)} · ${h(summary.good)}/${h(summary.total)} 有证据</span></div>
          ${renderAcceptance(task)}
        </section>

        <section class="meta-section" data-section="materials">
          <div class="meta-sec-head">${icon('file')}<span class="meta-sec-title">报告材料</span><span class="meta-sec-count">${h(roundName)} · ${h((scenario.detail.reportMaterials ?? []).length)} 项</span></div>
          ${renderMaterials()}
        </section>
      </aside>`
  }

  function renderFilterBar(all, filtered) {
    const rounds = [...new Set(all.filter((item) => item.round !== undefined && item.round !== null).map((item) => item.round))].sort((a, b) => a - b)
    const options = [
      { key: 'all', label: '全部轮次', count: all.length },
      ...rounds.map((round) => ({ key: String(round), label: `第 ${round} 轮`, count: all.filter((item) => item.round === round).length })),
    ]
    const active = String(ui.round)
    return `<div class="timeline-toolbar">
      <div class="tl-title-row">
        <div class="tl-heading">
          <h2>时间线</h2>
          <p>${ui.round === 'all' ? `${all.length} 个事件 · ${new Set(all.map((item) => item.round ?? 'task')).size} 个分组` : `显示 ${filtered.length} / ${all.length} 个事件`}${all.length > 1 ? ` <span class="tl-jump"><button type="button" data-action="jump-top">从头看</button><span>·</span><button type="button" data-action="jump-current">当前轮</button></span>` : ''}</p>
        </div>
      </div>
      ${all.length === 0 ? '' : `<div class="tl-filter-row" role="group" aria-label="按轮次筛选">
        ${options.map((option) => `
          <button type="button" class="tl-type${active === option.key ? ' is-active' : ''}" data-action="set-round" data-round="${h(option.key)}" aria-pressed="${active === option.key}">
            ${h(option.label)}<span class="n">${h(option.count)}</span>
          </button>`).join('')}
      </div>`}
    </div>`
  }

  function renderEmptyTimeline(task) {
    const isDraft = task.status === 'draft' || task.status === 'proposed'
    return `<div class="tl-empty">
      <span class="tl-empty-icon">${icon('spark', 'icon-lg')}</span>
      <h3>${isDraft ? '任务刚创建，还没有事件' : '还没有可展示的事件'}</h3>
      <p>${isDraft ? '派发前不会产生轮次、会话与验收项。左列已经就位，右侧会随着第一个派发事件开始生长。' : '这个任务还没有写入 timeline。等第一个派发或报告落库后，事件会按轮次出现在这里。'}</p>
      <div class="tl-next">
        <div class="tl-next-head">接下来会发生什么</div>
        <div class="tl-next-step"><span class="step-index">1</span><span><b>指挥官确认派发</b> · 选择工作区与会话</span></div>
        <div class="tl-next-step"><span class="step-index">2</span><span><b>工作会话执行</b> · 回传回合结束与最后回复</span></div>
        <div class="tl-next-step"><span class="step-index">3</span><span><b>报告整理</b> · 生成验收项、材料与状态变更</span></div>
      </div>
      <div class="tl-empty-actions">
        <button type="button" class="btn" data-action="copy-id">${icon('copy')}复制任务 ID</button>
        <button type="button" class="btn" data-action="cancel">${icon('close')}取消任务</button>
      </div>
    </div>`
  }

  function renderGroupHead(group, task, filteredCount) {
    if (group.round === undefined) {
      return `<div class="tl-group-head">
        <span class="tl-round-badge">任</span>
        <div class="tl-group-title"><b>任务级事件</b><span>创建、依赖与人工改动</span></div>
        <div class="tl-group-right"><span class="tl-group-count">${h(filteredCount)} 条</span><button type="button" class="tl-group-toggle" data-action="toggle-group" data-group="${h(group.key)}" aria-label="折叠分组">${icon('chevron-down')}</button></div>
      </div>`
    }
    const current = task.round === group.round
    const target = roundTarget(scenario, group.round)
    const times = group.events.map((item) => item.at).filter(Boolean)
    const range = times.length > 0 ? fmtRange(Math.min(...times), Math.max(...times)) : ''
    return `<div class="tl-group-head">
      <span class="tl-round-badge">${h(group.round)}</span>
      <div class="tl-group-title">
        <b>第 ${h(group.round)} 轮</b>
        ${target ? `<span>${h(target)}</span>` : ''}
        ${current ? '<span class="tl-current-tag">当前</span>' : ''}
      </div>
      <div class="tl-group-right">
        <span class="tl-group-count">${h(filteredCount)} 条</span>
        ${range ? `<span class="tl-group-range">${h(range)}</span>` : ''}
        <button type="button" class="tl-group-toggle" data-action="toggle-group" data-group="${h(group.key)}" aria-label="折叠分组">${icon('chevron-down')}</button>
      </div>
    </div>`
  }

  function renderEvent(item, task) {
    const meta = typeMeta(item)
    const risk = riskOf(item)
    const actor = actorOf(item)
    const role = ACTOR[actor] ?? ACTOR.host
    const expanded = ui.expanded.has(item._key)
    const impact = impactOf(item)
    const summary = summaryOf(item, scenario)
    const round = roundData(scenario, item.round)
    let quote = ''
    if (item.type === 'continue_request') {
      const raw = item.text ?? ''
      const text = raw.split('：').slice(1).join('：').trim()
      if (text !== '') quote = `<blockquote class="tl-quote">${h(text)}</blockquote>`
    }
    if (item.type === 'rework') {
      const text = (item.text ?? '').split('：').slice(1).join('：').trim()
      if (text !== '') quote = `<blockquote class="tl-quote">${h(text)}</blockquote>`
    }
    if (item.type === 'block' && item.reason) {
      quote = `<blockquote class="tl-quote">${h(item.reason)}</blockquote>`
    }
    const showImpact = impact !== null && impact !== undefined
    const expandedHtml = expanded ? renderDetails(item, task, round) : ''
    return `<article class="tl-event" data-key="${h(item._key)}" data-tone="${risk ?? meta.tone ?? ''}" data-risk="${risk ?? ''}" data-expanded="${expanded}" data-type="${h(item.type ?? '')}">
      <div class="tl-marker"><span class="tl-dot" data-actor="${actor}" title="${h(role.label)}">${icon(role.icon)}</span></div>
      <div class="tl-event-body" data-action="toggle-event" data-key="${h(item._key)}" role="button" tabindex="0" aria-expanded="${expanded}" title="${expanded ? '点击收起' : '点击展开'}">
        <div class="tl-meta">
          <span class="tl-who" data-actor="${actor}">${h(role.label)}</span>
          ${typeChip(item, risk ? (risk === 'warning' ? 'warning' : 'danger') : undefined)}
          ${risk ? `<span class="tl-risk-tag${risk === 'warning' ? ' warning' : ''}">${risk === 'warning' ? '需注意' : '高风险'}</span>` : ''}
          ${timeHtml(item.at)}
          <span class="tl-chevron">${icon('chevron-down')}</span>
        </div>
        <p class="tl-summary">${summary}</p>
        ${quote}
        ${showImpact ? `<div class="tl-impact" data-tone="${h(impact.tone)}">${icon(impact.tone === 'danger' ? 'alert' : impact.tone === 'warning' ? 'alert' : impact.tone === 'success' ? 'check' : 'info')}<span><b>影响</b> ${h(impact.text)}</span></div>` : ''}
        ${expandedHtml}
      </div>
    </article>`
  }

  function renderDiff(changes) {
    const rows = (changes ?? []).filter((change) => change.field)
    if (rows.length === 0) return ''
    return `<div class="diff-table">${rows.map((change) => {
      const field = change.field
      let before = valueText(change.before)
      let after = valueText(change.after)
      if (field === 'dependsOn' && Array.isArray(change.before) && Array.isArray(change.after)) {
        const added = change.after.filter((id) => !change.before.includes(id))
        const removed = change.before.filter((id) => !change.after.includes(id))
        before = removed.length > 0 ? removed.map((id) => relatedMeta(scenario, id).title).join('、') : '—'
        after = added.length > 0 ? added.map((id) => relatedMeta(scenario, id).title).join('、') : '—'
      }
      if (field === 'status') {
        before = STATUS[before] ?? before
        after = STATUS[after] ?? after
      }
      return `<div class="diff-row"><span class="k">${h(FIELD_LABEL[field] ?? field)}</span><span class="before">${h(before)}</span><span class="arrow">→</span><span class="after">${h(after)}</span></div>`
    }).join('')}</div>`
  }

  function renderDetails(item, task, round) {
    const raw = `<div class="detail-raw">audit: ${h(item.text)}</div>`
    const head = (label = '事件详情') => `<div class="detail-head">${icon('info')}<b>${h(label)}</b><span>· 来自 GET /commander/tasks/:id</span></div>`
    const session = item.sessionId ? (scenario.detail.sessions ?? []).find((row) => row.sessionId === item.sessionId) : undefined
    switch (item.type) {
      case 'created':
        return `<div class="tl-details">${head()}
          <div class="detail-grid">
            <div class="d-k"><dt>任务 ID</dt><dd class="mono">${h(task.id)}</dd></div>
            <div class="d-k"><dt>创建时间</dt><dd>${h(fmtAbs(task.createdAt))} · ${h(fmtRelative(task.createdAt))}</dd></div>
            <div class="d-k"><dt>初始状态</dt><dd>draft</dd></div>
            <div class="d-k"><dt>操作者</dt><dd>指挥官</dd></div>
          </div>${raw}</div>`
      case 'dispatch':
      case 'continue': {
        const dispatch = dispatchForRound(scenario, item.round ?? 1)
        const target = dispatch?.finalTarget ?? {}
        const ws = workspaceMeta(scenario, target.workspaceId)
        return `<div class="tl-details">${head(item.type === 'continue' ? '继续派发回执' : '首次派发回执')}
          <div class="detail-grid">
            <div class="d-k"><dt>目标工作区</dt><dd>${h(ws.name)}</dd></div>
            <div class="d-k"><dt>派发方式</dt><dd>${h(target.mode === 'attach' ? '沿用现有会话' : '新建会话')}</dd></div>
            <div class="d-k"><dt>工作会话</dt><dd class="mono">${h(target.sessionId ?? item.sessionId ?? '—')}</dd></div>
            <div class="d-k"><dt>结果</dt><dd>${h(dispatch?.outcome ?? 'confirmed')}</dd></div>
          </div>
          ${session ? `<div class="entity-row" style="margin-top:8px"><span class="entity-icon">${icon('terminal')}</span><div class="entity-main"><div class="entity-title"><b>${h(session.sessionTitle)}</b><span class="tag">${h(SESSION_STATUS[session.status] ?? session.status)}</span></div><div class="entity-sub mono">${h(session.sessionId)}</div></div></div>` : ''}
          <div class="detail-note neutral">工作会话收到的 brief 由 Host 原样投递，可通过回执核对目标与原文。</div>
          <div class="detail-head" style="margin-top:9px">${icon('send')}<b>派发原文</b><span>· brief</span></div>
          <blockquote class="detail-quote long">${h(dispatch?.brief ?? '未记录 brief')}</blockquote>
          ${(target.sessionId ?? item.sessionId) ? `<div class="detail-actions"><button type="button" class="btn" data-size="sm" data-action="open-session" data-session-id="${h(target.sessionId ?? item.sessionId)}">${icon('terminal')}打开工作会话</button></div>` : ''}
          ${raw}</div>`
      }
      case 'session_stop':
        return `<div class="tl-details">${head('工作会话回复')}
          <div class="detail-grid">
            <div class="d-k"><dt>工作会话</dt><dd class="mono">${h(item.sessionId ?? '—')}</dd></div>
            <div class="d-k"><dt>会话标题</dt><dd>${h(session?.sessionTitle ?? '未命名会话')}</dd></div>
            <div class="d-k"><dt>seq</dt><dd class="mono">${h(item.seq ?? '—')}</dd></div>
            <div class="d-k"><dt>回合</dt><dd>第 ${h(item.round ?? '—')} 轮</dd></div>
          </div>
          <div class="detail-note neutral">回合结束后最后回复已回传。验收项要等 commander_task_report 整理后才出现。</div>
          ${item.sessionId ? `<div class="detail-actions"><button type="button" class="btn" data-size="sm" data-action="open-session" data-session-id="${h(item.sessionId)}">${icon('terminal')}打开工作会话</button></div>` : ''}
          ${raw}</div>`
      case 'report': {
        const summary = round.summary
        const items = round.acceptance ?? []
        const materials = round.materials ?? []
        const gap = parseEvidenceGap(item.text)
        return `<div class="tl-details">${head('报告与验收')}
          <div class="detail-grid">
            <div class="d-k"><dt>outcome</dt><dd>${h(parseOutcome(item.text) ?? '—')} · ${h(outcomeLabel(parseOutcome(item.text)))}</dd></div>
            <div class="d-k"><dt>验收</dt><dd>${h(items.length)} 条 · 证据不足 ${h(gap)}</dd></div>
            <div class="d-k"><dt>材料</dt><dd>${h(materials.length)} 项</dd></div>
            <div class="d-k"><dt>轮次</dt><dd>第 ${h(item.round ?? '—')} 轮</dd></div>
          </div>
          ${summary?.text ? `<div class="detail-head" style="margin-top:9px">${icon('doc')}<b>报告摘要</b><span>· 指挥官整理</span></div><blockquote class="detail-quote">${h(summary.text)}</blockquote>` : ''}
          ${items.length > 0 ? `<div class="mini-acc">${items.map((acc) => `<div class="mini-acc-row" data-state="${h(acc.state)}">${icon(acc.state === 'evidence_present' ? 'check-circle' : 'alert')}<span>${h(acc.text)}${acc.state === 'insufficient' ? ' <span class="muted">（证据不足）</span>' : ''}</span></div>`).join('')}</div>` : ''}
          ${materials.length > 0 ? `<div class="mini-mat">${materials.map((mat) => `<span>${icon(materialIcon(mat.kind))}${h(mat.title)}</span>`).join('')}</div>` : ''}
          ${gap > 0 ? `<div class="detail-note">${h(gap)} 条验收证据不足；可以继续派发补证据，或由人决定是否接受。</div>` : ''}
          ${raw}</div>`
      }
      case 'continue_request':
        return `<div class="tl-details">${head('看板批注')}
          <div class="detail-grid">
            <div class="d-k"><dt>来源</dt><dd>看板「继续派发」</dd></div>
            <div class="d-k"><dt>目标轮次</dt><dd>第 ${h(item.round ?? '—')} 轮</dd></div>
            <div class="d-k"><dt>任务状态</dt><dd>保持 ${h(STATUS[task.status] ?? task.status)}</dd></div>
            <div class="d-k"><dt>操作者</dt><dd>人</dd></div>
          </div>
          <div class="detail-note neutral">批注只通知指挥官，不会直接 prompt 工作会话，也不会自动改状态。</div>
          ${raw}</div>`
      case 'set_dependencies':
        return `<div class="tl-details">${head('依赖变更')}
          ${renderDiff(item.changes ?? [])}
          <div class="detail-note neutral">依赖全部 done/archived 前，派发会被拒绝；依赖任务状态不会被自动改写。</div>
          ${raw}</div>`
      case 'edit':
      case 'user_edit':
        return `<div class="tl-details">${head('字段差异')}
          ${renderDiff(item.changes ?? [])}
          ${raw}</div>`
      case 'rework':
        return `<div class="tl-details">${head('返工')}
          <div class="detail-grid">
            <div class="d-k"><dt>轮次</dt><dd>第 ${h(item.round ?? '—')} 轮</dd></div>
            <div class="d-k"><dt>退回人</dt><dd>${item.actor === 'commander' ? '指挥官' : '人'}</dd></div>
            <div class="d-k"><dt>任务状态</dt><dd>保持 ${h(STATUS[task.status] ?? task.status)}</dd></div>
            <div class="d-k"><dt>下一步</dt><dd>指挥官继续派发</dd></div>
          </div>
          <blockquote class="detail-quote">${h(item.text)}</blockquote>
          <div class="detail-note">返工不会直接派发；任务保持待验收，等待指挥官确认后进入下一轮。</div>
          ${raw}</div>`
      case 'status':
        return `<div class="tl-details">${head('状态变更')}
          ${renderDiff(item.changes ?? [])}
          <div class="detail-note neutral">状态只能经 transitionTask 写入；这里展示的是 Host 落库后的审计行。</div>
          ${raw}</div>`
      case 'accept':
        return `<div class="tl-details">${head('验收')}
          <div class="detail-grid">
            <div class="d-k"><dt>轮次</dt><dd>第 ${h(item.round ?? '—')} 轮</dd></div>
            <div class="d-k"><dt>确认人</dt><dd>${item.actor === 'commander' ? '指挥官' : '人'}</dd></div>
            <div class="d-k"><dt>结果</dt><dd>review → done</dd></div>
            <div class="d-k"><dt>下游</dt><dd>${h(task.hasPendingDependents ? '有未终结后继，需交接说明' : '无')}</dd></div>
          </div>
          ${task.acceptNote?.text ? `<blockquote class="detail-quote">${h(task.acceptNote.text)}</blockquote>` : ''}
          ${raw}</div>`
      case 'block':
        return `<div class="tl-details">${head('受阻')}
          <div class="detail-note danger">${h(item.reason ?? item.text)}</div>
          <div class="detail-grid" style="margin-top:7px">
            <div class="d-k"><dt>block.code</dt><dd class="mono">${h(task.block?.code ?? '—')}</dd></div>
            <div class="d-k"><dt>since</dt><dd>${h(fmtAbs(task.block?.since ?? item.at))}</dd></div>
            <div class="d-k"><dt>自动重试</dt><dd>不会</dd></div>
            <div class="d-k"><dt>下一步</dt><dd>人工恢复或取消</dd></div>
          </div>
          ${raw}</div>`
      default:
        return `<div class="tl-details">${head()}<blockquote class="detail-quote">${h(item.text)}</blockquote>${raw}</div>`
    }
  }

  function renderTimeline(task) {
    const all = sortedTimeline(scenario)
    const filtered = filterTimeline(scenario, ui)
    const groups = groupTimeline(scenario, filtered)
    let body = ''
    if (all.length === 0) {
      body = renderEmptyTimeline(task)
    } else if (filtered.length === 0) {
      body = `<div class="tl-filter-empty">
        <span class="tl-empty-icon">${icon('filter', 'icon-lg')}</span>
        <h3>这个轮次还没有事件</h3>
        <p>当前筛选是「第 ${h(ui.round)} 轮」。切换到「全部轮次」看完整时间线。</p>
        <div class="tl-empty-actions"><button type="button" class="btn" data-action="clear-filters">${icon('refresh')}查看全部轮次</button></div>
      </div>`
    } else {
      body = groups.map((group) => {
        const collapsed = ui.collapsed.has(group.key)
        return `<section class="tl-group" data-group="${h(group.key)}" data-current="${group.round === task.round}" data-collapsed="${collapsed}">
          ${renderGroupHead(group, task, group.events.length)}
          <div class="tl-group-body">${group.events.map((item) => renderEvent(item, task)).join('')}</div>
        </section>`
      }).join('')
      if (all.length <= 2 && ui.round === 'all') {
        body += `<div class="tl-small-hint">${icon('info')}<span><b>事件还很少。</b>分组头、事件类型和角色标记会在数据增长后保持不变；空出的高度用「下一步」提示补齐，不堆占位卡。</span></div>`
      }
      if (currentState === 'long-timeline') {
        body += `<button type="button" class="tl-load-more" data-action="load-older">加载更早的 20 条事件（原型示意）</button>
          <div class="tl-end">已显示最近 ${h(all.length)} 条 · 更早事件按组懒加载</div>`
      } else {
        body += `<div class="tl-end">已显示全部 ${h(filtered.length)} 条事件</div>`
      }
    }
    return `<section class="timeline-pane" aria-label="任务时间线">
      ${renderFilterBar(all, filtered)}
      <div class="timeline-scroll">
        ${body}
      </div>
    </section>`
  }

  function renderFooter(task) {
    if (task.status === 'review') {
      const items = scenario.detail.acceptance ?? []
      const summary = acceptanceSummary(items)
      return `<footer class="modal-foot">
        <div class="foot-context">
          <span class="foot-icon" data-tone="warning">${icon('check-circle')}</span>
          <div class="foot-main">
            <b>待你验收 · 证据 ${h(summary.good)}/${h(summary.total)}</b>
            <span>${summary.good < summary.total ? `${h(summary.total - summary.good)} 条证据不足；` : ''}${task.hasPendingDependents ? '有下游任务，验收需交接说明' : '验收后任务进入已验收'}</span>
          </div>
        </div>
        <div class="foot-actions">
          <button type="button" class="btn" data-action="rework">${icon('refresh')}继续派发</button>
          <button type="button" class="btn" data-variant="primary" data-action="accept">${icon('check')}验收通过</button>
        </div>
      </footer>`
    }
    if (task.status === 'blocked') {
      return `<footer class="modal-foot">
        <div class="foot-context">
          <span class="foot-icon" data-tone="danger">${icon('alert')}</span>
          <div class="foot-main">
            <b>任务受阻 · ${h(fmtRelative(task.block?.since ?? task.updatedAt))}开始</b>
            <span>${h(task.block?.reason ?? '等待人工处理')} · 不会自动重试</span>
          </div>
        </div>
        <div class="foot-actions">
          <button type="button" class="btn" data-variant="danger" data-action="cancel">${icon('trash')}取消任务</button>
          <button type="button" class="btn" data-variant="primary" data-action="open-session">${icon('terminal')}打开主会话</button>
        </div>
      </footer>`
    }
    if (task.status === 'proposed' || task.status === 'draft') {
      return `<footer class="modal-foot">
        <div class="foot-context">
          <span class="foot-icon" data-tone="brand">${icon('send')}</span>
          <div class="foot-main">
            <b>等待派发</b>
            <span>派发由指挥官确认；看板只负责显示与命令。</span>
          </div>
        </div>
        <div class="foot-actions">
          <button type="button" class="btn" data-action="cancel">${icon('close')}取消任务</button>
          <button type="button" class="btn" data-variant="primary" data-action="copy-brief">${icon('copy')}复制任务简报</button>
        </div>
      </footer>`
    }
    if (task.status === 'done') {
      return `<footer class="modal-foot">
        <div class="foot-context">
          <span class="foot-icon" data-tone="brand">${icon('check')}</span>
          <div class="foot-main"><b>已验收</b><span>${task.acceptedBy === 'commander' ? '由指挥官验收' : '由人验收'}${task.acceptNote?.text ? ' · 有交接说明' : ''}</span></div>
        </div>
        <div class="foot-actions"><button type="button" class="btn" data-action="archive">${icon('archive')}归档任务</button></div>
      </footer>`
    }
    return `<footer class="modal-foot">
      <div class="foot-context"><span class="foot-icon">${icon('info')}</span><div class="foot-main"><b>${h(STATUS[task.status] ?? task.status)}</b><span>当前状态没有可用的主操作。</span></div></div>
      <div class="foot-actions"><button type="button" class="btn" data-action="open-session">${icon('terminal')}打开主会话</button></div>
    </footer>`
  }

  function syncGoalToggle() {
    const goal = $('.summary-goal')
    const button = $('[data-action="toggle-goal"]')
    if (!goal || !button) return
    if (ui.goalExpanded) {
      button.hidden = false
      button.textContent = '收起'
      return
    }
    button.textContent = '展开'
    button.hidden = goal.scrollHeight <= goal.clientHeight + 1
  }

  function renderModal() {
    const root = $('#modal-root')
    if (!modalOpen) {
      root.innerHTML = ''
      document.body.classList.add('modal-closed')
      return
    }
    document.body.classList.remove('modal-closed')
    const task = scenario.task
    root.innerHTML = `<div class="modal-backdrop" data-close></div>
      <section class="task-modal" role="dialog" aria-modal="true" aria-labelledby="task-modal-title">
        ${renderHead(task)}
        <div class="modal-body">
          ${renderMetaPane(task)}
          ${renderTimeline(task)}
        </div>
        ${renderFooter(task)}
      </section>`
    syncGoalToggle()
    applyAutoScroll()
  }

  function offsetWithin(node, container) {
    let top = 0
    let current = node
    while (current && current !== container) {
      top += current.offsetTop
      current = current.offsetParent
    }
    return top
  }

  function scrollTimelineTo(node) {
    const timeline = $('.timeline-scroll')
    if (!timeline || !node) return
    if (window.matchMedia('(max-width: 960px)').matches) {
      const body = $('.modal-body')
      if (body) body.scrollTop = node.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 46
      return
    }
    timeline.scrollTop = Math.max(0, offsetWithin(node, timeline) - 4)
  }

  function scrollTimelineTop() {
    const timeline = $('.timeline-scroll')
    if (!timeline) return
    if (window.matchMedia('(max-width: 960px)').matches) {
      const body = $('.modal-body')
      const pane = $('.timeline-pane')
      if (body && pane) body.scrollTop = pane.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 1
      return
    }
    timeline.scrollTop = 0
  }

  function applyAutoScroll() {
    if (!autoScrollPending) return
    requestAnimationFrame(() => {
      autoScrollPending = false
      const meta = $('.meta-pane')
      const timeline = $('.timeline-scroll')
      if (meta && currentState === 'long-left') {
        const target = $('[data-section="acceptance"]')
        if (target) meta.scrollTop = Math.max(0, offsetWithin(target, meta) - 10)
      }
      if (timeline && currentState === 'long-timeline') {
        const target = $('.tl-group[data-group="r4"]') ?? $('.tl-group[data-group="r3"]')
        if (target) timeline.scrollTop = Math.max(0, offsetWithin(target, timeline) - 50)
      }
      if (timeline && currentState === 'expanded') {
        const target = $('.tl-event[data-expanded="true"]')
        if (target) timeline.scrollTop = Math.max(0, offsetWithin(target, timeline) - 52)
      }
      if (timeline && currentState === 'risk') {
        const target = $('.tl-event[data-type="block"]')
        if (target) timeline.scrollTop = Math.max(0, offsetWithin(target, timeline) - 120)
      }
      if (currentState === 'filter') {
        if (timeline) timeline.scrollTop = 0
      }
      if (currentState === 'default' && !window.matchMedia('(max-width: 960px)').matches && timeline && document.querySelectorAll('.tl-group').length > 1) {
        const current = document.querySelector('.tl-group[data-current="true"]') ?? document.querySelectorAll('.tl-group')[document.querySelectorAll('.tl-group').length - 1]
        if (current) scrollTimelineTo(current)
      }
      if (pendingFocus === 'timeline' && window.matchMedia('(max-width: 960px)').matches) {
        const body = $('.modal-body')
        const pane = $('.timeline-pane')
        if (body && pane) {
          body.scrollTop = pane.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 1
        }
        pendingFocus = null
      }
    })
  }

  function captureScroll() {
    return {
      meta: $('.meta-pane')?.scrollTop ?? 0,
      timeline: $('.timeline-scroll')?.scrollTop ?? 0,
      page: document.querySelector('.modal-body')?.scrollTop ?? 0,
    }
  }
  function restoreScroll(pos) {
    const meta = $('.meta-pane')
    const timeline = $('.timeline-scroll')
    if (meta) meta.scrollTop = pos.meta
    if (timeline) timeline.scrollTop = pos.timeline
    const page = $('.modal-body')
    if (page && window.matchMedia('(max-width: 960px)').matches) page.scrollTop = pos.page
  }

  function rerender(options = {}) {
    const pos = options.keepScroll === false ? null : captureScroll()
    renderModal()
    if (pos) restoreScroll(pos)
    if (options.focusSelector) {
      requestAnimationFrame(() => {
        const node = $(options.focusSelector)
        if (node) node.focus({ preventScroll: true })
      })
    }
  }

  /* ------------------------------------------------------------------ events */
  function toast(message) {
    const root = $('#toast-root')
    if (!root) return
    const node = document.createElement('div')
    node.className = 'toast'
    node.textContent = message
    root.appendChild(node)
    setTimeout(() => { node.remove() }, 2200)
  }

  function closeModal() {
    modalOpen = false
    renderModal()
    toast('已关闭 · 点击看板卡片重新打开')
  }
  function openModal() {
    modalOpen = true
    autoScrollPending = true
    renderModal()
    requestAnimationFrame(() => {
      const close = $('.task-modal [data-close]')
      if (close) close.focus({ preventScroll: true })
    })
  }

  function setState(name) {
    currentState = name
    autoScrollPending = true
    scenario = buildScenario(name)
    ui = { ...DEFAULT_STATE, expanded: new Set(), collapsed: new Set() }
    if (name === 'expanded') {
      const target = sortedTimeline(scenario).find((item) => item.type === 'report' && item.round === scenario.task.round)
      if (target) ui.expanded.add(target._key)
    }
    if (name === 'filter') {
      ui.round = scenario.task.round ?? 'all'
    }
    if (name === 'long-left') {
      // 左列长内容：把验收区滚到可视区，截图能同时看到长列表与滚动条。
    }
    $$('.proto-states button').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.state === name)
    })
    try {
      const url = new URL(location.href)
      url.searchParams.set('state', name)
      if (name === 'filter') {
        url.searchParams.set('round', String(ui.round))
      } else {
        url.searchParams.delete('round')
      }
      history.replaceState(null, '', url.toString())
    } catch { /* file:// 下部分浏览器可能拒绝 replaceState */ }
    renderModal()
  }

  function onRootClick(event) {
    const closeTarget = event.target.closest('[data-close]')
    if (closeTarget) {
      closeModal()
      return
    }
    const actionNode = event.target.closest('[data-action]')
    if (!actionNode) {
      if (ui.menuOpen && !event.target.closest('.menu-wrap')) {
        ui.menuOpen = false
        rerender({ keepScroll: true })
      }
      return
    }
    const action = actionNode.dataset.action
    if (action === 'toggle-menu') {
      ui.menuOpen = !ui.menuOpen
      rerender({ keepScroll: true, focusSelector: '.menu-wrap .icon-btn' })
      return
    }
    if (action === 'toggle-goal') {
      ui.goalExpanded = !ui.goalExpanded
      rerender({ keepScroll: true })
      return
    }
    if (action === 'toggle-group') {
      const key = actionNode.dataset.group
      if (ui.collapsed.has(key)) ui.collapsed.delete(key)
      else ui.collapsed.add(key)
      rerender({ keepScroll: true })
      return
    }
    if (action === 'toggle-event') {
      if (event.target.closest('.tl-details')) return
      const key = actionNode.dataset.key
      const expanding = !ui.expanded.has(key)
      if (expanding) ui.expanded.add(key)
      else ui.expanded.delete(key)
      const pos = captureScroll()
      renderModal()
      restoreScroll(pos)
      if (expanding) {
        requestAnimationFrame(() => {
          const node = $(`.tl-event[data-key="${key}"]`)
          const timeline = $('.timeline-scroll')
          if (node && timeline) timeline.scrollTop = Math.max(0, offsetWithin(node, timeline) - 80)
        })
      }
      return
    }
    if (action === 'jump-top') {
      scrollTimelineTop()
      return
    }
    if (action === 'jump-current') {
      const groups = document.querySelectorAll('.tl-group')
      const target = document.querySelector('.tl-group[data-current="true"]') ?? groups[groups.length - 1]
      if (target) scrollTimelineTo(target)
      return
    }
    if (action === 'jump-round') {
      const round = Number(actionNode.dataset.round)
      let group = document.querySelector(`.tl-group[data-group="r${round}"]`)
      if (!group) {
        ui.round = 'all'
        renderModal()
        group = document.querySelector(`.tl-group[data-group="r${round}"]`)
      }
      if (group) {
        scrollTimelineTo(group)
        group.classList.add('is-flash')
        setTimeout(() => { group.classList.remove('is-flash') }, 1200)
        toast(`已定位到第 ${round} 轮`)
      }
      return
    }
    if (action === 'set-round') {
      const raw = actionNode.dataset.round
      ui.round = raw === 'all' ? 'all' : Number(raw)
      rerender({ keepScroll: false })
      requestAnimationFrame(() => { const t = $('.timeline-scroll'); if (t) t.scrollTop = 0 })
      return
    }
    if (action === 'clear-filters') {
      ui.round = 'all'
      rerender({ keepScroll: false })
      return
    }
    if (action === 'load-older') {
      toast('原型：按组懒加载更早 20 条；生产建议虚拟化只渲染可视分组')
      return
    }
    if (action === 'open-session') {
      const sessionId = actionNode.dataset.sessionId ?? scenario.task.primarySessionId ?? '（未绑定）'
      toast(`原型：打开工作会话 ${sessionId}`)
      return
    }
    if (action === 'copy-id' || action === 'copy-brief') {
      const text = action === 'copy-id'
        ? scenario.task.id
        : `${scenario.task.title}\n\n${scenario.task.goal ?? ''}`
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(() => toast('已复制')).catch(() => toast('复制失败；原型环境可能禁止剪贴板'))
      } else {
        toast('已复制（原型示意）')
      }
      return
    }
    if (action === 'accept') {
      toast('原型：将打开验收确认；有下游任务时要求交接说明')
      return
    }
    if (action === 'rework') {
      toast('原型：将打开继续派发批注输入框')
      return
    }
    if (action === 'cancel') {
      toast('原型：取消任务会停止关联会话并写入 timeline')
      return
    }
    if (action === 'archive') {
      toast('原型：归档任务会按原状态进入回收站')
      return
    }
    if (action === 'pause') {
      toast('原型：暂停会中断当前回合并把任务置为受阻')
      return
    }
    toast('原型按钮：不落库')
  }

  function onKeyDown(event) {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[role="button"][data-action]')) {
      event.preventDefault()
      event.target.click()
      return
    }
    if (event.key === 'Escape' && modalOpen) {
      event.preventDefault()
      closeModal()
      return
    }
    if (event.key !== 'Tab' || !modalOpen) return
    const modal = $('.task-modal')
    if (!modal) return
    const nodes = $$('button:not(:disabled), [href], select, input, textarea, [tabindex]:not([tabindex="-1"])', modal)
      .filter((node) => node.offsetParent !== null)
    if (nodes.length === 0) return
    const first = nodes[0]
    const last = nodes[nodes.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  function bindBoard() {
    $$('.board-card[data-open-task]').forEach((card) => {
      card.addEventListener('click', () => {
        if (modalOpen) return
        currentState = 'default'
        scenario = buildScenario('default')
        ui = { ...DEFAULT_STATE, expanded: new Set(), collapsed: new Set() }
        $$('.proto-states button').forEach((button) => button.classList.toggle('is-active', button.dataset.state === 'default'))
        openModal()
      })
    })
  }

  function bindToolbar() {
    $$('.proto-states button').forEach((button) => {
      button.addEventListener('click', () => setState(button.dataset.state))
    })
    $('#reopen-modal')?.addEventListener('click', () => {
      if (!modalOpen) openModal()
      else toast('弹窗已打开')
    })
    $('#theme-toggle')?.addEventListener('click', () => {
      const html = document.documentElement
      const next = html.dataset.theme === 'light' ? 'dark' : 'light'
      html.dataset.theme = next
      $('#theme-toggle').textContent = next === 'light' ? '深色' : '浅色'
    })
  }

  function init() {
    const params = new URLSearchParams(location.search)
    const state = params.get('state') ?? 'default'
    currentState = state
    scenario = buildScenario(state)
    ui = { ...DEFAULT_STATE, expanded: new Set(), collapsed: new Set() }
    if (state === 'expanded') {
      const target = sortedTimeline(scenario).find((item) => item.type === 'report' && item.round === scenario.task.round)
      if (target) ui.expanded.add(target._key)
    }
    if (state === 'filter') {
      const raw = params.get('round')
      ui.round = raw ? Number(raw) : (scenario.task.round ?? 'all')
    }
    modalOpen = params.get('closed') !== '1'
    autoScrollPending = true
    pendingFocus = params.get('focus')
    const theme = params.get('theme')
    if (theme === 'light') $('#theme-toggle').textContent = '深色'
    $$('.proto-states button').forEach((button) => button.classList.toggle('is-active', button.dataset.state === state))
    renderModal()
    bindBoard()
    bindToolbar()
    $('#modal-root').addEventListener('click', onRootClick)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', syncGoalToggle)
    if (state === 'filter' && params.get('shot') === '1') {
      requestAnimationFrame(() => { const t = $('.timeline-scroll'); if (t) t.scrollTop = 0 })
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init)
  else init()
})()
