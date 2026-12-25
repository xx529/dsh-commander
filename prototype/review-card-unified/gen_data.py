#!/usr/bin/env python3
"""生成原型数据 data.js（只读 commander sqlite + 只读会话日志，不写 live）。

用法：python3 gen_data.py
输入：
  ~/.dsh/storages/commander/commander.sqlite3   （只读 URI 打开）
  ~/.dsh/sessions/*/<sessionId>/session.v4.jsonl.zstd（只读，zstd -dc）
输出：本目录 data.js（window.PROTO = {...}）

数据口径（真实结构，不做虚构）：
- 轮次 / 起止时间：task_timeline 里该轮 type=dispatch|continue 的最新 at 为开始，
  「工作会话回合结束」report 行为结束（= 生产 roundTimingOf 的口径）。
- 每轮关键词：当前轮取 extra_json.reportSummary.conclusionTags，历史轮取
  extra_json.acceptanceHistory[i].reportSummary.conclusionTags（= 生产快照）。
- 每轮会话：dispatches 的 round + extra_json.finalTarget.sessionId/mode；
  会话标题读 DSH session 投影缓存（只读快照，等价 Host 的 sessionTitle）。
- 每轮回报原文：会话日志里该 turn 最后一条 assistant/message 的文本（= 指挥官收到的
  [session-reply] 正文来源），截断到 REPORT_EXCERPT 字。
"""
import glob
import json
import os
import sqlite3
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DB = os.path.expanduser('~/.dsh/storages/commander/commander.sqlite3')
SESSIONS = os.path.expanduser('~/.dsh/sessions')
PROJCACHE = os.path.expanduser('~/.dsh/storages/session_projcache/sessions')
REPORT_EXCERPT = 1100
TASKS = [
    ('task_my2e1utx769c36', 'review', False),
    ('task_my2rux10ed9e24', 'review', False),
    ('task_my09t28s6f7fad', 'review', False),
]


def connect():
    return sqlite3.connect(f'file:{DB}?mode=ro', uri=True)


def rows(con, sql, args=()):
    con.row_factory = sqlite3.Row
    return [dict(x) for x in con.execute(sql, args).fetchall()]


def session_title(session_id):
    if not session_id:
        return ''
    hit = glob.glob(os.path.join(PROJCACHE, f'session-*{session_id.split("-")[-1]}*.json'))
    if not hit:
        return ''
    try:
        record = json.load(open(hit[0], encoding='utf8'))['record']['rows']
        return record.get('title', {}).get('val') or ''
    except Exception:  # noqa: BLE001 - 原型：缓存缺失就退回短 id
        return ''


def turn_replies(session_id):
    """{turn: last assistant text}，只读会话日志。"""
    if not session_id:
        return {}
    hit = glob.glob(os.path.join(SESSIONS, '*', session_id, 'session.v4.jsonl.zstd'))
    if not hit:
        return {}
    raw = subprocess.run(['zstd', '-dc', hit[0]], capture_output=True, check=False).stdout.decode('utf-8', 'ignore')
    last, turn = {}, None
    for line in raw.splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        data = event.get('data') or {}
        if event.get('type') == 'turn/start':
            turn = data.get('turn')
        elif event.get('type') == 'assistant/message':
            content = (data.get('message') or {}).get('content') or []
            text = ''.join(b.get('text', '') for b in content if isinstance(b, dict) and b.get('type') == 'text')
            if text.strip():
                last[turn] = text.strip()
    return last


def strip_ui_fences(text):
    """把回复里的 ```dsh-ui 组件块折叠成一行占位，纯文本原型读起来更像人话（原文不动）。"""
    import re
    return re.sub(r'```dsh-ui\s*\n.*?\n```', '〔dsh-ui 组件块已省略〕', text, flags=re.S)


