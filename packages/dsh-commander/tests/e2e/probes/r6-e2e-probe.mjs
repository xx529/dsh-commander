/**
 * R6 e2e 专用探针（只存在 tests/e2e，不进入包产物）。
 *
 * 作用：
 *  1) `POST /r6/prompt` 直接向**任意会话**（含退役的旧任）投一条用户消息，
 *     模拟用户在 DSH 聊天里对旧会话说话——这是 `/commander/message`（只投当前任）
 *     做不到的路径；
 *  2) `GET /r6/events?sessionId=` 读该会话完整事件日志（含 source.kind），
 *     用于验证转投 context / 旧会话提醒 / 新会话开场；
 *  3) 注册 `probe-stub/stub-1` 确定性 LLM provider（不联网）：看到 R6 接管 context
 *     时回固定提醒文案，其余输入回 echo。
 *
 * 仅用于隔离 profile，不触碰 live Desktop。
 */
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

export const name = 'r6-e2e-probe'
export const inject = ['webServer', 'llm']

const PROVIDER = 'probe-stub'
const MODEL = 'stub-1'

const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = []
  req.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
  req.on('end', () => {
    const text = Buffer.concat(chunks).toString('utf8')
    if (text.trim() === '') return resolve({})
    try {
      resolve(JSON.parse(text))
    } catch (error) {
      reject(new Error(`invalid JSON body: ${String(error?.message ?? error)}`))
    }
  })
  req.on('error', reject)
})

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(`${JSON.stringify(body, null, 2)}\n`)
}

const blockText = (message) => {
  const content = Array.isArray(message?.content) ? message.content : []
  return content.filter((block) => block?.type === 'text').map((block) => block.text).join('')
}

const lastUserText = (messages) => {
  for (let i = (messages?.length ?? 0) - 1; i >= 0; i -= 1) {
    if (messages[i]?.role !== 'user') continue
    const text = blockText(messages[i])
    if (text !== '') return text
  }
  return ''
}

async function* textStream(text) {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text }
  yield { type: 'block-end', index: 0, block: { type: 'text', text } }
  yield { type: 'usage', usage: { inputTokens: 12, outputTokens: text.length, totalTokens: 12 + text.length } }
  yield { type: 'finish', reason: { kind: 'stop' } }
}

export function apply(ctx) {
  // 1) 路由：直接向任意会话 prompt / 读原始事件。
  const register = (scope) => {
    const webServer = scope.get('webServer')
    if (webServer === undefined) return
    webServer.register({
      kind: 'exact',
      path: '/r6/prompt',
      handler: (req, res) => {
        void (async () => {
          try {
            const body = await readBody(req)
            const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
            const text = typeof body.text === 'string' ? body.text : ''
            if (sessionId === '' || text.trim() === '') {
              send(res, 400, { ok: false, message: 'sessionId and text are required' })
              return
            }
            const controller = scope.get('sessionController') ?? ctx.get('sessionController')
            const requestId = typeof body.requestId === 'string' && body.requestId !== ''
              ? body.requestId
              : `req_r6_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
            const result = await controller.prompt(
              { requestId, sessionId, mode: 'queue', content: [{ type: 'text', text }] },
              new AbortController().signal,
            )
            send(res, 200, { ok: true, requestId, sessionId, result })
          } catch (error) {
            send(res, 500, { ok: false, message: String(error?.message ?? error) })
          }
        })()
      },
    })
    webServer.register({
      kind: 'exact',
      path: '/r6/events',
      handler: (req, res) => {
        void (async () => {
          try {
            const url = new URL(req.url ?? '/', 'http://localhost')
            const sessionId = url.searchParams.get('sessionId') ?? ''
            if (sessionId === '') {
              send(res, 400, { ok: false, message: 'sessionId is required' })
              return
            }
            let events = []
            try {
              const query = scope.get('sessionQuery') ?? ctx.get('sessionQuery')
              const snapshot = await query?.readSession?.(sessionId)
              if (Array.isArray(snapshot?.events)) events = snapshot.events
            } catch {
              events = []
            }
            if (events.length === 0) {
              try {
                const sessions = scope.get('sessions') ?? ctx.get('sessions')
                const live = await sessions?.get?.(sessionId)
                if (Array.isArray(live?.events)) events = live.events
                else if (typeof live?.snapshotEvents === 'function') events = [...live.snapshotEvents()]
              } catch {
                events = []
              }
            }
            send(res, 200, { ok: true, sessionId, events })
          } catch (error) {
            send(res, 500, { ok: false, message: String(error?.message ?? error) })
          }
        })()
      },
    })
  }
  if (typeof ctx.inject === 'function') ctx.inject(['webServer', 'sessionController', 'sessionQuery'], (scope) => register(scope))
  else setTimeout(() => register(ctx), 1000)

  // 2) 确定性 stub 模型（不联网）：换任 context 触发固定提醒，其余 echo。
  void (async () => {
    try {
      const require_ = createRequire(process.argv[1] ?? import.meta.url)
      const llmEntry = require_.resolve('@deepseek-ai/dsh-llm')
      const { LlmAdapter } = await import(pathToFileURL(llmEntry).href)
      class StubAdapter extends LlmAdapter {
        providerInfo(provider) { return { id: provider, name: 'R6 E2E Stub（验证用，非真实模型）' } }
        async listModels(provider) { return [{ provider, id: MODEL, name: 'R6 E2E Stub', description: 'r6 e2e stub' }] }
        async resolveModel(provider, model) { return { provider, id: model, name: 'R6 E2E Stub', context: { contextWindow: 128000 } } }
        async *stream(options) {
          const messages = options?.messages ?? []
          // 只看“最近一条换任 context”，避免上一轮的 redirect 历史干扰本轮的 notice。
          const rotationContext = [...messages].reverse().find((message) =>
            message?.role === 'user' && blockText(message).includes('[commander-rotation]'))
          const contextText = rotationContext === undefined ? '' : blockText(rotationContext)
          if (contextText.includes('已换任：这条消息已转到新会话')) {
            yield* textStream('已转到新会话，请在新会话继续。')
            return
          }
          if (contextText.includes('已换任：请到新会话继续')) {
            yield* textStream('已换任，请到新会话继续。')
            return
          }
          yield* textStream(`r6-stub-echo: ${lastUserText(messages).slice(0, 80)}`)
        }
      }
      ctx.llm.registerAdapter([PROVIDER], new StubAdapter())
      process.stdout.write(`[r6-e2e-probe] stub provider registered: ${PROVIDER}/${MODEL}\n`)
    } catch (error) {
      process.stderr.write(`[r6-e2e-probe] stub provider failed: ${String(error?.message ?? error)}\n`)
    }
  })()

  // 3) 防御：任何新 agent 都确保选到 stub（配置路径已选时这里是幂等）。
  try {
    ctx.on('agent/created', (...args) => {
      const agent = (args[0] ?? {}).agent
      const sessionId = agent?.session?.id ?? agent?.session?.header?.id ?? agent?.id
      if (typeof sessionId !== 'string' || sessionId === '') return
      for (const delay of [30, 300]) {
        setTimeout(() => {
          void (async () => {
            try {
              await ctx.get('sessionController')?.selectModel?.({ sessionId, provider: PROVIDER, model: MODEL })
            } catch { /* best-effort */ }
          })()
        }, delay).unref?.()
      }
    })
  } catch { /* probe 防御失败不影响主断言 */ }
}
