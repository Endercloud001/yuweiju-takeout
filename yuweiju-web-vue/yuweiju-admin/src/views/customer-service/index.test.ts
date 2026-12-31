import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ElementPlus, { ElMessage } from 'element-plus'
import { createPinia, getActivePinia, setActivePinia } from 'pinia'
import Cookies from 'js-cookie'
import type { InternalAxiosRequestConfig } from 'axios'
import CustomerService from './index.vue'

const adapter = vi.hoisted(() => vi.fn())
vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('axios')>()
  return {
    ...actual,
    default: { ...actual.default, create: (config: object) => actual.default.create({ ...config, adapter }) },
  }
})

const originalPinia = getActivePinia()
const scroll = vi.fn()
const sockets: Socket[] = []
class Socket {
  static OPEN = 1
  readyState = 0
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  send = vi.fn<(raw: string) => void>()
  constructor() {
    sockets.push(this)
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  close() {
    this.readyState = 3
    this.onclose?.()
  }
  emit(type: string, data: unknown) {
    this.onmessage?.({ data: JSON.stringify({ type, data }) })
  }
  frames() {
    return this.send.mock.calls.map(([raw]) => JSON.parse(raw) as { type: string; sessionId: number })
  }
}

const sessions = () => [
  { id: 11, userName: '顾客甲' },
  { id: 22, userName: '顾客乙' },
]
const message = (sessionId: number, id: number, content: string) => ({
  id,
  sessionId,
  content,
  senderType: 1,
})
type Pending = { config: InternalAxiosRequestConfig; reply: (data: unknown) => void; fail: () => void }
const requests: Pending[] = []
let ui: ReturnType<typeof mount>
const messages = () => ui.findAll('.cs-message-content').map((node) => node.text())
const draft = () => ui.get('textarea')
const selectB = async () => {
  await ui.findAll('.cs-session-item')[1]!.trigger('click')
  await flushPromises()
}

function take(path: string, id?: number) {
  const request = requests.shift()!
  expect(request?.config.url).toBe('/admin/' + path)
  expect(request.config.headers.token).toBe('test-admin')
  if (id) expect(request.config.params.sessionId).toBe(id)
  return request
}

async function refreshList() {
  await ui.get('.cs-icon-btn').trigger('click')
  await flushPromises()
  return take('customerService/session/openList')
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  vi.stubGlobal('WebSocket', Socket)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  if (!('scrollIntoView' in HTMLElement.prototype)) {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { value: scroll, configurable: true })
  }
  Cookies.set('userInfo', JSON.stringify({ id: 7 }))
  Cookies.set('token', 'test-admin')
  adapter.mockImplementation(
    (config: InternalAxiosRequestConfig) =>
      new Promise((resolve) => {
        const reply = (data: unknown) => resolve({ config, data, status: 200, statusText: 'OK', headers: {} })
        requests.push({
          config,
          reply: (data) => reply({ code: 1, data }),
          fail: () => reply({ code: 0, msg: '旧请求失败' }),
        })
      }),
  )
  ui = mount(CustomerService, { attachTo: document.body, global: { plugins: [createPinia(), ElementPlus] } })
  await flushPromises()
  sockets[0]!.open()
  take('customerService/session/openList').reply(sessions())
  await flushPromises()
})

