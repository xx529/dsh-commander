// 额外真实快照 + 长关键词压力样例（原型用；不改 live）
window.PROTO_EXTRA = {
 "tasks": [
  {
   "id": "task_my1cha0gc5efe4",
   "title": "查看并评估football-lab新增issue",
   "round": 3,
   "status": "review",
   "kind": "snapshot",
   "workspaceId": "ws-football",
   "workspaceName": "football-lab",
   "workspaceTone": "amber",
   "requirement": "football-lab issue 评估",
   "priority": "normal",
   "primarySessionId": "session-football-lab-c045",
   "createdAt": 1798103637232,
   "statusEnteredAt": 1798107609797,
   "reportOutcome": "delivered",
   "capabilities": {
    "enabled": 7,
    "disabledCount": 183,
    "degraded": false
   },
   "rounds": [
    {
     "round": 3,
     "isCurrent": true,
     "startedAt": 1798107270058,
     "endedAt": 1798107609797,
     "sessionId": "session-football-lab-c045",
     "sessionMode": "attach",
     "sessionTitle": "football-lab issue 评估",
     "dispatchKind": "continue",
     "userRequest": "",
     "reportSummary": "核实：第 2 轮只同步了主要文档，仍有 7 处遗漏/不准确（SKILL.md 路由/闭环、MCP_INSTRUCTIONS 与 resource descriptions、get_…",
     "conclusionTags": [
      {
       "text": "7 处文档补齐",
       "tone": "positive"
      },
      {
       "text": "31 测试通过",
       "tone": "positive"
      },
      {
       "text": "已推送 main",
       "tone": "positive"
      },
      {
       "text": "labd 已重启",
       "tone": "neutral"
      },
      {
       "text": "防漂移断言扩展",
       "tone": "positive"
      }
     ],
     "acceptanceTotal": 3,
     "acceptanceEvidence": 3,
     "hasReport": true,
     "reportAt": 1798107626359,
     "reportLine": "整理报告：outcome=delivered，验收 3 条（证据不足 0），材料 0 项",
     "reportPending": null
    }
   ],
   "sourceNote": "历史真实 review 快照（v0.5.0 轮次，当前已归档）"
  },
  {
   "id": "synthetic-long",
   "title": "汇总多轮发布记录并核对产物哈希与安装状态",
   "round": 1,
   "status": "review",
   "kind": "stress",
   "workspaceId": "ws-commander",
   "workspaceName": "dsh-commander",
   "workspaceTone": "blue",
   "requirement": "发布与安装核对",
   "priority": "normal",
   "primarySessionId": "session-stress-long",
   "createdAt": 1798121900000,
   "statusEnteredAt": 1798122900000,
   "reportOutcome": "delivered",
   "capabilities": {
    "enabled": 3,
    "disabledCount": 9,
    "degraded": false
   },
   "rounds": [
    {
     "round": 1,
     "isCurrent": true,
     "startedAt": 1798122000000,
     "endedAt": 1798122900000,
     "sessionId": "session-stress-long",
     "sessionMode": "new",
     "sessionTitle": "汇总多轮发布记录并核对产物哈希与安装状态",
     "dispatchKind": "dispatch",
     "userRequest": "",
     "reportSummary": "长关键词压力样例：把 5 个长结论放进同一张待验收卡，检查 164/196/220/252 宽的自然换行、无裁切、无横向滚动。",
     "conclusionTags": [
      {
       "text": "v0.4.18 三资产 SHA 全部一致",
       "tone": "positive"
      },
      {
       "text": "desktop 安装返回 restart-required",
       "tone": "warn"
      },
      {
       "text": "待手动完全退出 DSH 后复验",
       "tone": "warn"
      },
      {
       "text": "1231/1231 单测通过",
       "tone": "positive"
      },
      {
       "text": "pnpm-lock 残留引用已清理",
       "tone": "positive"
      }
     ],
     "acceptanceTotal": 5,
     "acceptanceEvidence": 5,
     "hasReport": true,
     "reportAt": 1798122900000,
     "reportLine": "整理报告：outcome=delivered，验收 5 条（证据不足 0）",
     "reportPending": null
    }
   ],
   "sourceNote": "长关键词压力样例（沿用 task-card-conclusion 的 synthetic-long 合成标签，仅用于边界）"
  }
 ],
 "meta": {
  "note": "football-lab 为历史真实快照（v0.5.0 时 review，现库已归档）；synthetic-long 为长关键词压力样例（非当前真实任务）。"
 }
};
