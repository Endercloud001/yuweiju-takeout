import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import ElementPlus, { ElMessage, ElMessageBox, type MessageBoxData } from 'element-plus'
import type { InternalAxiosRequestConfig } from 'axios'
import Cookies from 'js-cookie'
import OrderDetail from './detail.vue'
import OrderList from './index.vue'
import placeholder from '../../assets/reference_images/菜品图片缺失补位图.svg'

// Keep both pages, the API module, Axios interceptors and Element Plus rendering real.
const { adapter, push } = vi.hoisted(() => ({ adapter: vi.fn(), push: vi.fn() }))
vi.mock('axios', async importOriginal => {
  const actual = await importOriginal<typeof import('axios')>()
  return { ...actual, default: { ...actual.default, create: (config: object) => actual.default.create({ ...config, adapter }) } }
})
const route = reactive({ params: { id: '101' }, query: {} })
vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({ push }) }))
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })

function order(id: number, status = 2) {
  return {
    id, number: String(id), status, amount: 21, riskLevel: 'UNAVAILABLE', riskScore: null,
    orderDetailList: [{ name: `明细${id}`, image: `/history/${id}.png`, number: 1, amount: 18 }],
  }
}

type Pending = {
  config: InternalAxiosRequestConfig
  ok: (data: unknown) => void
  fail: (message: string) => void
  unauthorized: () => void
}
const pending: Pending[] = []
let wrapper: ReturnType<typeof mount> | undefined
let listReads = 0

beforeEach(() => {
  route.params.id = '101'
  Cookies.set('token', 'test-admin')
  listReads = 0
  adapter.mockImplementation((config: InternalAxiosRequestConfig) => {
    const response = (data: unknown) => ({ data, status: 200, statusText: 'OK', headers: {}, config })
    if (config.url === '/admin/order/conditionSearch') {
      listReads++
      return Promise.resolve(response({ code: 1, data: { total: 2, records: [order(101), order(102)] } }))
    }
    return new Promise((resolve, reject) => pending.push({
      config,
      ok: data => resolve(response({ code: 1, data })),
      fail: msg => resolve(response({ code: 0, msg })),
      unauthorized: () => reject(Object.assign(new Error('登录已失效'), { response: { status: 401 } })),
    }))
  })
})

function leave() {
  wrapper?.unmount()
  wrapper = undefined
}