afterEach(() => {
  if (ui.element.isConnected) ui.unmount()
  ElMessage.closeAll()
  setActivePinia(originalPinia)
  if (HTMLElement.prototype.scrollIntoView === scroll)
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
  Cookies.remove('userInfo')
  Cookies.remove('token')
  document.body.innerHTML = ''
  sockets.length = requests.length = 0
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('切换顾客清空草稿，旧历史迟到仍只显示并回复 22', async () => {
  const first = take('customerService/message/list', 11)
  await draft().setValue('给您补送一份')
  await selectB()
  take('customerService/message/list', 22).reply([message(22, 2, '乙的订单')])
  first.reply([message(11, 1, '甲的订单')])
  await flushPromises()
  expect.soft(messages()).toEqual(['乙的订单'])
  expect.soft(draft().element.value).toBe('')
  await ui.get('.cs-action-btn-send').trigger('click')
  await draft().setValue('乙的答复')
  await draft().trigger('keydown', { key: 'Enter' })
  expect(sockets[0]!.frames()).toContainEqual({ type: 'TYPING_UNLOCK', sessionId: 11 })
  expect(sockets[0]!.frames()).toContainEqual({ type: 'TYPING_LOCK', sessionId: 22 })
  expect(sockets[0]!.frames().filter((f) => f.type === 'CHAT_SEND')).toEqual([
    { type: 'CHAT_SEND', sessionId: 22, content: '乙的答复' },
  ])
})

it('人工和 AI 同为 11，切换后隔离旧回包、旧连接和草稿', async () => {
  const first = take('customerService/message/list', 11)
  await draft().setValue('人工草稿')
  const oldList = await refreshList()
  await ui.findAll('.cs-mode-btn')[1]!.trigger('click')
  await flushPromises()
  take('aiAssistant/session/openList').reply([{ id: 11, userName: 'AI 会话' }])
  await flushPromises()
  take('aiAssistant/message/list', 11).reply([message(11, 2, 'AI 内容')])
  first.reply([message(11, 1, '人工内容')])
  oldList.reply(sessions())
  sockets[0]!.emit('CHAT_MESSAGE', message(11, 3, '旧连接'))
  await flushPromises()
  expect(ui.get('.cs-chat-name').text()).toBe('AI 会话')
  expect.soft(messages()).toEqual(['AI 内容'])
  expect(ui.find('textarea').exists()).toBe(false)
  await ui.findAll('.cs-mode-btn')[0]!.trigger('click')
  await flushPromises()
  expect(draft().element.value).toBe('')
})

it('关闭 11 期间切到 22，关闭回包只移除 11', async () => {
  take('customerService/message/list', 11).reply([])
  await flushPromises()
  const stale = await refreshList()
  await ui.get('.cs-action-btn-close').trigger('click')
  await flushPromises()
  const closing = take('customerService/session/close')
  expect(JSON.parse(closing.config.data)).toEqual({ sessionId: 11 })
  await selectB()
  take('customerService/message/list', 22).reply([message(22, 2, '乙的订单')])
  await flushPromises()
  await draft().setValue('乙的答复')
  closing.reply(null)
  await flushPromises()
  stale.reply(sessions())
  await flushPromises()
  expect(ui.findAll('.cs-session-name').map((node) => node.text())).toEqual(['顾客乙'])
  expect(ui.get('.cs-session-item.active .cs-session-name').text()).toBe('顾客乙')
  expect(messages()).toEqual(['乙的订单'])
  await ui.get('.cs-action-btn-send').trigger('click')
  expect(sockets[0]!.frames()).toContainEqual({ type: 'CHAT_SEND', sessionId: 22, content: '乙的答复' })
})

it('历史与实时消息按消息 ID 合并，同一条显示一次，保留其他客服的回复锁', async () => {
  const ws = sockets[0]!
  ws.emit('CHAT_MESSAGE', message(11, 2, '第二条'))
  ws.emit('CHAT_MESSAGE', message(11, 3, '第三条'))
  ws.emit('CHAT_MESSAGE', message(22, 4, '其他会话'))
  take('customerService/message/list', 11).reply([message(11, 1, '第一条'), message(11, 2, '第二条')])
  ws.emit('TYPING_LOCKED', { sessionId: 11, adminId: 8, adminName: '同事', expiresAt: Date.now() + 8000 })
  await flushPromises()
  ws.emit('CHAT_MESSAGE', message(11, 3, '第三条'))
  await flushPromises()
  expect.soft(messages()).toEqual(['第一条', '第二条', '第三条'])
  expect(draft().element.disabled).toBe(true)
  ws.emit('TYPING_UNLOCKED', { sessionId: 11 })
  await flushPromises()
  expect(draft().element.disabled).toBe(false)
})

it('断线只重连一次，旧连接不再改变当前会话', async () => {
  take('customerService/message/list', 11).reply([])
  await flushPromises()
  const old = sockets[0]!
  old.close()
  await vi.advanceTimersByTimeAsync(4000)
  expect(sockets).toHaveLength(2)
  sockets[1]!.open()
  old.emit('CHAT_MESSAGE', message(11, 1, '旧连接'))
  old.close()
  await vi.advanceTimersByTimeAsync(5000)
  expect(sockets).toHaveLength(2)
  expect(messages()).toEqual([])
  expect(ui.get('.cs-ws-status').attributes('data-status')).toBe('open')
})

it('断线错过解锁通知，重连时只保留尚未到期的回复锁', async () => {
  take('customerService/message/list', 11).reply([])
  const old = sockets[0]!
  for (const [sessionId, ttl] of [[11, 2000], [22, 15000]] as const) {
    old.emit('TYPING_LOCKED', { sessionId, adminId: 8, adminName: '同事', expiresAt: Date.now() + ttl })
  }
  old.close()
  await vi.advanceTimersByTimeAsync(4000)
  sockets[1]!.open()
  await flushPromises()
  expect(draft().element.disabled).toBe(false)
  await selectB()
  expect(draft().element.disabled).toBe(true)
})

it('离开页面后，不再弹出旧请求的错误、刷新列表或重连', async () => {
  const pending = take('customerService/message/list', 11)
  const error = vi.spyOn(ElMessage, 'error')
  ui.unmount()
  pending.fail()
  await flushPromises()
  await vi.advanceTimersByTimeAsync(16000)
  expect.soft(error).not.toHaveBeenCalled()
  expect(sockets).toHaveLength(1)
  expect(requests).toEqual([])
})
