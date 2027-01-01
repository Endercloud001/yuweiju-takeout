import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Statistics from './index.vue'
import { ApiError } from '../../api/http'
import type { AnalysisRun } from '../../api/modules/analysis'

const api = vi.hoisted(() => ({
  draw: vi.fn(),
  turnover: vi.fn(), users: vi.fn(), orders: vi.fn(), top10: vi.fn(),
  heat: vi.fn(), clusters: vi.fn(), offline: vi.fn(), train: vi.fn(),
  riskTrain: vi.fn(), replay: vi.fn(), models: vi.fn(),
  success: vi.fn(), warning: vi.fn(), error: vi.fn(),
}))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('echarts', () => ({
  init: () => ({ setOption: api.draw, clear: vi.fn(), on: vi.fn(), resize: vi.fn(), dispose: vi.fn() }),
}))
vi.mock('element-plus', () => ({ ElMessage: { success: api.success, warning: api.warning, error: api.error } }))
vi.mock('../../api/modules/analysis', () => ({
  runAnalysisTraining: api.train, getOfflineMetrics: api.offline,
  getHeatPredictionList: api.heat, getUserClusterList: api.clusters,
}))
vi.mock('../../api/modules/dashboard', () => ({
  getTurnoverStatistics: api.turnover, getUserStatistics: api.users,
  getOrdersStatistics: api.orders, getTop10: api.top10, exportReport: vi.fn(),
}))
vi.mock('../../api/modules/order', () => ({
  getOrderRiskModels: api.models, getOrderRiskReplay: api.replay, runOrderRiskTraining: api.riskTrain,
}))
vi.mock('../../api/modules/dish', () => ({ getDishById: vi.fn() }))

const reports = [api.turnover, api.users, api.orders, api.top10]
const analysis = [api.heat, api.clusters, api.offline]

beforeEach(() => {
  vi.resetAllMocks()
  for (const request of reports) request.mockResolvedValue({ data: null })
  api.heat.mockResolvedValue({ data: [] })
  api.clusters.mockResolvedValue({ data: [] })
  api.offline.mockResolvedValue({ data: { rmsePass: false, maePass: false, modelVersion: 'current-new-model' } })
  api.models.mockResolvedValue({ code: 1, data: [{ modelVersion: 'old-active', status: 'ACTIVE' }] })
  api.replay.mockResolvedValue({ code: 1, data: { replayStatus: 'MODEL_MISSING' } })
})

function mountStatistics() {
  return mount(Statistics, {
    global: {
      directives: { loading(el: HTMLElement, { value }) { el.dataset.loading = String(value) } },
      stubs: {
        ElTooltip: { template: '<span><slot /></span>' }, ElTag: { template: '<span><slot /></span>' },
        ElDialog: true, ElDatePicker: true, ElTable: true, ElTableColumn: true, ElSelect: true, ElOption: true,
      },
    },
  })
}

function orders(count: number) {
  return { data: {
    totalOrderCount: count, validOrderCount: count, orderCompletionRate: 1,
    dateList: [], orderCountList: [], validOrderCountList: [],
  } }
}

function heat(dishName: string) {
  return { data: [{ dishId: 1, dishName, modelVersion: 'heat-v1', heatScore: 80 }] }
}

function pending(request: typeof api.orders) {
  let resolve!: (response: unknown) => void
  let reject!: (error: Error) => void
  request.mockReturnValueOnce(new Promise((ok, fail) => {
    resolve = ok
    reject = fail
  }))
  return { resolve, reject }
}

