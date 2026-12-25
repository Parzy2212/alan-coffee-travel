// Which categories hold no drinks: such an item goes on the bill in one tap instead of asking hot or iced.
// Run: node --test scripts/test-menu-kind.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asksDrinkOptions, matchCategory } from '../lib/menu-kind.ts'

const asks = (name, extra = {}) => asksDrinkOptions('a', [{ id: 'a', name, ...extra }])

test('no drink: asks nothing', () => {
  for (const n of ['Food', 'Bakery', 'Pastry', 'Pastries', 'Sandwich', 'Toast', 'Cupcakes', 'Snacks', 'Coffee beans', 'Merchandise', 'ขนม', 'ของหวาน', 'ของว่าง', 'ของทานเล่น', 'เค้ก', 'เบเกอรี', 'เบเกอรี่', 'เมล็ดกาแฟ', 'ของฝาก', 'ເຂົ້າໜົມ', 'ເຂົ້າຫນົມ', 'ຂະໜົມ', 'ຂອງຫວານ'])
    assert.equal(asks(n), false, n)
})
test('drink, or not known: asks', () => {
  for (const n of ['Coffee', 'Hot', 'Iced', 'Tea & Cocoa', 'Soda', 'Blended', 'Smoothie', 'กาแฟ', 'ชา', 'น้ำผลไม้', 'ກາເຟ', '.', 'Food & Drinks', 'อาหารและเครื่องดื่ม']) assert.equal(asks(n), true, n)
  assert.equal(asksDrinkOptions(null, []), true)
})
test('the Thai name or the category above decides too', () => {
  assert.equal(asks('House', { name_th: 'เบเกอรี่' }), false)
  assert.equal(asksDrinkOptions('b', [{ id: 'a', name: 'Food' }, { id: 'b', name: 'Morning set', parent_id: 'a' }]), false)
})
test('import: the same name wins, in any language, and a category without letters takes nothing', () => {
  const cats = [{ id: 'dot', name: '.' }, { id: 'beans', name: 'Coffee beans' }, { id: 'coffee', name: 'Coffee', name_th: 'กาแฟ' }, { id: 'bakery', name: 'Bakery', name_th: 'เบเกอรี่' }]
  for (const [said, id] of [['Coffee', 'coffee'], [' coffee ', 'coffee'], ['กาแฟ', 'coffee'], ['เบเกอรี่', 'bakery'], ['Bakery etc.', 'bakery'], ['Tea etc.', null], ['', null]]) assert.equal(matchCategory(cats, said), id, said)
})
