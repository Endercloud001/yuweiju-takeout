import { dependencies, accepted } from './legacy.js';
import { countdown, remainingMs, statusText } from './payment-time.js';

const { store, api, uni } = dependencies();

export default {
  data() {
    return {
      orderId: null, orderDataInfo: {}, status: null, timeout: false, rocallTime: '',
      timer: null, checking: false, paying: false, hidden: false, requestVersion: 0
    };
  },
  computed: {
    busy() { return this.checking || this.paying; },
    canPay() { return this.status === 1 && !this.timeout; },
    statusLabel() {
      if (!this.status) return this.busy ? '正在查询订单状态' : '状态未确认';
      if (this.status === 2) return '已模拟支付，等待商户接单';
      return this.timeout ? '支付时间已到' : statusText(this.status);
    },
    buttonLabel() {
      if (this.paying) return '支付中';
      if (!this.status) return '重新查询';
      return this.canPay ? '确认支付' : '查看详情';
    }
  },
  onLoad(options) {
    const id = String(options && options.orderId);
    if (!/^[1-9]\d*$/.test(id)) return;
    this.orderId = id;
    const order = store.state.orderData;
    // 旧详情传来的订单没有 id，先按路由查询，避免用另一笔订单的号码支付。
    if (!order || String(order.id) !== id || !order.orderNumber || order.orderAmount == null) {
      return this.refreshStatus();
    }
    this.orderDataInfo = order;
    this.status = 1;
    return this.tick();
  },
  onShow() {
    if (!this.hidden) return;
    this.hidden = false;
    return this.refreshStatus();
  },
  onHide() { this.stop(true); },
  onUnload() { this.stop(); },
  beforeDestroy() { this.stop(); },
  methods: {
    clearTimer() {
      if (this.timer !== null) clearTimeout(this.timer);
      this.timer = null;
    },
    stop(keepPayment = false) {
      this.hidden = true;
      this.requestVersion++;
      this.checking = false;
      // 切到后台只停止查询。支付请求结束前，回到前台也不能再次提交。
      if (!keepPayment) this.paying = false;
      this.clearTimer();
    },
    tick() {
      this.clearTimer();
      if (this.hidden || !this.canPay) return;
      const left = remainingMs(this.orderDataInfo.orderTime);
      if (left <= 0) return this.refreshStatus();
      this.rocallTime = countdown(left);
      this.timer = setTimeout(this.tick, Math.min(left, 1000));
    },
    async refreshStatus() {
      if (!this.orderId || this.hidden || this.busy) return;
      this.clearTimer();
      this.checking = true;
      this.status = null;
      const version = ++this.requestVersion;
      const requestedAt = Date.now();
      try {
        const order = accepted(await api.getOrderDetail(this.orderId));
        if (version !== this.requestVersion) return;
        if (!order || String(order.id) !== this.orderId || !statusText(order.status) ||
            !order.number || order.amount == null) return;
        this.orderDataInfo = { orderNumber: order.number, orderAmount: order.amount, orderTime: order.orderTime };
        this.status = order.status;
        // 到期前发出的查询可能在到期后才返回，需要再核对一次。
        this.timeout = this.status === 1 && remainingMs(order.orderTime, requestedAt) <= 0;
      } catch {
        if (version === this.requestVersion) this.status = null;
      } finally {
        if (version === this.requestVersion) this.checking = false;
      }
      if (this.canPay) return this.tick();
    },
    recheckPayment() {
      if (!this.paying) return;
      this.paying = false;
      return this.refreshStatus();
    },
    async handleSave() {
      if (!this.orderId || this.busy || this.hidden) return;
      if (!this.status) return this.refreshStatus();
      if (!this.canPay) return uni.redirectTo({ url: '/pages/details/index?orderId=' + this.orderId });
      if (remainingMs(this.orderDataInfo.orderTime) <= 0) return this.refreshStatus();
      this.clearTimer();
      this.paying = true;
      const version = ++this.requestVersion;
      try {
        accepted(await api.paymentOrder({ orderNumber: this.orderDataInfo.orderNumber, payMethod: 1 }));
        if (version !== this.requestVersion) return this.recheckPayment();
        uni.redirectTo({
          url: '/pages/success/index?orderId=' + this.orderId,
          fail: this.recheckPayment
        });
      } catch (error) {
        if (!this.hidden) {
          const title = error && error.code === 0
            ? error.msg || error.message || '模拟支付被拒绝'
            : '正在核对支付结果';
          uni.showToast({ title, icon: 'none' });
        }
        // 只有原单仍待付且未到期，才重新开放确认按钮。
        return this.recheckPayment();
      }
    }
  }
};
