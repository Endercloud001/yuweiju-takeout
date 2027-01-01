// Generated from checkout-source/src/Checkout.vue. Run npm run build in checkout-source.
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var __async = (__this, __arguments, generator) => {
  return new Promise((resolve, reject) => {
    var fulfilled = (value) => {
      try {
        step(generator.next(value));
      } catch (e) {
        reject(e);
      }
    };
    var rejected = (value) => {
      try {
        step(generator.throw(value));
      } catch (e) {
        reject(e);
      }
    };
    var step = (x) => x.done ? resolve(x.value) : Promise.resolve(x.value).then(fulfilled, rejected);
    step((generator = generator.apply(__this, __arguments)).next());
  });
};

// src/Checkout.vue
var Checkout_exports = {};
__export(Checkout_exports, {
  default: () => Checkout_default
});
module.exports = __toCommonJS(Checkout_exports);

// src/checkout.js
function cartChange(before, after) {
  const added = after.slice();
  const removed = before.filter((item) => {
    const index = added.findIndex((next) => {
      var _a, _b, _c, _d;
      return ((_a = item.dishId) != null ? _a : null) === ((_b = next.dishId) != null ? _b : null) && ((_c = item.setmealId) != null ? _c : null) === ((_d = next.setmealId) != null ? _d : null) && (item.dishFlavor || "") === (next.dishFlavor || "") && item.number === next.number && Number(item.amount) === Number(next.amount);
    });
    if (index < 0) return true;
    added.splice(index, 1);
    return false;
  });
  if (!removed.length && !added.length) return "";
  const describe = (items) => items.map((item) => {
    const kind = item.setmealId != null ? "\u5957\u9910" : "\u83DC\u54C1";
    const flavor = item.dishFlavor ? "\uFF08" + item.dishFlavor + "\uFF09" : "";
    return kind + "\u300C" + (item.name || item.dishId || item.setmealId || "\u672A\u547D\u540D") + "\u300D" + flavor + " \xD7" + item.number + " \u5355\u4EF7\uFFE5" + Number(item.amount).toFixed(2);
  }).join("\u3001") || "\u65E0";
  return "\u8D2D\u7269\u8F66\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u91CD\u65B0\u786E\u8BA4\u3002\u539F\u6709" + describe(removed) + "\uFF0C\u73B0\u5728" + describe(added);
}
function createCheckout({ store, api, uni, tools, components }) {
  const commit = (name, value) => store.commit(name, value);
  const toast = (error) => uni.showToast({ title: error && (error.msg || error.data && error.data.msg) || "\u64CD\u4F5C\u5931\u8D25", icon: "none" });
  return {
    components,
    data() {
      return {
        platform: "ios",
        cartProblem: "",
        cartChange: "",
        pricingReady: false,
        orderDishPrice: 0,
        orderDishNumber: 0,
        showDisplay: false,
        psersonUrl: "../../static/btn_waiter_sel.png",
        nickName: "",
        gender: "0",
        phoneNumber: "",
        address: "",
        addressBookId: "",
        addressLabel: "",
        tagLabel: "",
        remark: "",
        arrivalTime: "",
        scrollH: 0,
        addressList: [],
        isHandlePy: false,
        tablewareData: "\u65E0\u9700\u9910\u5177",
        tableware: "",
        activeRadio: "\u65E0\u9700\u9910\u5177",
        baseData: ["\u65E0\u9700\u9910\u5177", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
        radioGroup: ["\u4F9D\u636E\u9910\u91CF\u63D0\u4F9B", "\u65E0\u9700\u9910\u5177"],
        status: 0,
        num: 0
      };
    },
    computed: {
      orderListDataes() {
        return store.state.orderListData;
      },
      orderDataes() {
        return this.showDisplay ? this.orderListDataes : this.orderListDataes.slice(0, 3);
      }
    },
    created() {
      this.getAddressList();
    },
    onLoad() {
      return __async(this, null, function* () {
        this.platform = uni.getSystemInfoSync().platform;
        const user = store.state.baseUserInfo || {};
        this.psersonUrl = user.avatarUrl;
        this.nickName = user.nickName;
        this.gender = user.gender;
        this.remark = store.state.remarkData;
        yield this.refreshCart();
        const selected = store.state.addressData;
        if (selected && selected.detail) return this.applyAddress(selected);
        return this.getAddressBookDefault();
      });
    },
    onReady() {
      uni.getSystemInfo({ success: (res) => {
        this.scrollH = res.windowHeight - uni.upx2px(100);
      } });
    },
    methods: {
      formatCartAmount(item) {
        return item.available === false || item.amount == null ? "--" : Number(item.amount).toFixed(2);
      },
      computOrderInfo() {
        let count = 0;
        let cents = 0;
        this.orderListDataes.forEach((item) => {
          if (item.available === false || item.amount == null) throw { msg: "\u5B58\u5728\u5931\u6548\u5546\u54C1\uFF0C\u8BF7\u8FD4\u56DE\u8D2D\u7269\u8F66\u9010\u9879\u79FB\u9664" };
          const price = String(item.amount);
          if (!Number.isInteger(item.number) || item.number <= 0 || !/^\d+(\.\d{1,2})?$/.test(price)) {
            throw { msg: "\u5546\u54C1\u6570\u91CF\u6216\u91D1\u989D\u65E0\u6548" };
          }
          const parts = price.split(".");
          const unit = Number(parts[0]) * 100 + Number((parts[1] || "").padEnd(2, "0"));
          count += item.number;
          cents += unit * item.number;
          if (count > 2147483647 || !Number.isSafeInteger(cents) || cents > 9999999999) throw { msg: "\u8BA2\u5355\u91D1\u989D\u8D85\u51FA\u8303\u56F4" };
        });
        const total = count ? cents + count * 100 + 200 : 0;
        if (total > 9999999999) throw { msg: "\u8BA2\u5355\u91D1\u989D\u8D85\u51FA\u8303\u56F4" };
        this.orderDishNumber = count;
        if (this.status === 1) this.setTablewareCount(count);
        this.orderDishPrice = total / 100;
      },
      refreshCart() {
        return __async(this, null, function* () {
          this.pricingReady = false;
          this.cartProblem = "";
          try {
            const res = yield api.getShoppingCartList();
            if (res.code !== 1 || !Array.isArray(res.data)) throw res;
            commit("initdishListMut", res.data);
            this.computOrderInfo();
            if (!this.orderDishNumber) throw { msg: "\u8D2D\u7269\u8F66\u4E3A\u7A7A" };
            this.pricingReady = true;
            return true;
          } catch (error) {
            this.orderDishPrice = 0;
            this.orderDishNumber = 0;
            this.cartProblem = error && error.msg || "\u8D2D\u7269\u8F66\u8BFB\u53D6\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5";
            toast(error);
            return false;
          }
        });
      },
      applyAddress(address) {
        this.address = [address.provinceName, address.cityName, address.districtName, address.detail].join("");
        this.phoneNumber = address.phone;
        this.nickName = address.consignee;
        this.gender = address.sex;
        this.addressBookId = address.id;
        this.addressLabel = tools.getLableVal(address.label);
        this.tagLabel = address.label;
        return this.getHarfAnOur(address.id);
      },
      getAddressList() {
        return __async(this, null, function* () {
          try {
            const res = yield api.queryAddressBookList();
            if (res.code === 1) this.addressList = res.data || [];
          } catch (error) {
            toast(error);
          }
        });
      },
      getAddressBookDefault() {
        return __async(this, null, function* () {
          try {
            const res = yield api.getAddressBookDefault();
            if (res.code === 1 && res.data) return this.applyAddress(res.data);
          } catch (error) {
            toast(error);
          }
        });
      },
      getHarfAnOur(addressBookId) {
        return __async(this, null, function* () {
          this.arrivalTime = "\u8BA1\u7B97\u4E2D...";
          commit("setArrivalTime", this.arrivalTime);
          if (!addressBookId) return;
          try {
            const res = yield api.getEstimatedDeliveryTime(addressBookId);
            this.arrivalTime = res.code === 1 && res.data ? res.data : res.msg || "\u8D85\u51FA\u914D\u9001\u8303\u56F4";
          } catch (error) {
            this.arrivalTime = error && error.msg || "\u8D85\u51FA\u914D\u9001\u8303\u56F4";
          }
          commit("setArrivalTime", this.arrivalTime);
        });
      },
      goBack() {
        uni.redirectTo({ url: "/pages/index/index" });
      },
      goAddress() {
        commit("setAddressBackUrl", "/pages/order/index");
        uni.redirectTo({ url: this.addressList.length ? "/pages/address/address" : "/pages/addOrEditAddress/addOrEditAddress" });
      },
      goRemark() {
        commit("setAddressBackUrl", "/pages/order/index");
        uni.redirectTo({ url: "/pages/remark/index" });
      },
      payOrderHandle() {
        return __async(this, null, function* () {
          if (this.isHandlePy) return;
          if (!this.address) {
            toast({ msg: "\u8BF7\u9009\u62E9\u6536\u8D27\u5730\u5740" });
            return false;
          }
          this.isHandlePy = true;
          const displayed = this.orderListDataes;
          const ready = this.pricingReady;
          this.cartChange = "";
          try {
            if (!(yield this.refreshCart())) return;
            this.cartChange = ready ? cartChange(displayed, this.orderListDataes) : "\u8D2D\u7269\u8F66\u5DF2\u6062\u590D\uFF0C\u8BF7\u91CD\u65B0\u786E\u8BA4";
            if (this.cartChange) {
              this.showDisplay = true;
              toast({ msg: "\u8D2D\u7269\u8F66\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u786E\u8BA4\u540E\u518D\u6B21\u63D0\u4EA4" });
              return;
            }
            const params = {
              payMethod: 1,
              addressBookId: this.addressBookId,
              remark: this.remark,
              estimatedDeliveryTime: null,
              deliveryStatus: 1,
              tablewareStatus: this.status,
              tablewareNumber: this.num,
              packAmount: this.orderDishNumber,
              amount: this.orderDishPrice
            };
            const res = yield api.submitOrderSubmit(params);
            if (res.code !== 1) {
              toast(res);
              return;
            }
            this.orderDishPrice = Number(res.data.orderAmount);
            commit("setOrderData", res.data);
            commit("setRemark", "");
            if (res.data && res.data.estimatedDeliveryTime) {
              this.arrivalTime = res.data.estimatedDeliveryTime.substring(11, 16);
              commit("setArrivalTime", this.arrivalTime);
            }
            uni.redirectTo({ url: "/pages/pay/index?orderId=" + res.data.id });
          } catch (error) {
            toast(error);
          } finally {
            this.isHandlePy = false;
          }
        });
      },
      openPopuos(type) {
        this.$refs.popup.open(type);
      },
      closePopup() {
        this.$refs.popup.close();
      },
      change() {
      },
      touchstart() {
      },
      changeCont(value) {
        this.tableware = value;
      },
      handleRadio(event) {
        this.activeRadio = event.detail.value;
      },
      setTablewareCount(count) {
        this.num = count;
        this.tablewareData = this.status === 1 ? "\u4F9D\u636E\u9910\u91CF\u63D0\u4F9B\uFF08" + count + "\u4EFD\uFF09" : count ? count + "\u4EFD" : "\u65E0\u9700\u9910\u5177";
      },
      handlePiker() {
        this.closePopup();
        const choice = this.tableware || this.activeRadio;
        this.status = choice === "\u4F9D\u636E\u9910\u91CF\u63D0\u4F9B" ? 1 : 0;
        this.setTablewareCount(this.status ? this.orderDishNumber : Number(choice) || 0);
      }
    }
  };
}

// src/legacy.js
function legacyDependencies() {
  const load = wx.__webpack_require_UNI_MP_PLUGIN__;
  if (typeof load !== "function") throw new Error("Checkout requires the existing uni-app main runtime");
  return {
    store: load(12).default,
    api: load(24),
    uni: load(1).default,
    tools: load(29),
    components: {
      uniNavBar: () => load.e("components/uni-nav-bar/uni-nav-bar").then(() => load(145)),
      uniList: () => load.e("uni_modules/uni-list/components/uni-list/uni-list").then(() => load(152)),
      uniListItem: () => load.e("node-modules/@dcloudio/uni-ui/lib/uni-list-item/uni-list-item").then(() => load(173)),
      uniPopup: () => load.e("uni_modules/uni-popup/components/uni-popup/uni-popup").then(() => load(166)),
      pikers: () => load.e("components/uni-piker/index").then(() => load(180))
    }
  };
}

// src/Checkout.vue
var Checkout_default = createCheckout(legacyDependencies());

var render = function() {var _vm=this;var _h=_vm.$createElement;var _c=_vm._self._c||_h;
  var l0 = _vm.__map(_vm.orderDataes, function (obj, index) {
    var m0 = _vm.formatCartAmount(obj);
    return {
      $orig: _vm.__get_orig(obj),
      m0: m0
    };
  });
  var g0 = _vm.orderDishPrice.toFixed(2);
  var g1 = _vm.orderDishPrice.toFixed(2);
  if (!_vm._isMounted) {
    _vm.e0 = function ($event) {
      _vm.showDisplay = !_vm.showDisplay;
    };
  }
  _vm.$mp.data = Object.assign({}, {
    $root: {
      l0: l0,
      g0: g0,
      g1: g1
    }
  });
}; var staticRenderFns = [];
render._withStripped = true;
var load = wx.__webpack_require_UNI_MP_PLUGIN__;
var page = load(11).default(module.exports.default, render, staticRenderFns, false, null, '0ca91b30', null, false).exports;
load(1).createPage(page);
