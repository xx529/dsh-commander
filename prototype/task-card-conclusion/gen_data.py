import sqlite3, json, re, datetime

DB = '/tmp/commander-readonly-copy.sqlite3'
OUT = '/Users/lzx/Documents/GitHub/dsh-commander/prototype/task-card-conclusion/data.js'
db = sqlite3.connect(DB)
db.row_factory = sqlite3.Row

WS_TONE = {
    'c5980907-a6e6-4552-9f3f-10e336f9fbf2': ('Research', 'green'),
    '425e43bd-708a-4781-828f-a4d9cb7350e8': ('dsh-commander', 'blue'),
    '6698fcdd-b60e-4864-aa67-0c8348cfe80c': ('football-lab', 'amber'),
    '6e5ddaf8-1080-45bb-bb2e-83f188882508': ('Ubuntu-agent-workspace', 'violet'),
    '301f6403-d20e-4f6f-b818-0e790f11f21b': ('companion-life-ui', 'teal'),
}
TONE_BY_PRIORITY = {'normal': 'normal', 'high': 'high', 'urgent': 'urgent', 'low': 'low'}

# 原型示意标签：由真实 reportSummary 原文人工提炼，非库内字段。
ANNOT = {
    'task_my1kwpqu8c32bd': {
        'headline': '没有：美东未上架该实时模型',
        'tags': [
            ('美东未上架', 'risk'),
            ('仅北京/新加坡', 'neutral'),
            ('美东仅非实时', 'neutral'),
            ('网关可达≠模型可用', 'warn'),
        ],
    },
    'task_my1kwpak58cfd5': {
        'headline': '已发布并安装，待手动重启验收',
        'tags': [
            ('v0.4.18 已发布', 'positive'),
            ('已装 desktop', 'positive'),
            ('待手动重启', 'warn'),
            ('三份资产已核对', 'positive'),
            ('1231 测试通过', 'positive'),
        ],
    },
    'task_my17ssfe79387c': {
        'headline': '空转写气泡已修，真实服务未验证',
        'tags': [
            ('空转写气泡已修', 'positive'),
            ('34/34 测试通过', 'positive'),
            ('真实服务未验证', 'warn'),
        ],
    },
    'task_my1cha0gc5efe4': {
        'headline': '补齐 7 处文档遗漏并推送',
        'tags': [
            ('7 处文档补齐', 'positive'),
            ('31 测试通过', 'positive'),
            ('已推送 main', 'positive'),
            ('labd 已重启', 'neutral'),
            ('防漂移断言扩展', 'positive'),
        ],
    },
    'task_my1c26ch98672b': {
        'headline': '已写入 485 字工作区摘要',
        'tags': [
            ('485 字摘要已写入', 'positive'),
            ('依据已核对', 'positive'),
            ('未改仓库', 'neutral'),
        ],
    },
    'task_my19m5ls70fbd5': {
        'headline': '根因：内网 DNS 劫持 + 代理 EOF',
        'tags': [
            ('根因：DNS 劫持', 'risk'),
            ('透明代理 EOF', 'risk'),
            ('临时：DoH 绕行', 'warn'),
            ('本机侧正常', 'neutral'),
        ],
    },
    'task_my09t28s6f7fad': {
        'headline': '无全流程通用科学实验 skill',
        'tags': [
            ('无全流程通用 skill', 'warn'),
            ('模块化供给已有', 'neutral'),
            ('建议自建四关卡', 'neutral'),
            ('仅调研未安装', 'neutral'),
        ],
    },
}

REVIEW_IDS = ['task_my1kwpqu8c32bd', 'task_my1kwpak58cfd5', 'task_my17ssfe79387c', 'task_my1cha0gc5efe4', 'task_my1c26ch98672b', 'task_my19m5ls70fbd5', 'task_my09t28s6f7fad']

def first_sentence(text):
    text = (text or '').strip()
    m = re.search(r'[。！？]', text)
    if m and m.end() <= 120:
        return text[:m.end()]
    return text[:90] + ('…' if len(text) > 90 else '')

