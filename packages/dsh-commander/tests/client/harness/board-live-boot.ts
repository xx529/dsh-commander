/**
 * 浏览器实时刷新证据用的 boot 入口（esbuild 打成 IIFE，仅测试用，不入包）。
 *
 * 把 React、react-dom/client、真实客户端状态机（applySnapshot/applyEvent）与字典放进页面全局，
 * 供「待报实时消失」的浏览器测试页面使用；`window.__ModuleLoader__` 供真实 `lib/client.js` 注册。
 */
import * as React from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { createRoot } from 'react-dom/client'
import { applyEvent, applySnapshot, createInitialState } from '../../../src/client/state.ts'
import { fallbackTranslate } from '../../../src/client/locales.ts'
import { WINDOW_STYLES } from '../../../src/client/window-styles.ts'

interface BootGlobals {
  React: typeof React
  jsxRuntime: typeof jsxRuntime
  createRoot: typeof createRoot
  applyEvent: typeof applyEvent
  applySnapshot: typeof applySnapshot
  createInitialState: typeof createInitialState
  fallbackTranslate: typeof fallbackTranslate
  windowStyles: string
  loaded?: { id?: string; factory?: unknown }
}

const globals = {
  React,
  jsxRuntime,
  createRoot,
  applyEvent,
  applySnapshot,
  createInitialState,
  fallbackTranslate,
  windowStyles: WINDOW_STYLES,
} as BootGlobals

;(globalThis as unknown as { __dshcBoot: BootGlobals }).__dshcBoot = globals
;(globalThis as unknown as { __ModuleLoader__: { load: (options: unknown) => void } }).__ModuleLoader__ = {
  load(options: unknown) {
    globals.loaded = options as BootGlobals['loaded']
  },
}
