import { dependencies, accepted, failure, reminderText } from './legacy.js';
import { countdown, remainingMs, statusText } from './payment-time.js';
import historicalImage from './historical-image.js';
const { store, api, uni, tools, components } = dependencies();
const emptyOrder = () => ({ orderDetailList: [] });
export default {
  mixins: [historicalImage],
  components: { uniNavBar: components.uniNavBar, uniPopup: components.uniPopup },
  data() {
    return { showDisplay: false, rocallTime: '', textTip: '', showConfirm: false,
      orderDetailsData: emptyOrder(), timeout: false, orderId: null, times: null,
      requestVersion: 0, disposed: false, shown: false, loading: false, loaded: false, hidden: false };
  },
  computed: {
    orderListDataes() { return this.orderDetailsData.orderDetailList; },
    phone() { return String(store.state.shopPhone || '').trim(); },
    orderDataes() { return this.showDisplay ? this.orderListDataes : this.orderListDataes.slice(0, 2); }
  },
  onLoad(options) { this.disposed = false; return this.getBaseData(options && options.orderId); },
  onShow() { this.hidden = false; if (!this.shown) { this.shown = true; return; } if (this.orderId !== null) return this.getBaseData(this.orderId); },
  onHide() { this.hidden = true; this.clearTimer(); },
  onUnload() { this.dispose(); },
  beforeDestroy() { this.dispose(); },
  methods: {
    clearTimer() { if (this.times !== null) clearTimeout(this.times); this.times = null; },
    dispose() { this.disposed = true; this.requestVersion++; this.clearTimer(); if (this.loading) uni.hideLoading(); this.loading = false; },
    clearDetails() {
      this.resetHistoricalImages();
      this.clearTimer(); this.orderDetailsData = emptyOrder(); this.loaded = false;
      this.showDisplay = false; this.timeout = false; this.rocallTime = '';
      store.commit('initdishListMut', []);
    },
    async getBaseData(id) {
      if (this.disposed) return;
      const version = ++this.requestVersion;
      this.clearDetails();
      this.orderId = id === undefined || id === null ? null : id;
      if (!/^\d+$/.test(String(id)) || Number(id) <= 0) {
        this.loading = false; uni.hideLoading(); failure(uni, new Error('订单不存在')); return;
      }
      this.loading = true; uni.showLoading({ title: '加载中', mask: true });
      const requestedAt = Date.now();
      try {
        const data = accepted(await api.getOrderDetail(id));
        if (this.disposed || version !== this.requestVersion) return;
        if (!data || data.id === undefined || String(data.id) !== String(id) || !Array.isArray(data.orderDetailList)) throw new Error('订单不存在');
        this.orderDetailsData = data; this.loaded = true;
        store.commit('initdishListMut', data.orderDetailList);
        if (data.status === 1) {
          // 到期后发起的查询就是这次核对。若仍未付款，等待顾客操作。
          this.timeout = remainingMs(data.orderTime, requestedAt) <= 0;
          if (!this.timeout) this.runTimeBack(data.orderTime);
        }
      } catch (error) {
        if (!this.disposed && version === this.requestVersion) { this.clearDetails(); failure(uni, error); }
      } finally { if (!this.disposed && version === this.requestVersion) { this.loading = false; uni.hideLoading(); } }
    },
    async handleReminder(type, id) {
      try {
        accepted(await api.reminderOrder(id)); if (this.disposed) return;
        this.showConfirm = true; this.textTip = reminderText; this.$refs.commonPopup.open(type); this.orderId = id;
      } catch (error) { if (!this.disposed) failure(uni, error); }
    },
    async cancel(type, obj) {
      try {
        accepted(await api.cancelOrder(obj.id)); if (this.disposed) return;
        this.clearTimer(); this.showConfirm = true;
        this.textTip = '您的订单已取消！'; this.$refs.commonPopup.open(type); this.orderId = obj.id;
      } catch (error) { if (!this.disposed) failure(uni, error); }
    },
    handleCancel(type, obj) {
      if (obj.status === 1 || obj.status === 2) return this.cancel(type, obj);
      this.showConfirm = false;
      this.textTip = '商家已接单，如需取消，请联系商家。';
      this.$refs.commonPopup.open(type);
    },
    async oneMoreOrder(id) {
      try {
        accepted(await api.repetitionOrder(id)); if (this.disposed) return;
        uni.redirectTo({ url: '/pages/index/index' });
      } catch (error) { if (!this.disposed) failure(uni, error); }
    },
    statusWord(status) {
      return status === 1 && this.timeout ? '支付时间已到' : statusText(status);
    },
    runTimeBack(time) {
      this.clearTimer();
      if (this.disposed || this.hidden || this.orderDetailsData.status !== 1 || this.timeout) return;
      const remaining = remainingMs(time);
      if (remaining <= 0) return this.getBaseData(this.orderDetailsData.id);
      this.rocallTime = countdown(remaining);
      this.times = setTimeout(() => this.runTimeBack(time), Math.min(remaining, 1000));
    },
    goBack() { uni.redirectTo({ url: '/pages/historyOrder/historyOrder' }); },
    showAfterSale(type) {
      this.showConfirm = false;
      this.textTip = '本单使用模拟支付，没有真实扣款。如需售后，请联系商家。';
      this.$refs.commonPopup.open(type);
    },
    handlePhone(type) {
      this.$refs.commonPopup.close();
      if (this.phone) this.$refs.phone.open(type);
      else uni.navigateTo({ url: '/pages/customer-service/index' });
    },
    closePopup(type) { this.$refs.phone.close(type); },
    closePopupInfo(type) { this.$refs.commonPopup.close(type); return this.getBaseData(this.orderId); },
    handlePay(id) {
      const order = this.orderDetailsData;
      if (!this.loaded || order.id !== id || order.status !== 1 || this.timeout) return;
      if (remainingMs(order.orderTime) <= 0) return this.getBaseData(id);
      store.commit('setOrderData', { id, orderNumber: order.number, orderAmount: order.amount, orderTime: order.orderTime });
      uni.redirectTo({ url: '/pages/pay/index?orderId=' + id });
    },
    change() {},
    call() {
      if (this.phone) return tools.call(this.phone);
      this.closePopup();
      this.handlePhone();
    }
  }
};
