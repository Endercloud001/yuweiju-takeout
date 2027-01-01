import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ElementPlus, { ElMessage } from 'element-plus'
import type { InternalAxiosRequestConfig } from 'axios'
import OrderList from './index.vue'

const adapter = vi.hoisted(() => vi.fn())
vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('axios')>()
  return {
    ...actual,
    default: { ...actual.default, create: (config: object) => actual.default.create({ ...config, adapter }) },
  }
})
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }), useRouter: () => ({ push: vi.fn() }) }))
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
)

type Query = {
  config: InternalAxiosRequestConfig
  success: (number: string, total: number) => void
  fail: () => void
}
const requests: Query[] = []
let wrapper: ReturnType<typeof mount>

beforeEach(async () => {
  adapter.mockImplementation(
    (config: InternalAxiosRequestConfig) =>
      new Promise((resolve) => {
        const reply = (data: unknown) => resolve({ data, config, status: 200, statusText: 'OK', headers: {} })
        requests.push({
          config,
          success(number, total) {
            const records = number
              ? [{ id: number === 'A101' ? 101 : 102, number, status: 2, amount: 40 }]
              : []
            reply({ code: 1, data: { records, total } })
          },
          fail: () => reply({ code: 0, msg: '列表查询失败' }),
        })
      }),
  )
  wrapper = mount(OrderList, { attachTo: document.body, global: { plugins: [ElementPlus] } })
  await flushPromises()
  take('').success('原订单', 21)
  await flushPromises()
})

afterEach(() => {
  if (wrapper.element?.isConnected) wrapper.unmount()
  requests.length = 0
  ElMessage.closeAll()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

function take(number: string, page = 1) {
  const request = requests.shift()!
  expect(request?.config).toMatchObject({
    url: '/admin/order/conditionSearch',
    method: 'get',
    params: { number, page, pageSize: 10 },
  })
  return request
}

async function search(number: string) {
  const input = wrapper.get('.field-number input')
  await input.setValue(number)
  await input.trigger('keyup.enter')
  await flushPromises()
  return take(number)
}

function busy() {
  return wrapper.get('.flip-btn').attributes('disabled') !== undefined
}

function expectList(number: string, pages: number) {
  const rows = wrapper.findAll('.el-table__row')
  expect(rows).toHaveLength(number ? 1 : 0)
  if (number) expect(rows[0]!.text()).toContain(number)
  expect(wrapper.get('.pager-total').text()).toBe(String(pages))
}

it('连续回车，B 先回、A 后回，筛选框、订单和总页数都属于 B', async () => {
  const first = await search('A101')
  expect(busy()).toBe(true)
  const second = await search('B102')
  second.success('B102', 21)
  await flushPromises()
  expectList('B102', 3)
  first.success('A101', 11)
  await flushPromises()
  expect(wrapper.get('.field-number input').element).toHaveProperty('value', 'B102')
  expectList('B102', 3)
})

it('旧查询失败不弹错，也不清空已成功的 B', async () => {
  const error = vi.spyOn(ElMessage, 'error')
  const first = await search('A101')
  const second = await search('B102')
  second.success('B102', 21)
  await flushPromises()
  first.fail()
  await flushPromises()
  expect(error).not.toHaveBeenCalled()
  expectList('B102', 3)
})

it('旧查询先完成不解除当前加载，当前失败不留下原订单', async () => {
  const error = vi.spyOn(ElMessage, 'error')
  expectList('原订单', 3)
  const first = await search('A101')
  const second = await search('B102')
  expectList('', 1)
  first.success('A101', 11)
  await flushPromises()
  expect(busy()).toBe(true)
  expectList('', 1)
  second.fail()
  await flushPromises()
  expect(busy()).toBe(false)
  expect(error).toHaveBeenCalledExactlyOnceWith('列表查询失败')
  expectList('', 1)
  await wrapper.get('.flip-btn').trigger('click')
  await flushPromises()
  take('B102').success('B102', 1)
  await flushPromises()
  expectList('B102', 1)
})

it('翻页保留筛选，再次搜索回到第一页，空结果不显示上一页内容', async () => {
  const first = await search('A101')
  first.success('A101', 11)
  await flushPromises()
  await wrapper.findAll('.pager-arrow').at(-1)!.trigger('click')
  await flushPromises()
  expectList('', 2)
  take('A101', 2).success('A101-第二页', 11)
  await flushPromises()
  expectList('A101-第二页', 2)
  expect(wrapper.get('.pager-input input').element).toHaveProperty('value', '2')
  const empty = await search('没有匹配')
  empty.success('', 0)
  await flushPromises()
  expectList('', 1)
  expect(wrapper.get('.pager-input input').element).toHaveProperty('value', '1')
  expect(busy()).toBe(false)
})

it('最后一页的订单移出筛选后，回到有效页再查询一次', async () => {
  const first = await search('A101')
  first.success('A101', 11)
  await flushPromises()
  await wrapper.findAll('.pager-arrow').at(-1)!.trigger('click')
  await flushPromises()
  take('A101', 2).success('', 10)
  await flushPromises()
  expect(wrapper.get('.pager-input input').element).toHaveProperty('value', '1')
  expect(busy()).toBe(true)
  take('A101').success('A101', 10)
  await flushPromises()
  expectList('A101', 1)
  expect(busy()).toBe(false)
})

it('页面销毁后才返回的失败不再提示', async () => {
  const error = vi.spyOn(ElMessage, 'error')
  const first = await search('A101')
  wrapper.unmount()
  first.fail()
  await flushPromises()
  expect(error).not.toHaveBeenCalled()
})
