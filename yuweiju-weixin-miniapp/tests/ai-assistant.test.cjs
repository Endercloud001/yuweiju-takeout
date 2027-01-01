const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { compileFunction } = require('node:vm')
const { createRequire } = require('node:module')

const entry = require.resolve('../pages/ai-assistant/index.js')
const loadPage = compileFunction(fs.readFileSync(entry, 'utf8'), ['Page', 'wx', 'require'], { filename: entry })
const ok = data => ({ code: 1, data })
const flush = () => new Promise(resolve => setImmediate(resolve))

function runtime() {
  let page
  const storage = new Map([['token', 'test-one']])
  const calls = [], tips = []
  const wx = {
    getStorageSync: key => storage.get(key),
    showToast: ({ title }) => tips.push(title),
    request(options) {
      calls.push({
        path: new URL(options.url).pathname, method: options.method, data: options.data, token: options.header.authentication,
        reply(data, statusCode = 200) { options.success({ data: structuredClone(data), statusCode }); options.complete?.() },
        fail() { options.fail({ errMsg: 'request:fail' }); options.complete?.() },
      })
    },
  }
  loadPage(definition => { page = definition }, wx, createRequire(entry))
  page.setData = (patch, done) => { Object.assign(page.data, patch); done?.() }
  return { page, calls, tips, storage }
}

async function cart() {
  const env = await openHistory(), { page, calls } = env
  calls.shift().reply(ok([]))
  await flush()
  const dish = { dishId: 94, name: '测试菜' }
  page.data.messages = [{ id: 9, senderType: 2, dishes: [dish] }]
  const event = {
    currentTarget: { dataset: { messageId: 9 } },
    detail: { dish, quantity: 3, selectedFlavors: ['微辣', '不加葱'], flavor: '微辣,不加葱' },
  }
  return {
    ...env,
    card: () => page.data.messages[0].dishes[0],
    add: () => page.onDishAdd(event),
    writes: () => calls.filter(r => r.path === '/user/shoppingCart/add'),
    async list(...counts) {
      const read = calls.at(-1)
      assert.equal(read.path, '/user/shoppingCart/list')
      read.reply(ok([
        { dishId: 94, dishFlavor: '免辣,不加葱', number: 9 },
        { dishId: 95, dishFlavor: '微辣,不加葱', number: 12 },
        ...counts.map(number => ({ dishId: 94, dishFlavor: '微辣,不加葱', number })),
      ]))
      await flush()
    },
    async accept() {
      const write = calls.at(-1)
      assert.equal(write.path, '/user/shoppingCart/add')
      assert.equal(write.method, 'POST')
      assert.deepEqual(write.data, { dishId: 94, dishFlavor: '微辣,不加葱' })
      write.reply(ok(null))
      await flush()
    },
  }
}

test('#94 双击，车内已有同口味两行，第二份被拒，重试只补两份', async () => {
  const c = await cart()
  c.add(); c.add()
  assert.equal(c.calls.length, 1)
  assert.equal(c.card().busy, true)
  await c.list(1, 2)
  await c.accept()
  c.add()
  c.calls.at(-1).reply({ code: 0, msg: '拒绝' })
  await flush()
  assert.equal(c.card().confirmed, 1)
  assert.equal(c.card().busy, false)
  assert.equal(c.writes().length, 2)
  c.add()
  await c.list(2, 2)
  await c.accept()
  await c.accept()
  assert.equal(c.card().added, true)
  assert.equal(c.card().confirmed, 3)
  c.add()
  assert.equal(c.writes().length, 4)
  assert.ok(c.calls.every(r => r.token === 'test-one'))
})

test('#94 请求断开且查车也失败，下一次只查车，确认写入后再补一份', async () => {
  const c = await cart()
  c.add()
  await c.list(2)
  await c.accept()
  c.calls.at(-1).fail()
  await flush()
  assert.equal(c.calls.at(-1).path, '/user/shoppingCart/list')
  c.calls.at(-1).fail()
  await flush()
  assert.equal(c.card().uncertain, true)
  c.add()
  await c.list(4)
  assert.equal(c.card().confirmed, 2)
  assert.equal(c.card().uncertain, false)
  assert.equal(c.writes().length, 2)
  c.add()
  await c.list(4)
  await c.accept()
  assert.equal(c.card().added, true)
  assert.equal(c.writes().length, 3)
})

test('#94 最后一份响应截断，核对车里已齐三份，零次重发', async () => {
  const c = await cart()
  c.add()
  await c.list()
  await c.accept()
  await c.accept()
  c.calls.at(-1).reply('truncated')
  await flush()
  await c.list(3)
  assert.equal(c.card().added, true)
  assert.equal(c.writes().length, 3)
})