def load_task(tid):
    r = db.execute("select * from tasks where id=?", (tid,)).fetchone()
    extra = json.loads(r['extra_json'])
    ws_name, ws_tone = WS_TONE[r['workspace_id']]
    acc = extra.get('acceptance') or []
    rs = extra.get('reportSummary') or {}
    caps = extra.get('capabilities') or {}
    cap_enabled = len(caps.get('enabled') or [])
    cap_disabled = caps.get('disabledCount') or 0
    capability = ({'enabled': cap_enabled, 'total': cap_enabled + cap_disabled}
                  if cap_enabled + cap_disabled > 0 else None)
    return {
        'id': tid,
        'status': r['status'],
        'title': r['title'],
        'requirement': r['requirement'],
        'workspace': {'name': ws_name, 'tone': ws_tone},
        'priority': r['priority'],
        'round': r['round'] or 1,
        'sessionShort': (r['primary_session_id'] or '')[-4:],
        'createdAt': r['created_at'],
        'updatedAt': r['updated_at'],
        'statusEnteredAt': r['status_entered_at'],
        'reportAt': rs.get('at'),
        'reportSummary': rs.get('text') or '',
        'reportOutcome': r['report_outcome'],
        'reportPending': extra.get('reportPending') is not None,
        'acceptanceCount': len(acc),
        'evidenceInsufficientCount': sum(1 for a in acc if a.get('state') == 'insufficient'),
        'materialsCount': len(extra.get('reportMaterials') or []),
        'acceptanceHistoryRounds': len(extra.get('acceptanceHistory') or []),
        'capability': capability,
        'acceptance': [
            {
                'text': (a.get('text') or '')[:260],
                'evidence': (a.get('evidence') or '')[:260],
                'state': a.get('state'),
            }
            for a in acc
        ],
    }

tasks = []
for tid in REVIEW_IDS:
    t = load_task(tid)
    a = ANNOT[tid]
    t['headline'] = a['headline']
    t['tags'] = [{'text': x, 'tone': y} for x, y in a['tags']]
    t['firstSentence'] = first_sentence(t['reportSummary'])
    t['synthetic'] = False
    tasks.append(t)

# 背景卡（不属于本次改动范围，只保持真实密度）
context_running = []
for tid in ['task_my1lwn15249860', 'task_my1ha3c78d00cf']:
    t = load_task(tid)
    t['firstSentence'] = ''
    t['tags'] = []
    t['headline'] = ''
    context_running.append(t)
context_done = [load_task('task_my185l04e36b7e')]
for t in context_done:
    t['firstSentence'] = first_sentence(t['reportSummary'])
    t['tags'] = []
    t['headline'] = ''

# 边界样例（合成；复用真实任务的字段结构）
pending_src = load_task('task_my1ha3c78d00cf')
boundary_pending = dict(pending_src)
boundary_pending.update({
    'id': 'synthetic-pending', 'status': 'review', 'round': 1,
    'reportPending': True, 'acceptanceCount': 0, 'evidenceInsufficientCount': 0,
    'reportOutcome': None, 'reportSummary': '', 'reportAt': None,
    'tags': [], 'headline': '', 'firstSentence': '', 'synthetic': True,
    'acceptance': [], 'materialsCount': 0,
    'note': '真实任务 task_my1ha3c78d00cf 当前 running、无报告；此处合成「进入待验收但报告未整理」态',
})

boundary_gap = dict(tasks[0])
boundary_gap.update({
    'id': 'synthetic-gap', 'acceptanceCount': 5, 'evidenceInsufficientCount': 1,
    'reportOutcome': 'partial', 'synthetic': True,
    'note': '在 us-east-1 真实样例上合成 1 条验收项缺证据 + partial',
})
boundary_gap['acceptance'] = [dict(a) for a in boundary_gap.get('acceptance', [])]
if boundary_gap['acceptance']:
    boundary_gap['acceptance'][0]['state'] = 'insufficient'
    boundary_gap['acceptance'][0]['evidence'] = ''
partial_src = dict(tasks[1])
boundary_partial = dict(partial_src)
boundary_partial.update({
    'id': 'synthetic-partial', 'reportOutcome': 'partial', 'synthetic': True,
    'note': '在 v0.4.18 真实样例上合成 outcome=partial（全部验收项仍有证据）→ 只有拿到 reportOutcome 才能判定「部分交付」',
})