def build_task(con, task_id, kind):
    task = rows(con, 'select * from tasks where id=?', (task_id,))[0]
    extra = json.loads(task.get('extra_json') or '{}')
    current = task.get('round') or 1
    dispatches = rows(con, 'select round,kind,created_at,extra_json from dispatches where task_id=? order by created_at', (task_id,))
    links = rows(con, "select session_id,round,mode,status from sessions where task_id=? and role='work'", (task_id,))
    history = {(h.get('round') or 1): h for h in extra.get('acceptanceHistory', [])}
    workspace = rows(con, 'select name from workspaces where id=?', (task['workspace_id'],))
    workspace_name = workspace[0]['name'] if workspace else ''

    rounds, conversation = [], []
    for n in range(1, current + 1):
        timeline = rows(con, 'select at,type,round,text from task_timeline where task_id=? and round=? order by at', (task_id, n))
        starts = [x['at'] for x in timeline if x['type'] in ('dispatch', 'continue')]
        ends = [x['at'] for x in timeline if x['type'] == 'report' and (x['text'] or '').startswith('工作会话回合结束')]
        reports = [x for x in timeline if x['type'] == 'report' and (x['text'] or '').startswith('整理报告')]
        dispatch_list = [d for d in dispatches if (d.get('round') or 1) == n]
        dispatch = dispatch_list[-1] if dispatch_list else None
        dex = json.loads((dispatch or {}).get('extra_json') or '{}')
        target = dex.get('finalTarget') or {}
        user_request = (dex.get('userRequest') or {}).get('text')
        link = [x for x in links if (x.get('round') or 1) == n]
        row = history.get(n) or {}
        if n == current:
            summary = extra.get('reportSummary') or {}
            items = extra.get('acceptance') or []
            report_pending = extra.get('reportPending')
        else:
            summary = row.get('reportSummary') or {}
            items = row.get('items') or []
            report_pending = None
        session_id = target.get('sessionId') or (link[0]['session_id'] if link else None)
        title = (dex.get('sessionTitle') or session_title(session_id) or '')
        rounds.append({
            'round': n,
            'isCurrent': n == current,
            'startedAt': starts[-1] if starts else None,
            'endedAt': ends[-1] if ends else None,
            'sessionId': session_id,
            'sessionMode': target.get('mode') or (link[0]['mode'] if link else None),
            'sessionTitle': title,
            'dispatchKind': (dispatch or {}).get('kind'),
            'userRequest': user_request,
            'reportSummary': summary.get('text') or '',
            'conclusionTags': summary.get('conclusionTags') or [],
            'acceptanceTotal': len(items),
            'acceptanceEvidence': sum(1 for i in items if i.get('state') == 'evidence_present'),
            'hasReport': bool(reports),
            'reportAt': reports[-1]['at'] if reports else None,
            'reportLine': reports[-1]['text'] if reports else None,
            'reportPending': report_pending,
        })
        # 左栏会话条目（真实时间线 + 真实回报正文）
        for item in timeline:
            text = item['text'] or ''
            if item['type'] == 'dispatch' and 'needs_confirmation' in text:
                conversation.append({'taskId': task_id, 'round': n, 'kind': 'confirm', 'at': item['at'],
                                     'text': '派发确认卡：' + text.replace('needs_confirmation ', '').strip()})
            elif item['type'] == 'continue_request':
                conversation.append({'taskId': task_id, 'round': n, 'kind': 'request', 'at': item['at'], 'text': text})
            elif item['type'] == 'continue':
                conversation.append({'taskId': task_id, 'round': n, 'kind': 'continue', 'at': item['at'], 'text': text})
            elif item['type'] == 'cancel':
                conversation.append({'taskId': task_id, 'round': n, 'kind': 'system', 'at': item['at'], 'text': text})
            elif item['type'] == 'accept':
                conversation.append({'taskId': task_id, 'round': n, 'kind': 'system', 'at': item['at'], 'text': text})
        replies = turn_replies(session_id)
        reply = strip_ui_fences(replies.get(n) or '')
        if reply:
            entry = {'taskId': task_id, 'round': n, 'kind': 'reply', 'at': (reports[-1]['at'] if reports else (ends[-1] if ends else (starts[-1] if starts else 0))),
                     'sessionId': session_id, 'sessionTitle': title,
                     'text': reply[:REPORT_EXCERPT], 'fullChars': len(reply),
                     'truncated': len(reply) > REPORT_EXCERPT}
            conversation.append(entry)
    return {
        'id': task['id'],
        'title': task['title'],
        'round': current,
        'status': task['status'],
        'kind': kind,
        'workspaceId': task['workspace_id'],
        'workspaceName': workspace_name,
        'requirement': task['requirement'] or '',
        'priority': task['priority'] or 'normal',
        'primarySessionId': task['primary_session_id'],
        'createdAt': task['created_at'],
        'statusEnteredAt': task['status_entered_at'],
        'reportOutcome': task['report_outcome'],
        'capabilities': extra.get('capabilities'),
        'rounds': rounds,
    }, conversation


def main():
    con = connect()
    tasks, conversation = [], []
    for task_id, kind, _ in TASKS:
        task, entries = build_task(con, task_id, kind)
        tasks.append(task)
        conversation.extend(entries)
    conversation.sort(key=lambda x: (x['at'] or 0))
    for i, entry in enumerate(conversation):
        entry['id'] = f'conv{i:03d}'
    payload = {
        'source': 'commander.sqlite3 + session 日志（只读快照，2026-12-25）',
        'now': 1798175055638,  # 2026-12-25 13:04:15 +08:00，截图基准“今日”
        'tasks': tasks,
        'conversation': conversation,
    }
    with open(os.path.join(HERE, 'data.js'), 'w', encoding='utf8') as handle:
        handle.write('// 由 gen_data.py 生成：真实任务/轮次/关键词/会话/回报原文快照（只读）。请勿手改。\n')
        handle.write('window.PROTO = ')
        handle.write(json.dumps(payload, ensure_ascii=False, indent=1))
        handle.write('\n')
    print(f'tasks={len(tasks)} conversation={len(conversation)}', file=sys.stderr)
    for task in tasks:
        print(f"  {task['id']} r{task['round']} {task['title'][:24]} rounds={[(r['round'], len(r['conclusionTags']), r['hasReport'], (r['sessionTitle'] or '-')[:12]) for r in task['rounds']]}", file=sys.stderr)


if __name__ == '__main__':
    main()
