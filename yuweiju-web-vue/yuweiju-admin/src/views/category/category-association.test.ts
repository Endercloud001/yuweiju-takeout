import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import ElementPlus, { ElMessage } from 'element-plus'
import type { InternalAxiosRequestConfig } from 'axios'
import type { CategoryItem, CategoryType } from '../../types/category'
import CategoryEditor from './index.vue'

const adapter = vi.hoisted(() => vi.fn())
// 保留表格、弹窗、API 模块和业务错误处理，仅替换 HTTP 传输。
vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('axios')>()
  return {
    ...actual,
    default: { ...actual.default, create: (config: object) => actual.default.create({ ...config, adapter }) },
  }
})

let wrapper: ReturnType<typeof mount> | undefined
let records: CategoryItem[]
let refusal = ''
const writes: Array<{ method: string; payload: unknown }> = []

async function tick() {
  await flushPromises()
  await nextTick()
}

async function click(selector: string) {
  const node = [...document.querySelectorAll<HTMLElement>(selector)].find(
    (item) => !item.closest('[style*="display: none"]'),
  )
  if (!node) throw new Error('未找到可见按钮 ' + selector)
  node.click()
  await tick()
}

async function open(type: CategoryType) {
  records = [{ id: 610001, type, name: '有关联分类', sort: 2, status: 1 }]
  const error = vi.spyOn(ElMessage, 'error')
  const success = vi.spyOn(ElMessage, 'success')
  wrapper = mount(CategoryEditor, { attachTo: document.body, global: { plugins: [ElementPlus] } })
  await tick()
  return { page: wrapper, error, success }
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  refusal = ''
  writes.length = 0
  adapter.mockImplementation(async (config: InternalAxiosRequestConfig) => {
    const { method, url } = config
    let data: unknown
    if (method === 'get' && url === '/admin/category/page') {
      data = { code: 1, data: { total: records.length, records } }
    } else if (url === '/admin/category' && (method === 'put' || method === 'delete')) {
      if (method === 'put') {
        const payload = JSON.parse(config.data) as Pick<CategoryItem, 'id' | 'name' | 'type' | 'sort'>
        writes.push({ method, payload })
        if (!refusal) records = [{ ...records[0]!, ...payload }]
      } else {
        writes.push({ method, payload: config.params })
        if (!refusal) records = []
      }
      data = refusal
        ? { code: 0, success: false, msg: refusal, message: refusal, data: null }
        : { code: 1, data: null }
    } else throw new Error('意外的分类请求 ' + method + ' ' + url)
    return { data, status: 200, statusText: 'OK', headers: {}, config }
  })
})

afterEach(() => {
  wrapper?.unmount()
  ElMessage.closeAll()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

for (const type of [1, 2] as const) {
  it('#61 类型 ' + type + ' 修改名称和排序保留原类型，重名时保留输入供修正', async () => {
    const { page, error, success } = await open(type)
    await click('.el-table__body .text-action.is-primary')
    const inputs = page.findAll<HTMLInputElement>('.category-dialog input')
    expect(inputs).toHaveLength(2)
    await inputs[0]!.setValue('重复名称')
    await inputs[1]!.setValue('9')
    refusal = '分类名称已存在'
    await click('.category-dialog .stateful-btn.is-primary')
    const payload = { id: 610001, name: '重复名称', sort: 9, type }
    expect(writes).toEqual([{ method: 'put', payload }])
    expect(error).toHaveBeenCalledExactlyOnceWith(refusal)
    expect(success).not.toHaveBeenCalled()
    expect(inputs.map((input) => input.element.value)).toEqual(['重复名称', '9'])

    refusal = ''
    await inputs[0]!.setValue('合法名称')
    await click('.category-dialog .stateful-btn.is-primary')
    expect(writes).toHaveLength(2)
    expect(writes[1]).toEqual({ method: 'put', payload: { ...payload, name: '合法名称' } })
    expect(success).toHaveBeenCalledExactlyOnceWith('修改成功')
    expect(page.get('.el-table__body').text()).toContain('合法名称')
  })

  it.each(['菜品', '套餐'])('#61 类型 ' + type + ' 分类关联%s时展示拒绝，解除关联后可删除', async (kind) => {
    const { page, error, success } = await open(type)
    async function confirmDelete() {
      await click('.el-table__body .text-action.is-danger')
      await click('.el-message-box__btns .el-button--primary')
    }
    refusal = '当前分类下存在' + kind + '，无法删除'
    await confirmDelete()
    expect(writes).toEqual([{ method: 'delete', payload: { id: 610001 } }])
    expect(error).toHaveBeenCalledExactlyOnceWith(refusal)
    expect(page.text()).toContain('有关联分类')
    expect(success).not.toHaveBeenCalled()

    refusal = ''
    await confirmDelete()
    expect(writes).toHaveLength(2)
    expect(writes[1]).toEqual(writes[0])
    expect(success).toHaveBeenCalledExactlyOnceWith('删除成功')
    expect(page.text()).not.toContain('有关联分类')
  })
}