test('#94 HTTP 503 即使带成功响应体也先查车，不能继续写入', async () => {
  const c = await cart()
  c.add()
  await c.list()
  c.calls.at(-1).reply(ok(null), 503)
  await flush()
  await c.list(1)
  assert.equal(c.writes().length, 1)
  assert.equal(c.card().confirmed, 1)
})

test('#94 在售校验拒绝和首次查车失败都不继续写', async () => {
  const c = await cart()
  c.add()
  c.calls.at(-1).fail()
  await flush()
  assert.equal(c.writes().length, 0)
  c.add()
  await c.list()
  c.calls.at(-1).reply({ code: 0, msg: '菜品已停售' })
  await flush()
  assert.equal(c.card().confirmed, 0)
  assert.equal(c.card().busy, false)
  assert.equal(c.writes().length, 1)
  assert.match(c.tips.at(-1), /停售/)
})

test('#94 第一份已明确拒绝，其他卡后来加的同口味不能算作本卡已加', async () => {
  const c = await cart()
  c.add()
  await c.list(2)
  c.calls.at(-1).reply({ code: 0, msg: '拒绝' })
  await flush()
  c.add()
  await c.list(5)
  assert.equal(c.writes().length, 2)
  assert.equal(c.card().added, false)
  await c.accept()
  await c.accept()
  await c.accept()
  assert.equal(c.writes().length, 4)
  assert.equal(c.card().confirmed, 3)
})

test('#94 退出或换身份时，旧卡不再提交剩余份数', async () => {
  for (const leave of [c => c.page.onUnload(), c => c.storage.set('token', 'test-two')]) {
    const c = await cart()
    c.add()
    await c.list()
    leave(c)
    await c.accept()
    assert.equal(c.writes().length, 1)
  }
})

const historyRow = id => ({ id, sessionId: 7, senderType: 2, createTime: '2026-12-31 13:30:00', content: '历史' + id })
const menu = [{ dishId: 94, name: '当前菜', price: 23, flavorGroups: [{ name: '口味', values: ['免辣'] }] }]
const answer = { reply: '推荐菜', dishes: menu, userMessageId: 101, assistantMessageId: 102 }
const send = page => {
  page.onInput({ detail: { value: '想吃什么' } })
  page.sendInputMessage()
}

async function openHistory() {
  const env = runtime()
  env.page.onLoad()
  env.page.onShow()
  assert.equal(env.calls.length, 1)
  env.calls.shift().reply(ok({ id: 7 }))
  await flush()
  assert.equal(env.calls[0].path, '/user/aiAssistant/message/list')
  return env
}

for (const first of ['即时回复', '历史']) test('#95 同一轮消息交错，先回' + first + '，按 ID 去重，保留菜卡', async () => {
  const { page, calls } = await openHistory()
  send(page)
  const overlap = [historyRow(99), { ...historyRow(101), senderType: 1, content: '想吃什么' }, historyRow(102)]
  const history = () => calls[0].reply(ok(overlap))
  const live = () => calls[1].reply(ok(answer))
  if (first === '即时回复') { live(); await flush(); history() }
  else { history(); await flush(); live() }
  await flush()
  assert.deepEqual(page.data.messages.map(m => m.id), [99, 101, 102])
  assert.equal(page.data.messages[2].content, '推荐菜')
  assert.equal(page.data.messages[2].dishes[0].price, 23)
  assert.equal(page.data.sending, false)
})

for (const first of ['即时回复', '历史']) test('#95 先回' + first + '，最新菜单改价或停售后不恢复旧卡片', async () => {
  for (const soldOut of [false, true]) {
    const { page, calls } = await openHistory()
    send(page)
    const row = { ...historyRow(102), metadata: '{"dishIds":[94]}' }
    if (!soldOut) row.dishes = [{ ...menu[0], price: 30 }]
    const history = () => calls[0].reply(ok([row]))
    const live = () => calls[1].reply(ok(answer))
    if (first === '历史') history()
    else live()
    await flush()
    page.data.messages.find(m => m.id === 102).dishes.forEach(dish => { dish.confirmed = 1 })
    if (first === '历史') live()
    else history()
    await flush()
    const card = page.data.messages.at(-1)
    assert.equal(card.content, '推荐菜')
    assert.deepEqual(card.dishes.map(dish => [dish.price, dish.confirmed]), soldOut ? [] : [[30, 1]])
  }
})