describe('经营统计和分析独立刷新', () => {
  let wrapper: ReturnType<typeof mountStatistics>
  const page = () => ({
    orders: wrapper.findAll('.order-metrics .metric-value').at(-1)?.text(),
    heat: wrapper.findAll('.heat-name')[0]?.text(),
    reportError: wrapper.find('.statistics-error').exists(),
    analysisError: wrapper.find('.analysis-error').exists(),
    loading: ['.statistics-grid', '.analysis-grid'].map((grid) => wrapper.get(grid).attributes('data-loading')),
  })

  async function select(range: 'week' | 'yesterday' | 'month') {
    await wrapper.get(`input[value="${range}"]`).setValue()
    await flushPromises()
  }

  async function refresh(button: string, group: typeof reports) {
    vi.clearAllMocks()
    await wrapper.get(button).trigger('click')
    await flushPromises()
    const requests = [...reports, ...analysis]
    expect(requests.map((call) => call.mock.calls.length)).toEqual(requests.map((call) => group.includes(call) ? 1 : 0))
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 31, 12))
    api.orders.mockResolvedValue(orders(30))
    api.heat.mockResolvedValue(heat('月榜'))
    wrapper = mountStatistics()
    await flushPromises()
    expect(page()).toMatchObject({ orders: '30', heat: '月榜' })
  })

  afterEach(() => {
    wrapper.unmount()
    vi.useRealTimers()
  })

  it('昨日只有一天数据时，营业额、用户和订单图都有可见的数据点', async () => {
    const dateList = '2026-12-30'
    api.turnover.mockResolvedValueOnce({ data: { dateList, turnoverList: '21' } })
    api.users.mockResolvedValueOnce({ data: { dateList, totalUserList: '3', newUserList: '1' } })
    api.orders.mockResolvedValueOnce({ data: { ...orders(2).data, dateList, orderCountList: '2', validOrderCountList: '1' } })
    api.draw.mockClear()
    await select('yesterday')
    const lines = api.draw.mock.calls.flatMap(([option]) => option.series)
      .filter((series) => series.type === 'line')
    expect(lines).toHaveLength(5)
    for (const line of lines) expect(line.symbol).toBe('circle')
  })

  it('昨日 2 单先显示，热度失败清空旧分析，重试只读分析', async () => {
    api.orders.mockResolvedValueOnce(orders(2))
    const prediction = pending(api.heat)
    await select('yesterday')
    expect(wrapper.get('.date-range').text()).toContain('2026-12-30 至 2026-12-30')
    expect(api.orders).toHaveBeenLastCalledWith({ begin: '2026-12-30', end: '2026-12-30' })
    expect.soft(page()).toMatchObject({ orders: '2', heat: undefined, loading: ['false', 'true'] })
    prediction.reject(new Error('热度读取失败'))
    await flushPromises()
    expect(page()).toEqual({
      orders: '2', heat: undefined, reportError: false, analysisError: true, loading: ['false', 'false'],
    })
    expect(wrapper.get('.analysis-grid').text()).not.toContain('current-new-model')
    api.heat.mockResolvedValueOnce(heat('昨日榜'))
    await refresh('.analysis-error button', analysis)
    expect(page()).toMatchObject({ orders: '2', heat: '昨日榜', analysisError: false })
  })

  it('经营失败仍显示昨日分析，重试只读经营', async () => {
    const report = pending(api.orders)
    api.heat.mockResolvedValueOnce(heat('昨日榜'))
    await select('yesterday')
    expect.soft(page()).toMatchObject({ orders: undefined, heat: '昨日榜', loading: ['true', 'false'] })
    report.reject(new Error('订单读取失败'))
    await flushPromises()
    expect(page()).toEqual({
      orders: undefined, heat: '昨日榜', reportError: true, analysisError: false, loading: ['false', 'false'],
    })
    api.orders.mockResolvedValueOnce(orders(2))
    await refresh('.statistics-error button', reports)
    expect(page()).toMatchObject({ orders: '2', heat: '昨日榜', reportError: false })
  })

  it.each([
    ['成功', '先'], ['失败', '先'], ['成功', '后'], ['失败', '后'],
  ])('近 7 日请求%s且比昨日%s返回，不能改动昨日的加载、数据和错误', async (result, timing) => {
    const oldReport = pending(api.orders)
    const oldPrediction = pending(api.heat)
    await select('week')
    const report = pending(api.orders)
    const prediction = pending(api.heat)
    await select('yesterday')
    async function finishWeek() {
      if (result === '成功') {
        oldReport.resolve(orders(28))
        oldPrediction.resolve(heat('周榜'))
      } else {
        oldReport.reject(new Error('旧订单失败'))
        oldPrediction.reject(new Error('旧热度失败'))
      }
      await flushPromises()
    }
    if (timing === '先') {
      await finishWeek()
      expect.soft(page()).toEqual({
        orders: undefined, heat: undefined, reportError: false, analysisError: false, loading: ['true', 'true'],
      })
    }
    report.resolve(orders(2))
    prediction.resolve(heat('昨日榜'))
    await flushPromises()
    expect(page()).toMatchObject({ orders: '2', heat: '昨日榜' })
    if (timing === '后') await finishWeek()
    expect.soft(api.error).not.toHaveBeenCalled()
    expect(page()).toEqual({
      orders: '2', heat: '昨日榜', reportError: false, analysisError: false, loading: ['false', 'false'],
    })
  })

  it('空结果清空旧数据，切回近 30 日可恢复', async () => {
    api.orders.mockResolvedValueOnce({ data: null })
    api.heat.mockResolvedValueOnce({ data: [] })
    await select('yesterday')
    expect(wrapper.get('.statistics-grid').text()).toContain('暂无订单统计')
    expect(wrapper.get('.analysis-grid').text()).toContain('暂无热度预测结果')
    expect(page()).toEqual({
      orders: undefined, heat: undefined, reportError: false, analysisError: false, loading: ['false', 'false'],
    })
    await select('month')
    expect(page()).toMatchObject({ orders: '30', heat: '月榜' })
  })

  it('手动重训完成只刷新三个分析接口', async () => {
    api.train.mockResolvedValueOnce({ code: 1, data: { status: 'COMPLETE', stages: [] } })
    api.heat.mockResolvedValueOnce(heat('重训榜'))
    await refresh('.console-card button', analysis)
    expect(api.train).toHaveBeenCalledOnce()
    expect(page()).toMatchObject({ orders: '30', heat: '重训榜' })
  })
})

