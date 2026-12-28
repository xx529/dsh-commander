// 运行中卡的本轮 token 紧凑格式与占位：12.3k / 128k / 1.2M / —。
import test from 'node:test'
import assert from 'node:assert/strict'
import { formatTokenCount } from '../../src/client/board.ts'

test('formatTokenCount: below 1k integer, k/M with at most one decimal, invalid → —', () => {
  assert.equal(formatTokenCount(0), '0')
  assert.equal(formatTokenCount(999), '999')
  assert.equal(formatTokenCount(1_000), '1k')
  assert.equal(formatTokenCount(12_345), '12.3k')
  assert.equal(formatTokenCount(128_000), '128k')
  assert.equal(formatTokenCount(999_499), '999k')
  assert.equal(formatTokenCount(999_500), '1M')
  assert.equal(formatTokenCount(1_234_567), '1.2M')
  assert.equal(formatTokenCount(-1), '—')
  assert.equal(formatTokenCount(Number.NaN), '—')
  assert.equal(formatTokenCount(Number.POSITIVE_INFINITY), '—')
})
