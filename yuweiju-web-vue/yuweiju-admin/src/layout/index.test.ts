import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { getActivePinia, setActivePinia } from 'pinia'
import ElementPlus, { ElMessage } from 'element-plus'
import Cookies from 'js-cookie'
import type { InternalAxiosRequestConfig } from 'axios'
import Layout from './index.vue'

const adapter = vi.hoisted(() => vi.fn())
vi.mock('../router', () => ({ routes: [] }))
vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('axios')>()
  return {
    ...actual,
    default: { ...actual.default, create: (config: object) => actual.default.create({ ...config, adapter }) },
  }
})

type ShopRequest = {
  config: InternalAxiosRequestConfig
  ok: (data: unknown) => void
  refused: () => void
  offline: () => void
}
const pending: ShopRequest[] = []
const originalPinia = getActivePinia()
let wrapper: ReturnType<typeof mount>
const label = () => wrapper.get('.shop-status-text').text()
const button = () => wrapper.get('.shop-status-btn')
const getStatus = () => take('get', 'status')

function take(method: string, path: string) {
  const req = pending.shift()
  expect(req?.config).toMatchObject({ method, url: '/admin/shop/' + path, headers: { token: 'test-admin' } })
  return req!
}

async function changeTo(status: 0 | 1, doubleClick = false) {
  await button().trigger('click')
  await flushPromises()
  const cards = document.querySelectorAll<HTMLElement>('.shop-dialog .status-card')
  cards[status === 0 ? 1 : 0]!.click()
  await flushPromises()
  const save = document.querySelector<HTMLButtonElement>('.shop-dialog .stateful-btn.is-primary')!
  save.click()
  if (doubleClick) save.click()
  await flushPromises()
  const write = take('put', String(status))
  expect(pending).toHaveLength(0)
  return write
}

beforeEach(async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  Cookies.set('token', 'test-admin')
  vi.spyOn(ElMessage, 'success')
  vi.spyOn(ElMessage, 'warning')
  vi.spyOn(ElMessage, 'error')
  adapter.mockImplementation(
    (config: InternalAxiosRequestConfig) =>
      new Promise((resolve, reject) => {
        const respond = (data: unknown) =>
          resolve({ config, data, status: 200, statusText: 'OK', headers: {} })
        pending.push({
          config,
          ok: (data) => respond({ code: 1, data }),
          refused: () => respond({ code: 0, msg: '店铺状态更新失败' }),
          offline: () => reject(new Error('网络中断')),
        })
      }),
  )
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/dashboard', component: { render: () => null } }],
  })
  await router.push('/dashboard')
  wrapper = mount(Layout, { attachTo: document.body, global: { plugins: [router, ElementPlus] } })
  await flushPromises()
})

afterEach(() => {
  if (wrapper.element.isConnected) wrapper.unmount()
  setActivePinia(originalPinia)
  Cookies.remove('token')
  ElMessage.closeAll()
  document.body.innerHTML = ''
  pending.length = 0
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it('首次读取不预设营业，断网及异常状态只能重查', async () => {
  expect(label()).toContain('确认')
  expect(wrapper.get('.shop-status-dot').attributes('data-status')).toBe('unknown')
  getStatus().offline()
  await flushPromises()
  expect(label()).toContain('状态未知')
  await button().trigger('click')
  await flushPromises()
  getStatus().ok(null)
  await flushPromises()
  expect(label()).toContain('状态未知')
  expect(document.querySelector('.shop-dialog')).toBeNull()
  await button().trigger('click')
  await flushPromises()
  getStatus().ok(0)
  await flushPromises()
  expect(label()).toBe('打烊中')
})

it('返回可见页面只刷新一次，离开后旧写入完成不再读取或提示', async () => {
  getStatus().ok(1)
  await flushPromises()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  document.dispatchEvent(new Event('visibilitychange'))
  document.dispatchEvent(new Event('visibilitychange'))
  await flushPromises()
  getStatus().ok(0)
  await flushPromises()
  expect(label()).toBe('打烊中')
  const write = await changeTo(1)
  wrapper.unmount()
  write.ok(null)
  document.dispatchEvent(new Event('visibilitychange'))
  await flushPromises()
  expect(pending).toHaveLength(0)
  expect(ElMessage.success).not.toHaveBeenCalled()
})

it('开发环境打烊未生效时按回读显示营业中，不报成功，不保留打烊草稿', async () => {
  getStatus().ok(1)
  await flushPromises()
  const write = await changeTo(0)
  write.ok(null)
  await flushPromises()
  expect.soft(ElMessage.success).not.toHaveBeenCalled()
  expect.soft(label()).not.toBe('打烊中')
  getStatus().ok(1)
  await flushPromises()
  expect(label()).toBe('营业中')
  expect(ElMessage.success).not.toHaveBeenCalled()
  expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/营业中.*开发环境固定营业/))
  await button().trigger('click')
  await flushPromises()
  expect(document.querySelector('.shop-dialog .status-card[data-active="true"]')?.textContent).toContain(
    '营业中',
  )
  expect(document.querySelector('.shop-dialog')?.textContent).not.toMatch(/预定|预约/)
})

it.each([0, 1] as const)('确认读到目标状态 %i 才提示一次成功', async (target) => {
  getStatus().ok(1 - target)
  await flushPromises()
  const write = await changeTo(target, target === 1)
  write.ok(null)
  await flushPromises()
  expect(ElMessage.success).not.toHaveBeenCalled()
  getStatus().ok(target)
  await flushPromises()
  expect(label()).toBe(target === 1 ? '营业中' : '打烊中')
  expect(ElMessage.success).toHaveBeenCalledOnce()
  expect(pending).toHaveLength(0)
})

it('保存响应丢失仍核对真实状态，不能把读回的一致值当成保存成功', async () => {
  getStatus().ok(1)
  await flushPromises()
  const write = await changeTo(0)
  write.offline()
  await flushPromises()
  getStatus().ok(0)
  await flushPromises()
  expect(label()).toBe('打烊中')
  expect(ElMessage.success).not.toHaveBeenCalled()
  expect(ElMessage.warning).toHaveBeenCalledOnce()
})

it('后台拒绝修改时只提示一次原因和实际状态', async () => {
  getStatus().ok(0)
  await flushPromises()
  const write = await changeTo(1)
  write.refused()
  await flushPromises()
  getStatus().ok(0)
  await flushPromises()
  expect(label()).toBe('打烊中')
  expect(ElMessage.warning).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/店铺状态更新失败.*打烊中/))
  expect(ElMessage.success).not.toHaveBeenCalled()
  expect(ElMessage.error).not.toHaveBeenCalled()
})

it('回读失败只允许重新查询，页面卸载后忽略旧响应', async () => {
  getStatus().ok(1)
  await flushPromises()
  const write = await changeTo(0)
  write.ok(null)
  await flushPromises()
  getStatus().offline()
  await flushPromises()
  expect(label()).toContain('状态未知')
  expect(ElMessage.error).toHaveBeenCalledOnce()
  await button().trigger('click')
  await flushPromises()
  const retry = getStatus()
  wrapper.unmount()
  retry.offline()
  await flushPromises()
  expect(ElMessage.error).toHaveBeenCalledOnce()
  expect(ElMessage.success).not.toHaveBeenCalled()
})