describe('statistics route training result integration', () => {
  for (const status of ['COMPLETE', 'SKIPPED', 'PARTIAL', 'FAILED'] as const) {
    it(`renders ${status} from the actual button/API flow without converting code1 to effect success`, async () => {
      const run: AnalysisRun = { message: status, snapshotDate: '2026-06-02', status, executed: status !== 'SKIPPED', executionMode: 'SYNCHRONOUS', heatModelTrained: status === 'COMPLETE',
        stages: [{ stage: 'heatTraining', status, reason: status === 'SKIPPED' ? 'NO_USER_SNAPSHOTS' : status === 'FAILED' ? 'DEPENDENCY_FAILURE' : null,
          windowStart: '2026-03-04', windowEnd: '2026-05-26', outputs: { modelVersion: 'current-new-model', trainSampleCount: 300 } }] }
      if (status === 'SKIPPED' || status === 'FAILED') api.train.mockRejectedValue(new ApiError(status, { code: 0, msg: status, data: run }))
      else api.train.mockResolvedValue({ code: 1, data: run })
      const wrapper = mountStatistics()
      await flushPromises()
      await wrapper.get('.console-card button').trigger('click')
      await flushPromises()
      expect(api.train).toHaveBeenCalledOnce()
      const text = wrapper.get('.analysis-status').text()
      expect(text).toContain('current-new-model')
      expect(text).toContain('训练样本数：300')
      expect(text).toContain('2026-03-04 ~ 2026-05-26')
      expect(text).toContain('阈值未通过')
      if (status === 'SKIPPED') expect(text).toContain('无用户快照')
      if (status === 'FAILED') expect(text).toContain('依赖或持久化失败')
      expect(api.success).toHaveBeenCalledTimes(status === 'COMPLETE' ? 1 : 0)
      wrapper.unmount()
    })
  }
})

describe('risk training on actual statistics route', () => {
  for (const [status, label] of [
    ['TRAINED', '本次已训练新模型并激活'], ['SKIPPED', '本次训练已跳过'],
    ['FAILED', '本次训练失败'], ['PARTIAL', '本次执行部分完成'],
    ['REJECTED', '未通过激活评估'], [undefined, '尚未确认本次训练结果'],
  ] as const) {
    it(`code1 with ${status} and old ACTIVE cannot imply new success`, async () => {
      api.riskTrain.mockResolvedValue({ code: 1, data: { status, activated: status === 'TRAINED',
        reason: status === 'SKIPPED' ? 'insufficient_positive_labels' : '',
        modelVersion: 'this-run', trainSamples: 180, holdoutSamples: 60, fileSaved: status === 'TRAINED', metadataSaved: status === 'TRAINED' } })
      const wrapper = mountStatistics()
      await flushPromises()
      await wrapper.get('.risk-model-card button').trigger('click')
      await flushPromises()
      expect(api.riskTrain).toHaveBeenCalledOnce()
      expect(wrapper.get('.risk-training-result').text()).toContain(label)
      expect(wrapper.get('.risk-training-result').text()).toContain('this-run')
      expect(wrapper.get('.risk-training-result').text()).toContain('180 / 60')
      expect(wrapper.get('.risk-replay-status').text()).toContain('模型不存在')
      expect(api.success).toHaveBeenCalledTimes(status === 'TRAINED' ? 1 : 0)
      wrapper.unmount()
    })
  }
})
