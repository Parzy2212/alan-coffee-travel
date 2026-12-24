// How many points a member still has to earn for the next level: from points earned, and the shop's own limits.
// Run: node --test scripts/test-next-level.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SETTINGS, nextLevel } from '../lib/loyalty.ts'

const shop = { ...DEFAULT_SETTINGS, shop_id: 's', vip_silver_threshold: 300, vip_gold_threshold: 1000, vip_platinum_threshold: 4000 }

test('the limits are those of the shop, or the usual ones when it saved none', () => {
  assert.deepEqual(nextLevel('regular', 100, shop), { tier: 'silver', need: 200 })
  assert.deepEqual(nextLevel('regular', 100, null), { tier: 'silver', need: 400 })
  assert.deepEqual(nextLevel('gold', 1500, shop), { tier: 'platinum', need: 2500 })
})
test('never a level the member already has or is above', () => {
  assert.deepEqual(nextLevel('gold', 0, shop), { tier: 'platinum', need: 4000 })
  assert.equal(nextLevel('platinum', 0, shop), null)
})
test('nothing to reach: every limit is passed, or points are off', () => {
  assert.equal(nextLevel('gold', 4000, shop), null)
  assert.equal(nextLevel('regular', 100, { ...shop, enabled: false }), null)
})
