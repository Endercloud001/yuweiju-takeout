function cartChange(before, after) {
  // 按行配对，同一菜品的不同口味和重复行都要分别核对。
  const added = after.slice();
  const removed = before.filter(item => {
    const index = added.findIndex(next =>
      (item.dishId ?? null) === (next.dishId ?? null) && (item.setmealId ?? null) === (next.setmealId ?? null) &&
      (item.dishFlavor || '') === (next.dishFlavor || '') &&
      item.number === next.number && Number(item.amount) === Number(next.amount));
    if (index < 0) return true;
    added.splice(index, 1);
    return false;
  });
  if (!removed.length && !added.length) return '';
  const describe = items => items.map(item => {
    const kind = item.setmealId != null ? '套餐' : '菜品';
    const flavor = item.dishFlavor ? '（' + item.dishFlavor + '）' : '';
    return kind + '「' + (item.name || item.dishId || item.setmealId || '未命名') + '」' + flavor +
      ' ×' + item.number + ' 单价￥' + Number(item.amount).toFixed(2);
  }).join('、') || '无';
  return '购物车已更新，请重新确认。原有' + describe(removed) + '，现在' + describe(added);
}

// Recovered from checkout module 39. Dependencies deliberately stay in the old runtime.
export function createCheckout({ store, api, uni, tools, components }) {
  const commit = (name, value) => store.commit(name, value);
  const toast = error => uni.showToast({ title: error && (error.msg || error.data && error.data.msg) || '操作失败', icon: 'none' });
  return {
    components,
    data() {
      return {
        platform: 'ios', cartProblem: '', cartChange: '', pricingReady: false, orderDishPrice: 0, orderDishNumber: 0, showDisplay: false,
        psersonUrl: '../../static/btn_waiter_sel.png', nickName: '', gender: '0',
        phoneNumber: '', address: '', addressBookId: '', addressLabel: '', tagLabel: '',
        remark: '', arrivalTime: '', scrollH: 0, addressList: [], isHandlePy: false,
        tablewareData: '无需餐具', tableware: '', activeRadio: '无需餐具',
        baseData: ['无需餐具', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
        radioGroup: ['依据餐量提供', '无需餐具'], status: 0, num: 0
      };
    },
    computed: {
      orderListDataes() { return store.state.orderListData; },
      orderDataes() { return this.showDisplay ? this.orderListDataes : this.orderListDataes.slice(0, 3); }
    },
    created() {
      this.getAddressList();
    },
    async onLoad() {
      this.platform = uni.getSystemInfoSync().platform;
      const user = store.state.baseUserInfo || {};
      this.psersonUrl = user.avatarUrl;
      this.nickName = user.nickName;
      this.gender = user.gender;
      this.remark = store.state.remarkData;
      await this.refreshCart();
      const selected = store.state.addressData;
      if (selected && selected.detail) return this.applyAddress(selected);
      return this.getAddressBookDefault();
    },
    onReady() {
      uni.getSystemInfo({ success: res => { this.scrollH = res.windowHeight - uni.upx2px(100); } });
    },
    methods: {
      formatCartAmount(item) { return item.available === false || item.amount == null ? '--' : Number(item.amount).toFixed(2); },
      computOrderInfo() {
        let count = 0;
        let cents = 0;
        this.orderListDataes.forEach(item => {
          if (item.available === false || item.amount == null) throw { msg: '存在失效商品，请返回购物车逐项移除' };
          const price = String(item.amount);
          if (!Number.isInteger(item.number) || item.number <= 0 || !/^\d+(\.\d{1,2})?$/.test(price)) {
            throw { msg: '商品数量或金额无效' };
          }
          const parts = price.split('.');
          const unit = Number(parts[0]) * 100 + Number((parts[1] || '').padEnd(2, '0'));
          count += item.number;
          cents += unit * item.number;
          if (count > 2147483647 || !Number.isSafeInteger(cents) || cents > 9999999999) throw { msg: '订单金额超出范围' };
        });
        const total = count ? cents + count * 100 + 200 : 0;
        if (total > 9999999999) throw { msg: '订单金额超出范围' };
        this.orderDishNumber = count;
        if (this.status === 1) this.setTablewareCount(count);
        this.orderDishPrice = total / 100;
      },
      async refreshCart() {
        this.pricingReady = false;
        this.cartProblem = '';
        try {
          const res = await api.getShoppingCartList();
          if (res.code !== 1 || !Array.isArray(res.data)) throw res;
          commit('initdishListMut', res.data);
          this.computOrderInfo();
          if (!this.orderDishNumber) throw { msg: '购物车为空' };
          this.pricingReady = true;
          return true;
        } catch (error) {
          this.orderDishPrice = 0;
          this.orderDishNumber = 0;
          this.cartProblem = error && error.msg || '购物车读取失败，请重试';
          toast(error);
          return false;
        }
      },
      applyAddress(address) {
        this.address = [address.provinceName, address.cityName, address.districtName, address.detail].join('');
        this.phoneNumber = address.phone;
        this.nickName = address.consignee;
        this.gender = address.sex;
        this.addressBookId = address.id;
        this.addressLabel = tools.getLableVal(address.label);
        this.tagLabel = address.label;
        return this.getHarfAnOur(address.id);
      },
      async getAddressList() {
        try {
          const res = await api.queryAddressBookList();
          if (res.code === 1) this.addressList = res.data || [];
        } catch (error) { toast(error); }
      },
      async getAddressBookDefault() {
        try {
          const res = await api.getAddressBookDefault();
          if (res.code === 1 && res.data) return this.applyAddress(res.data);
        } catch (error) { toast(error); }
      },
      async getHarfAnOur(addressBookId) {
        this.arrivalTime = '计算中...';
        commit('setArrivalTime', this.arrivalTime);
        if (!addressBookId) return;
        try {
          const res = await api.getEstimatedDeliveryTime(addressBookId);
          this.arrivalTime = res.code === 1 && res.data ? res.data : res.msg || '超出配送范围';
        } catch (error) {
          this.arrivalTime = error && error.msg || '超出配送范围';
        }
        commit('setArrivalTime', this.arrivalTime);
      },
      goBack() { uni.redirectTo({ url: '/pages/index/index' }); },
      goAddress() {
        commit('setAddressBackUrl', '/pages/order/index');
        uni.redirectTo({ url: this.addressList.length ? '/pages/address/address' : '/pages/addOrEditAddress/addOrEditAddress' });
      },
      goRemark() {
        commit('setAddressBackUrl', '/pages/order/index');
        uni.redirectTo({ url: '/pages/remark/index' });
      },
      async payOrderHandle() {
        if (this.isHandlePy) return;
        if (!this.address) { toast({ msg: '请选择收货地址' }); return false; }
        this.isHandlePy = true;
        const displayed = this.orderListDataes;
        const ready = this.pricingReady;
        this.cartChange = '';
        try {
          if (!await this.refreshCart()) return;
          this.cartChange = ready ? cartChange(displayed, this.orderListDataes) : '购物车已恢复，请重新确认';
          if (this.cartChange) {
            this.showDisplay = true;
            toast({ msg: '购物车已更新，请确认后再次提交' });
            return;
          }
          const params = {
            payMethod: 1, addressBookId: this.addressBookId, remark: this.remark,
            estimatedDeliveryTime: null, deliveryStatus: 1,
            tablewareStatus: this.status, tablewareNumber: this.num,
            packAmount: this.orderDishNumber, amount: this.orderDishPrice
          };
          const res = await api.submitOrderSubmit(params);
          if (res.code !== 1) { toast(res); return; }
          this.orderDishPrice = Number(res.data.orderAmount);
          commit('setOrderData', res.data);
          commit('setRemark', '');
          if (res.data && res.data.estimatedDeliveryTime) {
            this.arrivalTime = res.data.estimatedDeliveryTime.substring(11, 16);
            commit('setArrivalTime', this.arrivalTime);
          }
          uni.redirectTo({ url: '/pages/pay/index?orderId=' + res.data.id });
        } catch (error) { toast(error); }
        finally { this.isHandlePy = false; }
      },
      openPopuos(type) { this.$refs.popup.open(type); },
      closePopup() { this.$refs.popup.close(); },
      change() {},
      touchstart() {},
      changeCont(value) { this.tableware = value; },
      handleRadio(event) { this.activeRadio = event.detail.value; },
      setTablewareCount(count) {
        this.num = count;
        this.tablewareData = this.status === 1 ? '依据餐量提供（' + count + '份）' : count ? count + '份' : '无需餐具';
      },
      handlePiker() {
        this.closePopup();
        const choice = this.tableware || this.activeRadio;
        this.status = choice === '依据餐量提供' ? 1 : 0;
        this.setTablewareCount(this.status ? this.orderDishNumber : Number(choice) || 0);
      }
    }
  };
}
