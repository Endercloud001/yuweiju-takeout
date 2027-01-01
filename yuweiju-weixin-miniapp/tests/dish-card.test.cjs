const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { compileFunction } = require('node:vm')

const filename = require.resolve('../components/dish-card/index.js')
let definition
compileFunction(readFileSync(filename, 'utf8'), ['Component'], { filename })(options => { definition = options })

function mount(dish) {
  const data = structuredClone(definition.data)
  const events = []
  const card = {
    ...definition.methods,
    data, properties: data, events,
    setData(patch) { Object.assign(data, patch) },
    triggerEvent(name, detail) { events.push({ name, detail }) },
    update(dish, added = false) {
      Object.assign(data, { dish, added })
      definition.observers.dish.call(this, dish)
    },
    choose(group, flavor) { this.onFlavorTap({ currentTarget: { dataset: { group, flavor } } }) },
  }
  card.update(dish)
  return card
}

const dish = {
  dishId: 11, quantity: 1,
  flavorGroups: [
    { name: '辣度', values: ['免辣', '中辣'] },
    { name: '忌口', values: ['都加', '都不加'] },
  ],
  flavors: ['免辣', '中辣', '都加', '都不加'],
}
const selectedFlavors = ['中辣', '都不加']
const target = { ...dish, selectedFlavors, quantity: 3 }

test('每组默认第一项，反序选口味也按组顺序加购，父页刷新同菜不重置', () => {
  const card = mount(dish)
  assert.deepEqual(card.data.selectedFlavors, ['免辣', '都加'])
  card.choose(1, '都不加')
  card.choose(0, '中辣')
  card.choose(0, '都加')
  card.onPlusTap()
  card.update(structuredClone(dish))
  card.onAddTap()
  assert.deepEqual(card.events, [{
    name: 'add', detail: { dish, flavor: '中辣,都不加', selectedFlavors, quantity: 2 },
  }])
  card.update({ ...dish, dishId: 22 })
  assert.equal(card.data.quantity, 1)
  assert.deepEqual(card.data.selectedFlavors, ['免辣', '都加'])
})

test('旧单组、无口味和 1 到 10 份仍可加购', () => {
  const single = { dishId: 1, flavors: ['少冰', '常温'], selectedFlavor: '常温' }
  const card = mount(single)
  assert.deepEqual(card.data.selectedFlavors, ['常温'])
  card.choose(0, '少冰')
  for (let i = 0; i < 12; i++) card.onPlusTap()
  card.onAddTap()
  assert.deepEqual(card.events[0].detail, { dish: single, flavor: '少冰', selectedFlavors: ['少冰'], quantity: 10 })
  const plain = { dishId: 2 }
  card.update(plain)
  card.onMinusTap()
  card.onAddTap()
  assert.deepEqual(card.events[1].detail, { dish: plain, flavor: '', selectedFlavors: [], quantity: 1 })
})

test('更新在售口味时草稿跟随新组序，待核对的加购仍用原组序', () => {
  const card = mount(target)
  const reversed = { ...dish, flavorGroups: [...dish.flavorGroups].reverse() }
  card.update(reversed)
  card.onAddTap()
  assert.equal(card.events[0].detail.flavor, '都不加,中辣')
  const submitted = card.events[0].detail.selectedFlavors
  card.update({ ...reversed, selectedFlavors: submitted, quantity: 3, busy: true })
  card.update({ ...target, selectedFlavors: submitted, confirmed: 1, uncertain: true })
  card.onAddTap()
  assert.equal(card.events[1].detail.flavor, '都不加,中辣')
  assert.equal(card.events[1].detail.quantity, 3)
})

function tryEdits(card) {
  card.choose(1, '都加')
  card.onPlusTap()
  assert.equal(card.data.quantity, 3)
  card.onMinusTap()
  assert.equal(card.data.quantity, 3)
  assert.deepEqual(card.data.selectedFlavors, selectedFlavors)
}

test('处理中和加购完成禁止重复提交、换菜及改动', () => {
  const card = mount(dish)
  card.update({ ...target, busy: true })
  for (const added of [false, true]) {
    if (added) card.update({ ...target, confirmed: 3 }, true)
    tryEdits(card)
    card.onAddTap()
    card.onCancelTap()
    assert.deepEqual(card.events, [])
  }
})

test('部分成功只提示补加剩余份数，核对前不承诺成功，换菜沿用原事件', () => {
  const card = mount({ ...target, confirmed: 1 })
  for (const uncertain of [false, true]) {
    const current = { ...target, confirmed: 1, uncertain }
    card.update(current)
    tryEdits(card)
    assert.match(card.data.progress, /已加 1 份/)
    if (uncertain) assert.match(card.data.progress, /待核对/)
    assert.equal(card.data.actionLabel, uncertain ? '核对购物车' : '补加剩余 2 份')
    card.onAddTap()
    assert.deepEqual(card.events.at(-1), {
      name: 'add', detail: { dish: current, flavor: '中辣,都不加', selectedFlavors, quantity: 3 },
    })
    card.onCancelTap()
    assert.deepEqual(card.events.at(-1), { name: 'cancel', detail: { dish: current } })
  }
  card.update({ ...target, confirmed: 0, uncertain: true })
  tryEdits(card)
  assert.match(card.data.progress, /待核对/)
  assert.doesNotMatch(card.data.progress, /已加/)
})