afterEach(() => {
  leave()
  pending.length = 0
  ElMessage.closeAll()
  Cookies.remove('token')
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

function take(method: string, url: string) {
  const request = pending.shift()!
  expect(request?.config).toMatchObject({ method, url })
  expect(request.config.headers.token).toBe('test-admin')
  return request
}

type View = '弹窗' | '独立详情'

async function open(view: View, id: number) {
  if (view === '弹窗') {
    const links = wrapper!.findAll('.op-radio .name').filter(node => node.text() === '查看')
    await links[id === 101 ? 0 : 1]!.trigger('click')
  } else {
    route.params.id = String(id)
  }
  await flushPromises()
  return take('get', `/admin/order/details/${id}`)
}

async function start(view: View) {
  wrapper = mount(view === '弹窗' ? OrderList : OrderDetail, { attachTo: document.body, global: { plugins: [ElementPlus] } })
  await flushPromises()
  return open(view, 101)
}

async function loaded(view: View) {
  const first = await start(view)
  first.ok(order(101))
  await flushPromises()
  expect(dish()).toContain('明细101')
}

function dish() {
  return document.querySelector('.dish-line')?.textContent ?? ''
}

function button(text: string) {
  const buttons = document.querySelectorAll<HTMLButtonElement>('.order-info-dialog button, .order-detail-page button')
  return [...buttons].find(node => node.textContent?.trim() === text)
}

async function click(text: string) {
  const control = button(text)
  expect(control?.disabled, text).toBe(false)
  control!.click()
  await flushPromises()
}

function expectNoDetail() {
  expect(dish()).toBe('')
  for (const label of ['打开详情页', '接单', '拒单', '派送', '复核通过', '复核驳回', '继续观察', '导出JSON', '打印']) {
    expect(button(label)?.disabled, label).not.toBe(false)
  }
}

async function promptFor(text: string) {
  let accept!: () => void
  const dialog = new Promise<MessageBoxData>(resolve => {
    accept = () => resolve({ action: 'confirm', value: '已核实' } as MessageBoxData)
  })
  const prompt = vi.spyOn(ElMessageBox, 'prompt').mockReturnValueOnce(dialog)
  await click(text)
  expect(prompt).toHaveBeenCalledOnce()
  return async () => {
    accept()
    await flushPromises()
  }
}

for (const view of ['弹窗', '独立详情'] as const) {
  describe(view, () => {
    it('先到的 102 不被迟到的 101 覆盖，操作也指向 102', async () => {
      const first = await start(view)
      const second = await open(view, 102)
      second.ok(order(102))
      await flushPromises()
      expect(dish()).toContain('明细102')
      first.ok(order(101))
      await flushPromises()
      expect(dish()).toContain('明细102')
      const image = document.querySelector('.dish-line img')!
      expect(image.getAttribute('src')).toBe('/history/102.png')
      image.dispatchEvent(new Event('error'))
      await flushPromises()
      expect(document.querySelector('.dish-line img')?.getAttribute('src')).toBe(placeholder)

      if (view === '弹窗') {
        await click('打开详情页')
        expect(push).toHaveBeenCalledWith({ name: 'OrderDetail', params: { id: 102 } })
        await click('接单')
        const write = take('put', '/admin/order/confirm')
        expect(JSON.parse(write.config.data)).toEqual({ id: 102 })
        write.ok(null)
        await flushPromises()
        expect(listReads).toBe(2)
      } else {
        expect(wrapper!.text()).toContain('风险暂不可用')
        const submit = await promptFor('复核通过')
        await submit()
        const write = take('post', '/admin/order-risk/feedback')
        expect(JSON.parse(write.config.data)).toEqual({ orderId: 102, decision: 'approve', reason: '已核实' })
        write.ok(null)
        await flushPromises()
        take('get', '/admin/order/details/102').ok({ ...order(102), riskReasons: '刷新后的原因' })
        await flushPromises()
        expect(wrapper!.text()).toContain('刷新后的原因')
      }
      expect(pending).toHaveLength(0)
    })

    it('101 切 102 后失败，清空旧操作，重新加载仍只查 102', async () => {
      await loaded(view)
      const second = await open(view, 102)
      expectNoDetail()
      second.fail('当前订单读取失败')
      await flushPromises()
      expectNoDetail()
      expect(document.body.textContent).toContain('当前订单读取失败')
      await click('重新加载')
      take('get', '/admin/order/details/102').ok(order(102))
      await flushPromises()
      expect(dish()).toContain('明细102')
      expect(button(view === '弹窗' ? '接单' : '复核通过')?.disabled).toBe(false)
    })

    it('101 的旧错误不打断 102 加载，鉴权失败时清空详情', async () => {
      const error = vi.spyOn(ElMessage, 'error')
      const first = await start(view)
      const second = await open(view, 102)
      first.fail('旧的错误')
      await flushPromises()
      expect(error).not.toHaveBeenCalled()
      expectNoDetail()
      expect(button('重新加载')).toBeUndefined()
      second.unauthorized()
      await flushPromises()
      expectNoDetail()
      expect(error).toHaveBeenCalledOnce()
    })

    it('接口返回其他订单时不显示也不允许操作', async () => {
      const first = await start(view)
      first.ok(order(102))
      await flushPromises()
      expectNoDetail()
    })

    it('销毁后不再弹出旧请求错误', async () => {
      const error = vi.spyOn(ElMessage, 'error')
      const first = await start(view)
      leave()
      first.fail('页面已离开')
      await flushPromises()
      expect(error).not.toHaveBeenCalled()
    })
  })
}

describe('订单弹窗操作', () => {
  it('关闭时作废未完成的请求，关闭后不弹错误', async () => {
    const error = vi.spyOn(ElMessage, 'error')
    const first = await start('弹窗')
    await click('关闭')
    first.fail('已关闭')
    await flushPromises()
    expect(error).not.toHaveBeenCalled()
  })

  it('关闭后重开同一单，旧响应不能覆盖更新的状态', async () => {
    const first = await start('弹窗')
    await click('关闭')
    const second = await open('弹窗', 101)
    second.ok(order(101, 3))
    await flushPromises()
    first.ok(order(101, 2))
    await flushPromises()
    expect(button('接单')?.disabled).not.toBe(false)
    await click('派送')
    take('put', '/admin/order/delivery/101').ok(null)
    await flushPromises()
    expect(listReads).toBe(2)
  })

  it('关掉弹窗后确认先前的拒单提示，提交 0 次', async () => {
    await loaded('弹窗')
    const submit = await promptFor('拒单')
    await click('关闭')
    const second = await open('弹窗', 102)
    second.ok(order(102))
    await flushPromises()
    await submit()
    expect(pending).toHaveLength(0)
    expect(dish()).toContain('明细102')
  })
})

describe('独立详情复核', () => {
  it('在 101 打开复核，切到 102 再确认，提交 0 次', async () => {
    await loaded('独立详情')
    const submit = await promptFor('复核通过')
    const second = await open('独立详情', 102)
    second.ok(order(102))
    await flushPromises()
    await submit()
    expect(pending).toHaveLength(0)
    expect(dish()).toContain('明细102')
  })

  it('101 的正常复核只提交一次，成功后的刷新也不能覆盖 102', async () => {
    await loaded('独立详情')
    const submit = await promptFor('复核通过')
    await submit()
    const write = take('post', '/admin/order-risk/feedback')
    expect(JSON.parse(write.config.data)).toMatchObject({ orderId: 101, decision: 'approve' })
    write.ok(null)
    await flushPromises()
    const refresh = take('get', '/admin/order/details/101')
    const second = await open('独立详情', 102)
    second.ok(order(102))
    await flushPromises()
    refresh.ok(order(101))
    await flushPromises()
    expect(dish()).toContain('明细102')
    expect(pending).toHaveLength(0)
  })

  it('复核已提交后切换，旧订单写入成功不刷新当前页面', async () => {
    await loaded('独立详情')
    const submit = await promptFor('继续观察')
    await submit()
    const write = take('post', '/admin/order-risk/feedback')
    expect(JSON.parse(write.config.data)).toEqual({ orderId: 101, decision: 'review', reason: '已核实' })
    const second = await open('独立详情', 102)
    second.ok(order(102))
    await flushPromises()
    write.ok(null)
    await flushPromises()
    expect(pending).toHaveLength(0)
    expect(dish()).toContain('明细102')
  })
})
