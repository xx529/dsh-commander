#!/usr/bin/env python3
"""重启后自动检查：健康、版本、安装 SHA、壳窗 token 路由探测，并回填 REPORT.md。

只在本机运行；token 从壳进程环境读取，所有输出脱敏，不落盘 token 明文。
"""
import ctypes
import json
import os
import struct
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = '/Users/lzx/Documents/GitHub/dsh-commander'
VDIR = os.path.join(ROOT, 'docs/validation/open-session-entry-convergence-2026-12-02')
INSTALLED = os.path.expanduser('~/.dsh/profiles/desktop/node_modules/dsh-commander')
REPO = os.path.join(ROOT, 'packages/dsh-commander')
REPORT = os.path.join(VDIR, 'REPORT.md')
JSON_OUT = os.path.join(VDIR, 'post-restart-check.json')
TEXT_OUT = os.path.join(VDIR, 'live-probes-after-restart.txt')

results = []
def check(name, ok, detail=''):
    results.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:600]})
    print(('PASS' if ok else 'FAIL'), name, detail)

def http(method, path, body=None, headers=None, timeout=8):
    req = urllib.request.Request('http://127.0.0.1:%s%s' % (port, path),
                                 data=(json.dumps(body).encode() if body is not None else None),
                                 method=method,
                                 headers={'Content-Type': 'application/json', **(headers or {})})
    try:
        r = urllib.request.urlopen(req, timeout=timeout)
        return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except Exception as e:
        return 0, str(e).encode()

def shell_env():
    try:
        pid = int(subprocess.check_output(['pgrep', '-f', 'dsh-commander-shell']).split()[0])
    except Exception:
        return None, None
    try:
        libc = ctypes.CDLL('/usr/lib/libc.dylib', use_errno=True)
        mib = (ctypes.c_int * 3)(1, 49, pid)
        size = ctypes.c_size_t(0)
        libc.sysctl(mib, 3, None, ctypes.byref(size), None, 0)
        if size.value <= 0:
            return pid, None
        buf = ctypes.create_string_buffer(size.value)
        libc.sysctl(mib, 3, buf, ctypes.byref(size), None, 0)
        data = buf.raw[:size.value]
        marker = b'DSH_COMMANDER_WINDOW_URL='
        i = data.find(marker)
        if i < 0:
            return pid, None
        end = data.find(b'\x00', i)
        url = data[i + len(marker):end].decode('utf-8', 'replace')
        token = url.split('token=', 1)[1].split('&', 1)[0] if 'token=' in url else None
        return pid, token
    except Exception:
        return pid, None

def installed_version():
    try:
        with open(os.path.join(INSTALLED, 'package.json')) as f:
            return json.load(f).get('version')
    except Exception:
        return None

def sha(path):
    try:
        out = subprocess.check_output(['shasum', '-a', '256', path]).decode().split()[0]
        return out
    except Exception:
        return None

