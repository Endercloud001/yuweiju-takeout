import { onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import { ElMessage } from 'element-plus'
import { getOrderDetails } from '../../api/modules/order'
import type { OrderDetail } from '../../types/order'

export function useOrderDetail(orderId: Readonly<Ref<number | null>>) {
  const detail = shallowRef<OrderDetail | null>(null)
  const loading = ref(false)
  let request = 0

  function clear() {
    request++
    detail.value = null
    loading.value = false
  }

  async function reload() {
    clear()
    const id = orderId.value
    if (id === null) return
    if (!Number.isSafeInteger(id) || id <= 0) {
      ElMessage.error('订单ID无效')
      return
    }

    // 关闭后重新打开同一单，前一次请求也已失效。
    const current = request
    loading.value = true
    try {
      const { data } = await getOrderDetails(id)
      if (current !== request) return
      if (data?.id !== id) throw new Error('订单详情与所选订单不符')
      detail.value = data
    } catch (e) {
      if (current === request) ElMessage.error(e instanceof Error ? e.message : '获取详情失败')
    } finally {
      if (current === request) loading.value = false
    }
  }

  watch(orderId, reload, { immediate: true, flush: 'sync' })
  onBeforeUnmount(clear)
  return { detail, loading, reload }
}
