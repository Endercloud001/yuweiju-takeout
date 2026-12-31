import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'
import ElementPlus, { ElMessage } from 'element-plus'
import type { InternalAxiosRequestConfig } from 'axios'
import type { DishFlavor } from '../types/dish'
import DishEditor from './dish/add.vue'
import SetmealEditor from './setmeal/add.vue'

const { adapter, push } = vi.hoisted(() => ({ adapter: vi.fn(), push: vi.fn() }))
// Only HTTP transport is synthetic: real page -> API module -> request/error wrapper -> axios interceptors.
vi.mock('axios', async importOriginal => {
  const actual = await importOriginal<typeof import('axios')>()
  return { ...actual, default: { ...actual.default, create: (config: object) => actual.default.create({ ...config, adapter }) } }
})
const route = reactive<{ query: { id?: string } }>({ query: {} })
vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({ push }) }))
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
let wrapper: ReturnType<typeof mount> | undefined
let rejected = true
let dishDetail: { id: number; flavors?: DishFlavor[] } | null
const saves: Array<{ method: string; url: string; body: Record<string, unknown> }> = []
const message = '金额必须为0到99999999.99且最多两位有效小数'
async function tick() { await flushPromises(); await nextTick() }
async function click(selector: string) {
  const button = document.querySelector<HTMLElement>(selector)
  expect(button, selector).not.toBeNull(); button!.click(); await tick()
}
beforeEach(() => {
  rejected = true; saves.length = 0
  dishDetail = { id: 920001, flavors: [] }
  adapter.mockImplementation(async (config: InternalAxiosRequestConfig) => {
    const url = config.url ?? ''; const method = config.method ?? ''
    let data: unknown
    if (method === 'post' || method === 'put') {
      saves.push({ method, url, body: JSON.parse(config.data as string) as Record<string, unknown> })
      data = rejected
        ? { code: 0, success: false, message, msg: message, data: null }
        : { code: 1, success: true, message: '成功', msg: '成功', data: null }
    } else if (url === '/admin/category/list') {
      const type = Number(config.params?.type)
      data = { code: 1, data: [{ id: type === 2 ? 900002 : 900001, name: '合成分类', type, sort: 1, status: 1 }] }
    } else if (url === '/admin/dish/page') {
      data = { code: 1, data: { total: 1, records: [{ id: 910001, name: '合成菜品', price: 8, categoryId: 900001, status: 1 }] } }
    } else if (url.includes('/admin/dish/') || url.includes('/admin/setmeal/')) {
      const meal = url.includes('setmeal')
      if (!meal && !dishDetail) throw new Error('详情读取失败')
      const detail = meal ? { id: 920001, setmealDishes: [{ dishId: 910001, name: '合成菜品', price: 8, copies: 3 }] } : dishDetail
      data = { code: 1, data: { ...detail, name: '原名称', price: 18, categoryId: meal ? 900002 : 900001,
        image: 'http://local.invalid/original.png', description: '原描述' } }
    } else throw new Error(`Unexpected transport ${method} ${url}`)
    return { data, status: 200, statusText: 'OK', headers: {}, config }
  })
})
afterEach(() => {
  wrapper?.unmount(); wrapper = undefined; ElMessage.closeAll(); document.body.innerHTML = ''
  vi.restoreAllMocks(); vi.clearAllMocks()
})