def main():
    global port
    port = sys.argv[1] if len(sys.argv) > 1 else ''
    now = time.strftime('%Y-%m-%d %H:%M:%S %z')
    data = {'at': now, 'port': port}
    health_status, health_body = http('GET', '/commander/health')
    try:
        health = json.loads(health_body.decode('utf-8', 'replace'))
    except Exception:
        health = {}
    data['health'] = health
    check('health 200', health_status == 200, health_status)
    check('health nativeShell running', health.get('nativeShell') == 'running', health.get('nativeShell'))
    version = installed_version()
    data['installedVersion'] = version
    check('installed version 0.2.11', version == '0.2.11', version)

    repo_shas = {
        'lib/window.js': sha(os.path.join(REPO, 'lib/window.js')),
        'lib/client.js': sha(os.path.join(REPO, 'lib/client.js')),
        'native/dist/darwin-arm64/dsh-commander-shell': sha(os.path.join(REPO, 'native/dist/darwin-arm64/dsh-commander-shell')),
    }
    installed_shas = {name: sha(os.path.join(INSTALLED, name)) for name in repo_shas}
    data['repoShas'] = repo_shas
    data['installedShas'] = installed_shas
    for name in repo_shas:
        check('installed SHA ' + name, repo_shas[name] is not None and repo_shas[name] == installed_shas[name], installed_shas[name])

    shell_pid, token = shell_env()
    data['shellPid'] = shell_pid
    data['tokenAvailable'] = token is not None
    check('shell process present', shell_pid is not None, shell_pid)

    probes = []
    def probe(label, method, path, body=None, headers=None, timeout=8):
        status, raw = http(method, path, body, headers, timeout)
        text = raw[:1000].decode('utf-8', 'replace')
        probes.append({'label': label, 'status': status, 'body': text[:500]})
        return status, raw

    now_ms = int(time.time() * 1000)
    no_token_status, _ = probe('no-token', 'POST', '/commander/native/open-session', {'requestId': 'req_post_no_token_1', 'sessionId': 'session-x', 'at': now_ms})
    bad_token_status, _ = probe('bad-token', 'POST', '/commander/native/open-session', {'requestId': 'req_post_bad_token_1', 'sessionId': 'session-x', 'at': now_ms}, {'X-Commander-Window-Token': 'deadbeef'})
    check('route no token 403', no_token_status == 403, no_token_status)
    check('route bad token 403', bad_token_status == 403, bad_token_status)

    page_ok = False
    page_len = 0
    if token is not None:
        stale_status, _ = probe('stale-token', 'POST', '/commander/native/open-session', {'requestId': 'req_post_stale_1', 'sessionId': 'session-x', 'at': now_ms - 60000}, {'X-Commander-Window-Token': token})
        not_pending_status, _ = probe('not-pending', 'POST', '/commander/native/open-session', {'requestId': 'req_post_not_pending_1', 'sessionId': 'session-postrestart', 'at': now_ms}, {'X-Commander-Window-Token': token})
        malformed_status, _ = probe('malformed', 'POST', '/commander/native/open-session', [], {'X-Commander-Window-Token': token})
        ack_status, _ = probe('ack-no-pending', 'POST', '/commander/native/open-session/ack', {'requestId': 'req_post_ack_1', 'ackToken': 'x', 'status': 'switched'})
        check('route valid token stale 408', stale_status == 408, stale_status)
        check('route valid token not_pending 403', not_pending_status == 403, not_pending_status)
        check('route valid token malformed 400', malformed_status == 400, malformed_status)
        check('route ack no-pending 404', ack_status == 404, ack_status)
        status, raw = http('GET', '/commander/window?token=' + token, timeout=10)
        page_ok = (status == 200 and b'__COMMANDER_SHELL__' in raw and b'native.open-session' in raw
                   and '打开会话'.encode('utf-8') in raw and '去主窗口'.encode('utf-8') not in raw)
        page_len = len(raw)
        check('window page 200 with boot + converged entry markers', page_ok, 'status=%s len=%s no-second-entry=%s' % (status, page_len, '去主窗口'.encode('utf-8') not in raw))
        no_page_status, _ = probe('window-no-token', 'GET', '/commander/window')
        check('window page without token 404', no_page_status == 404, no_page_status)
    else:
        check('window page / token probes', False, 'SKIP: shell token unavailable')

    data['probes'] = probes
    data['pageLen'] = page_len
    try:
        today = time.strftime('%Y-%m-%d')
        with open(os.path.join(os.path.expanduser('~'), '.dsh/commander/native/window-errors.log')) as f:
            errors = [line for line in f.read().splitlines() if line.startswith(today)][-10:]
    except Exception:
        errors = []
    data['windowErrors'] = errors

    core = all(item['ok'] for item in results if item['name'] not in ('window page / token probes',))
    data['corePass'] = core
    data['allPass'] = all(item['ok'] for item in results)
    with open(JSON_OUT, 'w') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    lines = []
    lines.append('### 11.1 重启后自动检查（%s）' % now)
    lines.append('')
    lines.append('| 项 | 结果 | 证据 |')
    lines.append('|---|---|---|')
    for item in results:
        lines.append('| %s | %s | %s |' % (item['name'], 'PASS' if item['ok'] else ('SKIP' if 'SKIP' in item['detail'] else 'FAIL'), item['detail'].replace('|', '\\|')))
    lines.append('')
    lines.append('### 11.2 重启后 live 路由探测（token 已脱敏）')
    lines.append('')
    lines.append('```text')
    for p in probes:
        lines.append('%s\t%s\t%s' % (p['label'], p['status'], p['body'].replace('\n', ' ')))
    lines.append('```')
    lines.append('')
    lines.append('- 端口：`%s`；壳 PID：`%s`；窗口页 HTML：%s B；token 探测：%s。' % (port, shell_pid, page_len, '已执行' if token is not None else '因无法读取壳进程环境而跳过'))
    lines.append('- 安装版本：`%s`；三产物 SHA 与仓库构建一致：%s。' % (version, 'PASS' if all(item['ok'] for item in results if item['name'].startswith('installed SHA')) else 'FAIL'))
    lines.append('- 窗口错误日志尾部：`%s`。' % (' / '.join(errors[-3:]) if errors else '（空）'))
    lines.append('')
    lines.append('**自动检查结论：%s**（失败项见上表；未构造 live pending 卡的 409/503/timeout/成功切换仍以 §8 手动验证为准）。' % ('PASS' if core else 'FAIL'))
    lines.append('')
    with open(TEXT_OUT, 'w') as f:
        f.write('\n'.join(lines) + '\n')
    # 回填 REPORT.md：替换 §11 的占位内容到文件尾。
    try:
        with open(REPORT) as f:
            report = f.read()
        marker = '## 7. 重启后自动验证（脚本回填）'
        head = report.split(marker, 1)[0]
        with open(REPORT, 'w') as f:
            f.write(head + marker + '\n\n' + '\n'.join(lines) + '\n')
    except Exception as e:
        print('report append failed:', e)
    print('corePass', core, 'allPass', data['allPass'])

if __name__ == '__main__':
    main()
