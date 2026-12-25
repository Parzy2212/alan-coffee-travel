// Which categories hold no drinks: such an item goes on the bill in one tap instead of asking hot or iced.
// Run: node --test scripts/test-menu-kind.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asksDrinkOptions } from '../lib/menu-kind.ts'

const asks = (name, extra = {}) => asksDrinkOptions('a', [{ id: 'a', name, ...extra }])

test('no drink: asks nothing', () => {
  for (const n of ['Food', 'Bakery', 'Pastry', 'Pastries', 'Sandwich', 'Toast', 'Cupcakes', 'Snacks', 'Coffee beans', 'Merchandise', 'ขนม', 'ของหวาน', 'ของว่าง', 'ของทานเล่น', 'เค้ก', 'เบเกอรี', 'เบเกอรี่', 'เมล็ดกาแฟ', 'ของฝาก', 'ເຂົ້າໜົມ', 'ເຂົ້າຫນົມ', 'ຂະໜົມ', 'ຂອງຫວານ'])
    assert.equal(asks(n), false, n)
})
test('drink, or not known: asks', () => {
  for (const n of ['Coffee', 'Hot', 'Iced', 'Tea & Cocoa', 'Soda', 'Blended', 'Smoothie', 'กาแฟ', 'ชา', 'น้ำผลไม้', 'ກາເຟ', '.']) assert.equal(asks(n), true, n)
  assert.equal(asksDrinkOptions(null, []), true)
})
test('the Thai name or the category above decides too', () => {
  assert.equal(asks('House', { name_th: 'เบเกอรี่' }), false)
  assert.equal(asksDrinkOptions('b', [{ id: 'a', name: 'Food' }, { id: 'b', name: 'Morning set', parent_id: 'a' }]), false)
})