legacy = {
    'id': 'synthetic-legacy', 'status': 'review',
    'title': '整理旧版任务卡文案与截图（历史记录）',
    'requirement': '看板卡片', 'workspace': {'name': 'dsh-commander', 'tone': 'blue'},
    'priority': 'normal', 'round': 1, 'sessionShort': '7a02',
    'createdAt': 1798090000000, 'updatedAt': 1798093000000, 'statusEnteredAt': 1798092500000,
    'reportAt': None, 'reportSummary': '', 'reportOutcome': None, 'reportPending': False,
    'acceptanceCount': 4, 'evidenceInsufficientCount': 0, 'materialsCount': 0,
    'acceptanceHistoryRounds': 0, 'acceptance': [],
    'headline': '', 'tags': [], 'firstSentence': '', 'synthetic': True,
    'note': '旧记录：有验收项与证据计数，但无 reportSummary、无 conclusionTags、无 reportOutcome',
}

long_src = load_task('task_my1kwpak58cfd5')
boundary_long = dict(long_src)
boundary_long.update({
    'id': 'synthetic-long', 'title': '汇总多轮发布记录并核对产物哈希与安装状态',
    'requirement': '发布与安装核对', 'round': 2, 'synthetic': True,
    'tags': [
        {'text': 'v0.4.18 三资产 SHA 全部一致', 'tone': 'positive'},
        {'text': 'desktop 安装返回 restart-required', 'tone': 'warn'},
        {'text': '待手动完全退出 DSH 后复验', 'tone': 'warn'},
        {'text': '1231/1231 单测通过', 'tone': 'positive'},
        {'text': 'pnpm-lock 残留引用已清理', 'tone': 'positive'},
        {'text': '主进程未重启（第 6 个，应被上限截掉）', 'tone': 'neutral'},
    ],
    'headline': 'v0.4.18 已发布安装，仍待手动重启复验',
    'note': '合成：6 个标签（含 2 个超长词）→ 渲染只列前 5 个；验证「最多 5 个」上限与全部直列/换行',
})

data = {
    'meta': {
        'capturedAt': '2026-12-24 21:42 +08:00',
        'revision': 'R2 · 按用户批注：C 方案角标 + 底部关键词，最多 5 个全部直列、不可收起',
        'source': '~/.dsh/storages/commander/commander.sqlite3（只读副本）',
        'reviewCountLive': len(REVIEW_IDS),
        'note': '任务标题/需求/工作区/轮次/时间/验收计数/报告原文均来自真实库行；每个任务的结论标签 tags 与 headline 是为原型由 reportSummary 人工提炼的示意，库内没有这个字段。',
        'referenceTask': 'task_my1lwn15249860',
    },
    'toneMeta': [
        {'id': 'positive', 'label': '正向', 'desc': '已达成 / 已有证据的肯定结论', 'glyph': 'check'},
        {'id': 'neutral', 'label': '中性', 'desc': '事实、范围、限定条件（非褒非贬）', 'glyph': 'dot'},
        {'id': 'warn', 'label': '待确认', 'desc': '有前提、未验证、需人确认或后续动作', 'glyph': 'half'},
        {'id': 'risk', 'label': '风险', 'desc': '对目标的否定结论、阻塞或隐患', 'glyph': 'bang'},
    ],
    'tasks': tasks,
    'contextRunning': context_running,
    'contextDone': context_done,
    'boundary': [boundary_pending, boundary_gap, boundary_partial, legacy, boundary_long],
}

js = '// 自动生成：/tmp/gen_conclusion_data.py · 只读自 commander.sqlite3 快照副本\n// 结论标签为原型人工示意，不是库内字段、也不是生产数据。\nwindow.PROTO_DATA = ' + json.dumps(data, ensure_ascii=False, indent=2) + ';\n'
with open(OUT, 'w', encoding='utf-8') as f:
    f.write(js)
print('wrote', OUT, 'bytes', len(js.encode('utf-8')))
print('review tasks:', [(t['id'], t['title']) for t in tasks])
