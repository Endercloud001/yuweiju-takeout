// Keep the shared catalog, flavor picker and navigation in legacy module 20.
export function createHome(load) {
  const legacy = load(20).default;
  const store = load(12).default;
  const api = load(24);
  const uni = load(1).default;
  const loginExpired = error => error && error.code === 0 && ['未登录', '登录已失效'].includes(error.msg);
  const toast = error => uni.showToast({ title: error && (error.msg || error.message) || '购物车读取失败，请重试', icon: 'none' });
  const invalid = item => item.available === false || item.amount == null || !Number.isFinite(Number(item.amount)) || Number(item.amount) < 0 || !Number.isInteger(item.number) || item.number <= 0;
  const cartItem = (item, form, flavors = []) => {
    if (form === '购物车') {
      const id = item.dishId != null ? { dishId: item.dishId } : { setmealId: item.setmealId };
      return { ...id, dishFlavor: item.dishFlavor || '' };
    }
    return item.type === 2 ? { setmealId: item.id } : { dishId: item.id, dishFlavor: flavors.join(',') || null };
  };
  return {
    ...legacy,
    data() {
      return {
        ...legacy.data.call(this), cartReady: false, cartBusy: false, cartRead: 0, cartWrite: 0,
        loginRequired: !store.state.token, signingIn: false, shopLoading: false, shopRead: 0
      };
    },
    onShow() { this.getShopInfo(); },
    onUnload() { this.shopRead++; this.cartRead++; this.cartWrite++; this.signingIn = false; },
    computed: {
      ...legacy.computed,
      cartInvalid() { return this.orderListDataes.some(invalid); }
    },
    methods: {
      ...legacy.methods,
      handlePhone(type) {
        if (this.phoneData?.trim()) return legacy.methods.handlePhone.call(this, type);
        if (!this.token()) return toast({ msg: '请先登录后联系商家' });
        uni.navigateTo({ url: '/pages/customer-service/index' });
      },
      getData() {
        // The original onLoad calls this before onShow and before login.
        this.selectHeight = wx.getMenuButtonBoundingClientRect().height;
      },
      clearCustomer() {
        // 结算优先使用 Vuex 已选地址，登录失效时要和旧顾客的购物车一起清除。
        if (this.token()) this.setToken('');
        this.loginRequired = true;
        this.setBaseUserInfo('');
        store.commit('setAddress', {});
        store.commit('setAddressBackUrl', '');
        store.commit('setRemark', '');
        store.commit('setOrderData', {});
        store.commit('setArrivalTime', '');
        this.initdishListMut([]);
        this.cartRead++;
        this.cartWrite++;
        this.cartReady = this.cartBusy = false;
        this.orderDishNumber = this.orderDishPrice = 0;
        this.openOrderCartList = this.openDetailPop = this.openMoreNormPop = false;
        this.dishListItems = [];
        this.flavorDataes = [];
        this.shopAddress = this.shopAddressDisplay = '';
      },
      async signIn() {
        if (this.signingIn || !this.loginRequired) return;
        this.signingIn = true;
        try {
          const profile = await new Promise((success, fail) => wx.getUserProfile({ desc: '登录点餐', success, fail }));
          const { code } = await new Promise((success, fail) => wx.login({ success, fail }));
          if (!code) throw new Error('微信登录失败，请重试');
          const res = await api.userLogin({ code });
          if (!this.signingIn || this.token()) return;
          if (res.code !== 1 || !res.data || !res.data.token) throw new Error('登录失败，请重试');
          this.setBaseUserInfo(profile.userInfo);
          this.setToken(res.data.token);
          await this.getShopInfo();
        } catch (error) {
          toast({ msg: error.msg || error.message || '尚未登录，点击重试' });
        } finally { this.signingIn = false; }
      },
      async getShopInfo() {
        const read = ++this.shopRead;
        const token = this.token();
        this.loginRequired = !token;
        this.shopLoading = true;
        this.shopStatus = null;
        this.setShopStatus(null);
        let status;
        if (!token) this.clearCustomer();
        if (token) {
          try {
            const { data } = await api.getShopInfo();
            if (read !== this.shopRead || token !== this.token()) return;
            status = data && data.status;
            this.shopAddress = data && data.address || '';
            this.shopAddressDisplay = this.shopAddress.length > 20 ? this.shopAddress.slice(0, 20) + '...' : this.shopAddress;
          } catch (error) {
            if (read !== this.shopRead || token !== this.token()) return;
            // Module 24 exposes only the API body. A network error keeps the login.
            if (loginExpired(error)) this.clearCustomer();
          }
          if (!this.loginRequired) this.init();
        }
        if (status !== 0 && status !== 1) {
          try { status = (await api.getShopStatus()).data; }
          catch { status = null; }
        }
        if (read !== this.shopRead) return;
        this.shopStatus = status === 0 || status === 1 ? status : null;
        this.setShopStatus(this.shopStatus);
        this.shopLoading = false;
      },
      computOrderInfo() {
        this.orderDishNumber = this.orderListDataes.reduce((sum, item) => sum + (Number(item.number) || 0), 0);
        this.orderDishPrice = this.cartInvalid ? null : this.orderListDataes.reduce((sum, item) => sum + Math.round(Number(item.amount) * 100) * item.number, 0) / 100;
      },
      async getTableOrderDishListes() {
        const token = this.token();
        const read = ++this.cartRead;
        const current = () => read === this.cartRead && token === this.token();
        this.cartReady = false;
        if (!token) return false;
        try {
          const res = await api.getShoppingCartList({});
          if (!current()) return false;
          if (res.code !== 1 || !Array.isArray(res.data)) throw res;
          store.commit('initdishListMut', res.data);
          this.computOrderInfo();
          if (this.openDetailPop) {
            const item = this.dishDetailes;
            const key = item.type === 2 ? 'setmealId' : 'dishId';
            item.dishNumber = res.data.find(row => row[key] === item.id)?.number || 0;
          }
          this.cartReady = true;
          return true;
        } catch (error) {
          if (!current()) return false;
          if (loginExpired(error)) this.clearCustomer();
          toast(error);
          return false;
        }
      },
      async goOrder() {
        if (this.cartBusy) return;
        if (!await this.getTableOrderDishListes()) return;
        if (this.cartInvalid) { this.openOrderCartList = true; toast({ msg: '请先移除失效商品后结算' }); return; }
        if (!this.orderDishNumber) { toast({ msg: '购物车为空' }); return; }
        uni.navigateTo({ url: '/pages/order/index' });
      },
      async writeCart(change, params) {
        const token = this.token();
        if (!token || this.cartBusy) return;
        // 旧版写入会吞掉登录失效。写完只读本次登录的购物车，丢响应也不重发。
        const write = ++this.cartWrite;
        const current = () => write === this.cartWrite && token === this.token();
        this.cartRead++;
        this.cartBusy = true;
        try {
          const res = await change(params).catch(error => error);
          if (!current()) return;
          if (res?.code === 0) {
            if (loginExpired(res)) this.clearCustomer();
            toast(res);
            return;
          }
          if (res?.code === 1 && change === api.delShoppingCart) this.openOrderCartList = false;
          if (!await this.getTableOrderDishListes() || !current()) return;
          if (res?.code !== 1) toast({ msg: '操作结果待确认，请核对购物车' });
          if (this.rightIdAndType.id) this.getDishListDataes(this.rightIdAndType, this.typeIndex);
        } finally {
          if (current()) this.cartBusy = false;
        }
      },
      redDishAction(item, form) {
        return this.writeCart(api.newShoppingCartSub, cartItem(item, form));
      },
      addDishAction(item, form) {
        if (this.cartBusy) return;
        if (form === '购物车' && invalid(item)) { toast({ msg: item.unavailableReason || '商品不可购买，请移除' }); return; }
        if (this.openMoreNormPop && !this.flavorDataes.length) { toast({ msg: '请选择规格' }); return; }
        const params = cartItem(item, form, this.flavorDataes);
        if (this.openMoreNormPop) this.closeMoreNorm();
        return this.writeCart(api.newAddShoppingCartAdd, params);
      },
      clearCardOrder() {
        if (this.cartBusy) return;
        if (!this.cartReady || this.cartInvalid) { toast({ msg: '请逐项移除失效商品' }); return; }
        return this.writeCart(api.delShoppingCart);
      }
    }
  };
}
