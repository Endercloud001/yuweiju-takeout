import { accepted, dependencies, failure } from './legacy.js';
import historicalImage from './historical-image.js';
import orderSummary from './order-summary.js';

const { store, api, uni, components } = dependencies();
const load = wx.__webpack_require_UNI_MP_PLUGIN__;

export default {
  mixins: [historicalImage, orderSummary],
  components: {
    uniNavBar: components.uniNavBar,
    ReachBottom: () => load.e('components/reach-bottom/reach-bottom').then(() => load(90))
  },
  data() {
    return {
      psersonUrl: '', nickName: '', gender: 0, phoneNumber: '', scrollH: 0,
      recentOrdersList: [], pageInfo: { page: 0, pageSize: 10, total: 0 },
      loadingText: '', loading: false, reordering: false, shown: false, disposed: false, requestVersion: 0
    };
  },
  onLoad() { return this.reload(); },
  onShow() {
    if (!this.shown) { this.shown = true; return; }
    return this.reload();
  },
  onReady() {
    uni.getSystemInfo({ success: res => {
      if (!this.disposed) this.scrollH = res.windowHeight - uni.upx2px(100);
    } });
  },
  onUnload() { this.disposed = true; },
  beforeDestroy() { this.disposed = true; },
  methods: {
    reload() {
      const info = store.state.baseUserInfo || uni.getStorageSync('baseUserInfo') || {};
      this.psersonUrl = info.avatarUrl || '../../static/btn_waiter_sel.png';
      this.nickName = info.nickName || '';
      this.gender = Number(info.gender || 0);
      this.phoneNumber = String(store.state.shopPhone || '').replace(/-/g, '');
      this.recentOrdersList = [];
      this.resetHistoricalImages();
      this.pageInfo.page = this.pageInfo.total = 0;
      return this.getList(1);
    },
    async getList(page) {
      const version = ++this.requestVersion;
      const token = store.state.token;
      this.loading = true;
      this.loadingText = '数据加载中...';
      try {
        const data = accepted(await api.getOrderPage({ page, pageSize: this.pageInfo.pageSize }));
        if (this.disposed || version !== this.requestVersion || token !== store.state.token) return;
        if (!Array.isArray(data && data.records)) throw new Error('订单列表读取失败');
        this.recentOrdersList = this.recentOrdersList.concat(data.records);
        this.pageInfo.page = page;
        this.pageInfo.total = data.total;
      } catch (error) {
        if (!this.disposed && version === this.requestVersion && token === store.state.token) failure(uni, error);
      } finally {
        if (!this.disposed && version === this.requestVersion) this.loading = false;
      }
    },
    lower() {
      if (this.loading || this.recentOrdersList.length >= this.pageInfo.total) return;
      return this.getList(this.pageInfo.page + 1);
    },
    async oneOrderFun(id) {
      if (this.reordering || this.disposed) return;
      this.reordering = true;
      const token = store.state.token;
      const current = () => !this.disposed && token === store.state.token;
      try {
        // 由后端在同一事务替换购物车。响应丢失时只读回，不再提交。
        accepted(await api.repetitionOrder(id));
        if (!current()) return;
        const pages = getCurrentPages();
        if (pages[pages.length - 1]?.route !== 'pages/my/my') return;
        const home = pages.findIndex(page => page.route === 'pages/index/index');
        if (home >= 0) uni.navigateBack({ delta: pages.length - 1 - home });
        else this.goBack();
      } catch (error) {
        if (!current()) return;
        if (error && error.code === 0) return failure(uni, error);
        try {
          const cart = accepted(await api.getShoppingCartList({}));
          if (current() && Array.isArray(cart)) store.commit('initdishListMut', cart);
        } catch { /* 保留原购物车，回到首页后重新读取。 */ }
        if (current()) uni.showToast({ title: '重买结果待确认，请核对购物车', icon: 'none' });
      } finally {
        if (!this.disposed) this.reordering = false;
      }
    },
    goAddress() {
      store.commit('setAddressBackUrl', '/pages/my/my');
      uni.redirectTo({ url: '/pages/address/address?form=my' });
    },
    goOrder() { uni.navigateTo({ url: '/pages/historyOrder/historyOrder' }); },
    goDetail(id) {
      store.commit('setAddressBackUrl', '/pages/my/my');
      uni.redirectTo({ url: '/pages/details/index?orderId=' + id });
    },
    goBack() { uni.redirectTo({ url: '/pages/index/index' }); }
  }
};