describe('#83 菜品编辑保留口味', () => {
  const spice = { name: '辣度', value: '微辣,中辣,特辣,免辣' }
  const garnish = { name: '葱花香菜', value: '加葱,加香菜,都加,都不加' }
  const changed = { name: '辣度', value: '微辣,免辣' }

  async function openDish() {
    route.query = { id: '920001' }
    rejected = false
    wrapper = mount(DishEditor, { attachTo: document.body, global: { plugins: [ElementPlus] } })
    await tick()
    expect(adapter).toHaveBeenCalledWith(expect.objectContaining({ method: 'get', url: '/admin/dish/920001' }))
    return wrapper
  }

  it.each([
    ['只改价格', [spice, garnish]],
    ['改第一组', [changed, garnish]],
    ['删第一组', [garnish]],
    ['明确删光', []],
  ] as const)('%s时 PUT 提交完整剩余口味', async (action, expected) => {
    dishDetail = { id: 920001, flavors: [{ ...spice }, { ...garnish }] }
    const editor = await openDish()
    const rows = editor.findAll('.flavor-row')
    expect(rows).toHaveLength(2)
    for (const [index, row] of rows.entries()) {
      const flavor = [spice, garnish][index]!
      expect(row.get('.flavor-name input').element).toHaveProperty('value', flavor.name)
      expect(row.get('.flavor-value input').element).toHaveProperty('value', flavor.value)
    }
    if (action === '只改价格') await editor.get('.price-input input').setValue('19')
    if (action === '改第一组') await rows[0]!.get('.flavor-value input').setValue(changed.value)
    if (action === '删第一组' || action === '明确删光') await click('.flavor-delete')
    if (action === '明确删光') await click('.flavor-delete')
    await click('.action-btn.is-primary')
    expect(saves).toHaveLength(1)
    expect(saves[0]).toMatchObject({ method: 'put', url: '/admin/dish',
      body: { id: 920001, price: action === '只改价格' ? 19 : 18, flavors: expected } })
  })

  it('改价保留旧 JSON 空格和中文逗号，忽略新加的空白行', async () => {
    const original = [{ name: '辣度', value: ' ["微辣", "免辣"] ' }, { name: '配菜', value: '加葱，免葱' }]
    dishDetail = { id: 920001, flavors: original.map(row => ({ ...row })) }
    const editor = await openDish()
    await click('.flavor-btn')
    await editor.get('.price-input input').setValue('19')
    await click('.action-btn.is-primary')
    expect(saves[0]?.body.flavors).toEqual(original)
  })

  it('旧组缺少名称时先补名，改价不能让后端跳过这行', async () => {
    dishDetail = { id: 920001, flavors: [{ ...spice, name: ' ' }] }
    const editor = await openDish()
    await editor.get('.price-input input').setValue('19')
    await click('.action-btn.is-primary')
    expect(saves).toHaveLength(0)
    await editor.get('.flavor-name input').setValue(spice.name)
    await click('.action-btn.is-primary')
    expect(saves[0]?.body.flavors).toEqual([spice])
  })

  it('修改旧 JSON 保留选项内的逗号和空格，非法或空数组不能保存', async () => {
    dishDetail = { id: 920001, flavors: [{ name: '做法', value: '["免葱, 少油","正常"]' }] }
    const editor = await openDish()
    const input = editor.get('.flavor-value input')
    for (const invalid of ['["免辣",]', '[]', '[""]']) {
      await input.setValue(invalid)
      await click('.action-btn.is-primary')
      expect(saves).toHaveLength(0)
    }
    const value = '["免葱, 少油","特辣"]'
    await input.setValue(value)
    await click('.action-btn.is-primary')
    expect(saves[0]?.body.flavors).toEqual([{ name: '做法', value }])
  })

  it('清空已有口味的输入框不等于删除，阻止保存并提示一次', async () => {
    dishDetail = { id: 920001, flavors: [{ ...spice }] }
    const editor = await openDish()
    const error = vi.spyOn(ElMessage, 'error')
    await editor.get('.flavor-name input').setValue('')
    await editor.get('.flavor-value input').setValue('')
    await click('.action-btn.is-primary')
    expect(saves).toHaveLength(0)
    expect(error).toHaveBeenCalledOnce()
  })

  it.each([
    { reason: '请求失败', detail: null },
    { reason: '缺少口味字段', detail: { id: 920001 } },
    { reason: '返回另一道菜', detail: { id: 920002, flavors: [garnish] } },
  ])('$reason时禁止保存，重试后只提交当前菜品', async ({ detail }) => {
    dishDetail = detail
    const editor = await openDish()
    expect(editor.get('.action-btn.is-primary').attributes('disabled')).toBeDefined()
    await click('.action-btn.is-primary')
    expect(saves).toHaveLength(0)
    dishDetail = { id: 920001, flavors: [{ ...spice }] }
    await click('.retry-detail')
    await click('.action-btn.is-primary')
    expect(saves).toMatchObject([{ method: 'put', url: '/admin/dish', body: { id: 920001, flavors: [spice] } }])
  })
})

describe('catalog real create/edit correction UX (#60/F4)', () => {
  for (const [kind, Editor] of [['dish', DishEditor], ['setmeal', SetmealEditor]] as const) {
    for (const editing of [false, true]) {
      it(`${kind} ${editing ? 'edit' : 'create'} displays backend rejection, retains values, and saves correction`, async () => {
        route.query = editing ? { id: '920001' } : {}
        const success = vi.spyOn(ElMessage, 'success')
        const error = vi.spyOn(ElMessage, 'error')
        wrapper = mount(Editor, { attachTo: document.body, global: { plugins: [ElementPlus] } }); await tick()
        await wrapper.get('.name-input input').setValue('待纠正目录')
        await wrapper.get('.price-input input').setValue('18.375')
        if (!editing) {
          await wrapper.get('.category-select .el-select__wrapper').trigger('click'); await tick()
          await click('.el-select-dropdown__item')
          if (kind === 'setmeal') {
            await click('.add-dish-btn')
            await click('.picker-list .el-table__body input[type=checkbox]')
            await click('.dish-picker-dialog .picker-btn.is-confirm')
            expect(wrapper.get('.summary-chip').text()).toContain('合成菜品')
          }
        }
        await wrapper.get('.action-btn.is-primary').trigger('click'); await tick()
        expect(saves).toHaveLength(1)
        expect(saves[0]).toMatchObject({ method: editing ? 'put' : 'post', url: `/admin/${kind}`,
          body: { name: '待纠正目录', price: 18.375, categoryId: kind === 'setmeal' ? 900002 : 900001 } })
        if (kind === 'setmeal') expect(saves[0]!.body.setmealDishes).toEqual([{ dishId: 910001, copies: editing ? 3 : 1 }])
        expect(error).toHaveBeenCalledExactlyOnceWith(message)
        expect(document.querySelectorAll('.el-message--error')).toHaveLength(1)
        expect(document.body.textContent).toContain(message)
        expect(success).not.toHaveBeenCalled(); expect(push).not.toHaveBeenCalled()
        expect(wrapper.get('.name-input input').element).toHaveProperty('value', '待纠正目录')
        expect(wrapper.get('.price-input input').element).toHaveProperty('value', '18.375')
        expect(wrapper.get('.action-btn.is-primary').attributes('disabled')).toBeUndefined()
        // A zero-price correction is legitimate and must reach the current backend.
        await wrapper.get('.price-input input').setValue('0'); rejected = false
        await wrapper.get('.action-btn.is-primary').trigger('click'); await tick()
        expect(saves).toHaveLength(2)
        expect(saves[1]!.body).toEqual({ ...saves[0]!.body, price: 0 })
        expect(success).toHaveBeenCalledExactlyOnceWith('保存成功')
        expect(push).toHaveBeenCalledExactlyOnceWith({ name: kind === 'dish' ? 'Dish' : 'Setmeal' })
      })
    }
  }
})