test('#95 新消息渲染后才定位末尾，旧账号的渲染回调不滚动新会话', async () => {
  const { page, calls, storage } = await openHistory()
  const rendered = []
  page.setData = (patch, done) => {
    Object.assign(page.data, patch)
    if (done) rendered.push(done)
  }
  calls[0].reply(ok(Array.from({ length: 50 }, (_, i) => ({ ...historyRow(i + 1), dishes: menu }))))
  await flush()
  assert.equal(page.data.scrollTarget, '')
  rendered.shift()()
  assert.equal(page.data.scrollTarget, 'end-50')
  send(page)
  rendered.shift()()
  assert.match(page.data.scrollTarget, /^end-local_/)
  calls[1].reply(ok(answer))
  await flush()
  rendered.shift()()
  assert.equal(page.data.scrollTarget, 'end-102')
  send(page)
  storage.set('token', 'test-two')
  page.onShow()
  rendered.shift()()
  assert.equal(page.data.scrollTarget, '')
})

test('#95 空历史不能清除新消息或正在核对的购物车', async () => {
  const { page, calls } = await openHistory()
  send(page)
  calls[1].reply(ok(answer))
  await flush()
  page.data.messages[1].dishes[0].confirmed = 1
  calls[0].reply(ok([]))
  await flush()
  assert.deepEqual(page.data.messages.map(m => m.id), [101, 102])
  assert.equal(page.data.messages.at(-1).dishes[0].confirmed, 1)
})

test('#94 #95 先在历史菜卡加购，同轮即时回复到来后仍禁止连点', async () => {
  const { page, calls } = await openHistory()
  send(page)
  calls[0].reply(ok([{ ...historyRow(102), dishes: menu }]))
  await flush()
  const tap = () => page.onDishAdd({
    currentTarget: { dataset: { messageId: 102 } },
    detail: { dish: menu[0], flavor: '免辣', selectedFlavors: ['免辣'], quantity: 1 },
  })
  tap()
  calls[2].reply(ok([]))
  await flush()
  assert.equal(calls[3].path, '/user/shoppingCart/add')
  calls[1].reply(ok(answer))
  await flush()
  assert.equal(page.data.messages.at(-1).dishes[0].busy, true)
  tap()
  assert.equal(calls.length, 4)
  calls[3].reply(ok(null))
  await flush()
  assert.equal(page.data.messages.at(-1).dishes[0].added, true)
})

test('#95 历史原文、当前菜单和翻页，重复 ID 只留一条，不滚到末尾', async () => {
  const { page, calls } = await openHistory()
  const rows = Array.from({ length: 50 }, (_, i) => historyRow(i + 50))
  rows[0].metadata = '{"dishIds":[93]}'
  rows[1].dishes = menu
  calls[0].reply(ok(rows))
  await flush()
  assert.equal(page.data.messages[0].content, '历史50')
  assert.deepEqual(page.data.messages[0].dishes, [])
  assert.equal(page.data.messages[1].dishes[0].price, 23)
  const target = page.data.scrollTarget
  assert.equal(target, 'end-99')
  page.loadMore(); page.loadMore()
  assert.equal(calls.length, 2)
  assert.equal(calls[1].data.beforeId, 50)
  calls[1].reply(ok([historyRow(49), historyRow(50)]))
  await flush()
  assert.equal(page.data.messages.length, 51)
  assert.equal(page.data.messages[0].id, 49)
  assert.equal(page.data.scrollTarget, target)
  assert.equal(page.data.hasMore, false)
})

for (const change of ['退出', '次日', '换账号']) test('#95 ' + change + '后旧历史和回复无效', async () => {
  const { page, calls, storage } = await openHistory()
  send(page)
  if (change === '退出') page.onUnload()
  else {
    if (change === '次日') page.getTodayKey = () => '2099-01-01'
    else storage.set('token', 'test-two')
    page.onShow()
    calls[2].reply(ok({ id: 8 }))
    await flush()
    assert.equal(page.data.sessionId, 8)
    assert.equal(page.data.loading, true)
    assert.equal(page.data.sending, false)
  }
  const snapshot = structuredClone(page.data)
  calls[0].reply(ok([historyRow(11)]))
  calls[1].reply(ok(answer))
  await flush()
  assert.deepEqual(page.data, snapshot)
})

test('#95 旧会话打开请求迟到，不给新身份拉错消息', async () => {
  const { page, calls, storage } = runtime()
  page.onLoad()
  storage.set('token', 'test-two')
  page.onShow()
  calls[0].reply(ok({ id: 7 }))
  await flush()
  assert.equal(calls.length, 2)
  calls[1].reply(ok({ id: 8 }))
  await flush()
  assert.deepEqual(calls.map(r => r.token), ['test-one', 'test-two', 'test-two'])
  assert.equal(calls[2].data.sessionId, 8)
})
