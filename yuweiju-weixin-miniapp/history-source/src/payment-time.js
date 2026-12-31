// 下单和查单接口都按北京时间返回 yyyy-MM-dd HH:mm:ss。
export function remainingMs(orderTime, now = Date.now()) {
  if (typeof orderTime !== 'string') return 0;
  const placed = Date.parse(orderTime.replace(' ', 'T') + '+08:00');
  return Number.isFinite(placed) ? placed + 15 * 60 * 1000 - now : 0;
}

export function countdown(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
}

export function statusText(status) {
  return {
    1: '等待支付', 2: '等待商户接单', 3: '商家已接单',
    4: '订单派送中', 5: '订单已完成', 6: '订单已取消'
  }[status] || '';
}
