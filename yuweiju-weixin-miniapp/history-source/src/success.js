import { accepted, dependencies } from './legacy.js';
import { statusText } from './payment-time.js';

const { api, uni } = dependencies();

export default {
  data() {
    return {
      orderId: null, status: null, arrivalTime: '',
      loading: false, hidden: false, requestVersion: 0
    };
  },
  computed: {
    paid() { return this.status >= 2 && this.status <= 5; },
    title() {
      if (this.loading) return '正在查询支付结果';
      if (!this.orderId) return '订单不存在';
      if (this.paid) return '已模拟支付';
      return statusText(this.status) || '状态未确认';
    },
    progress() { return this.paid ? statusText(this.status) : ''; }
  },
  onLoad(options) {
    const id = String(options && options.orderId);
    if (!/^[1-9]\d*$/.test(id)) return;
    this.orderId = id;
    return this.reload();
  },
  onShow() {
    if (!this.hidden) return;
    this.hidden = false;
    return this.reload();
  },
  onHide() { this.stop(); },
  onUnload() { this.stop(); },
  beforeDestroy() { this.stop(); },
  methods: {
    stop() {
      this.hidden = true;
      this.requestVersion++;
      this.loading = false;
    },
    async reload() {
      if (!this.orderId || this.hidden || this.loading) return;
      this.loading = true;
      this.status = null;
      this.arrivalTime = '';
      const version = ++this.requestVersion;
      try {
        // 支付重试也会返回成功，履约状态和预估时间以这笔订单为准。
        const order = accepted(await api.getOrderDetail(this.orderId));
        if (version !== this.requestVersion || !order || String(order.id) !== this.orderId) return;
        if (!Number.isInteger(order.status) || !statusText(order.status)) return;
        this.status = order.status;
        if (this.paid && this.status !== 5 && typeof order.estimatedDeliveryTime === 'string') {
          const match = order.estimatedDeliveryTime.match(/^\d{4}-\d{2}-\d{2} (\d{2}:\d{2}):\d{2}$/);
          if (match) this.arrivalTime = match[1];
        }
      } catch {
        if (version === this.requestVersion) this.status = null;
      } finally {
        if (version === this.requestVersion) this.loading = false;
      }
    },
    goIndex() { uni.navigateTo({ url: '/pages/index/index?status=不验证' }); },
    goOrder() {
      if (this.orderId) uni.navigateTo({ url: '/pages/details/index?orderId=' + this.orderId });
    }
  }
};
