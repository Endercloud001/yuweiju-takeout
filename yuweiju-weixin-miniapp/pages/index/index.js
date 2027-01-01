// Generated from home-source native template/render and cart adapter. Run npm run build.
(global.webpackJsonp = global.webpackJsonp || []).push([["pages/index/index"], {
15: function(module, exports, load) { load(5); wx.__webpack_require_UNI_MP_PLUGIN__ = load; load(1).createPage(load(16).default); },
16: function(module, exports, load) {
var __defProp = Object.defineProperty;
var __defProps = Object.defineProperties;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getOwnPropSymbols = Object.getOwnPropertySymbols;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __propIsEnum = Object.prototype.propertyIsEnumerable;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __spreadValues = (a, b) => {
  for (var prop in b || (b = {}))
    if (__hasOwnProp.call(b, prop))
      __defNormalProp(a, prop, b[prop]);
  if (__getOwnPropSymbols)
    for (var prop of __getOwnPropSymbols(b)) {
      if (__propIsEnum.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    }
  return a;
};
var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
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

// src/home.js
var home_exports = {};
__export(home_exports, {
  createHome: () => createHome
});
module.exports = __toCommonJS(home_exports);
function createHome(load) {
  const legacy = load(20).default;
  const store = load(12).default;
  const api = load(24);
  const uni = load(1).default;
  const loginExpired = (error) => error && error.code === 0 && ["\u672A\u767B\u5F55", "\u767B\u5F55\u5DF2\u5931\u6548"].includes(error.msg);
  const toast = (error) => uni.showToast({ title: error && (error.msg || error.message) || "\u8D2D\u7269\u8F66\u8BFB\u53D6\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5", icon: "none" });
  const invalid = (item) => item.available === false || item.amount == null || !Number.isFinite(Number(item.amount)) || Number(item.amount) < 0 || !Number.isInteger(item.number) || item.number <= 0;
  const cartItem = (item, form, flavors = []) => {
    if (form === "\u8D2D\u7269\u8F66") {
      const id = item.dishId != null ? { dishId: item.dishId } : { setmealId: item.setmealId };
      return __spreadProps(__spreadValues({}, id), { dishFlavor: item.dishFlavor || "" });
    }
    return item.type === 2 ? { setmealId: item.id } : { dishId: item.id, dishFlavor: flavors.join(",") || null };
  };
  return __spreadProps(__spreadValues({}, legacy), {
    data() {
      return __spreadProps(__spreadValues({}, legacy.data.call(this)), {
        cartReady: false,
        cartBusy: false,
        cartRead: 0,
        cartWrite: 0,
        loginRequired: !store.state.token,
        signingIn: false,
        shopLoading: false,
        shopRead: 0
      });
    },
    onShow() {
      this.getShopInfo();
    },
    onUnload() {
      this.shopRead++;
      this.cartRead++;
      this.cartWrite++;
      this.signingIn = false;
    },
    computed: __spreadProps(__spreadValues({}, legacy.computed), {
      cartInvalid() {
        return this.orderListDataes.some(invalid);
      }
    }),
    methods: __spreadProps(__spreadValues({}, legacy.methods), {
      handlePhone(type) {
        var _a2;
        if ((_a2 = this.phoneData) == null ? void 0 : _a2.trim()) return legacy.methods.handlePhone.call(this, type);
        if (!this.token()) return toast({ msg: "\u8BF7\u5148\u767B\u5F55\u540E\u8054\u7CFB\u5546\u5BB6" });
        uni.navigateTo({ url: "/pages/customer-service/index" });
      },
      getData() {
        this.selectHeight = wx.getMenuButtonBoundingClientRect().height;
      },
      clearCustomer() {
        if (this.token()) this.setToken("");
        this.loginRequired = true;
        this.setBaseUserInfo("");
        store.commit("setAddress", {});
        store.commit("setAddressBackUrl", "");
        store.commit("setRemark", "");
        store.commit("setOrderData", {});
        store.commit("setArrivalTime", "");
        this.initdishListMut([]);
        this.cartRead++;
        this.cartWrite++;
        this.cartReady = this.cartBusy = false;
        this.orderDishNumber = this.orderDishPrice = 0;
        this.openOrderCartList = this.openDetailPop = this.openMoreNormPop = false;
        this.dishListItems = [];
        this.flavorDataes = [];
        this.shopAddress = this.shopAddressDisplay = "";
      },
      signIn() {
        return __async(this, null, function* () {
          if (this.signingIn || !this.loginRequired) return;
          this.signingIn = true;
          try {
            const profile = yield new Promise((success, fail) => wx.getUserProfile({ desc: "\u767B\u5F55\u70B9\u9910", success, fail }));
            const { code } = yield new Promise((success, fail) => wx.login({ success, fail }));
            if (!code) throw new Error("\u5FAE\u4FE1\u767B\u5F55\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5");
            const res = yield api.userLogin({ code });
            if (!this.signingIn || this.token()) return;
            if (res.code !== 1 || !res.data || !res.data.token) throw new Error("\u767B\u5F55\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5");
            this.setBaseUserInfo(profile.userInfo);
            this.setToken(res.data.token);
            yield this.getShopInfo();
          } catch (error) {
            toast({ msg: error.msg || error.message || "\u5C1A\u672A\u767B\u5F55\uFF0C\u70B9\u51FB\u91CD\u8BD5" });
          } finally {
            this.signingIn = false;
          }
        });
      },
      getShopInfo() {
        return __async(this, null, function* () {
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
              const { data } = yield api.getShopInfo();
              if (read !== this.shopRead || token !== this.token()) return;
              status = data && data.status;
              this.shopAddress = data && data.address || "";
              this.shopAddressDisplay = this.shopAddress.length > 20 ? this.shopAddress.slice(0, 20) + "..." : this.shopAddress;
            } catch (error) {
              if (read !== this.shopRead || token !== this.token()) return;
              if (loginExpired(error)) this.clearCustomer();
            }
            if (!this.loginRequired) this.init();
          }
          if (status !== 0 && status !== 1) {
            try {
              status = (yield api.getShopStatus()).data;
            } catch (e) {
              status = null;
            }
          }
          if (read !== this.shopRead) return;
          this.shopStatus = status === 0 || status === 1 ? status : null;
          this.setShopStatus(this.shopStatus);
          this.shopLoading = false;
        });
      },
      computOrderInfo() {
        this.orderDishNumber = this.orderListDataes.reduce((sum, item) => sum + (Number(item.number) || 0), 0);
        this.orderDishPrice = this.cartInvalid ? null : this.orderListDataes.reduce((sum, item) => sum + Math.round(Number(item.amount) * 100) * item.number, 0) / 100;
      },
      getTableOrderDishListes() {
        return __async(this, null, function* () {
          var _a2;
          const token = this.token();
          const read = ++this.cartRead;
          const current = () => read === this.cartRead && token === this.token();
          this.cartReady = false;
          if (!token) return false;
          try {
            const res = yield api.getShoppingCartList({});
            if (!current()) return false;
            if (res.code !== 1 || !Array.isArray(res.data)) throw res;
            store.commit("initdishListMut", res.data);
            this.computOrderInfo();
            if (this.openDetailPop) {
              const item = this.dishDetailes;
              const key = item.type === 2 ? "setmealId" : "dishId";
              item.dishNumber = ((_a2 = res.data.find((row) => row[key] === item.id)) == null ? void 0 : _a2.number) || 0;
            }
            this.cartReady = true;
            return true;
          } catch (error) {
            if (!current()) return false;
            if (loginExpired(error)) this.clearCustomer();
            toast(error);
            return false;
          }
        });
      },
      goOrder() {
        return __async(this, null, function* () {
          if (this.cartBusy) return;
          if (!(yield this.getTableOrderDishListes())) return;
          if (this.cartInvalid) {
            this.openOrderCartList = true;
            toast({ msg: "\u8BF7\u5148\u79FB\u9664\u5931\u6548\u5546\u54C1\u540E\u7ED3\u7B97" });
            return;
          }
          if (!this.orderDishNumber) {
            toast({ msg: "\u8D2D\u7269\u8F66\u4E3A\u7A7A" });
            return;
          }
          uni.navigateTo({ url: "/pages/order/index" });
        });
      },
      writeCart(change, params) {
        return __async(this, null, function* () {
          const token = this.token();
          if (!token || this.cartBusy) return;
          const write = ++this.cartWrite;
          const current = () => write === this.cartWrite && token === this.token();
          this.cartRead++;
          this.cartBusy = true;
          try {
            const res = yield change(params).catch((error) => error);
            if (!current()) return;
            if ((res == null ? void 0 : res.code) === 0) {
              if (loginExpired(res)) this.clearCustomer();
              toast(res);
              return;
            }
            if ((res == null ? void 0 : res.code) === 1 && change === api.delShoppingCart) this.openOrderCartList = false;
            if (!(yield this.getTableOrderDishListes()) || !current()) return;
            if ((res == null ? void 0 : res.code) !== 1) toast({ msg: "\u64CD\u4F5C\u7ED3\u679C\u5F85\u786E\u8BA4\uFF0C\u8BF7\u6838\u5BF9\u8D2D\u7269\u8F66" });
            if (this.rightIdAndType.id) this.getDishListDataes(this.rightIdAndType, this.typeIndex);
          } finally {
            if (current()) this.cartBusy = false;
          }
        });
      },
      redDishAction(item, form) {
        return this.writeCart(api.newShoppingCartSub, cartItem(item, form));
      },
      addDishAction(item, form) {
        if (this.cartBusy) return;
        if (form === "\u8D2D\u7269\u8F66" && invalid(item)) {
          toast({ msg: item.unavailableReason || "\u5546\u54C1\u4E0D\u53EF\u8D2D\u4E70\uFF0C\u8BF7\u79FB\u9664" });
          return;
        }
        if (this.openMoreNormPop && !this.flavorDataes.length) {
          toast({ msg: "\u8BF7\u9009\u62E9\u89C4\u683C" });
          return;
        }
        const params = cartItem(item, form, this.flavorDataes);
        if (this.openMoreNormPop) this.closeMoreNorm();
        return this.writeCart(api.newAddShoppingCartAdd, params);
      },
      clearCardOrder() {
        if (this.cartBusy) return;
        if (!this.cartReady || this.cartInvalid) {
          toast({ msg: "\u8BF7\u9010\u9879\u79FB\u9664\u5931\u6548\u5546\u54C1" });
          return;
        }
        return this.writeCart(api.delShoppingCart);
      }
    })
  });
}

var options = module.exports.createHome(load);
// Recovered native uni render for index.wxml. Keep $root bindings paired with the native template.
var render = function() {
  var _vm = this
  var _h = _vm.$createElement
  var _c = _vm._self._c || _h
  var l0 =
    _vm.dishListItems && _vm.dishListItems.length > 0
      ? _vm.__map(_vm.dishListItems, function(item, index) {
          var $orig = _vm.__get_orig(item)

          var g0 = item.price.toFixed(2)
          return {
            $orig: $orig,
            g0: g0
          }
        })
      : null
  var m0 = _vm.orderListData()
  var g1 = !(m0.length === 0) ? (_vm.cartReady && !_vm.cartInvalid ? _vm.orderDishPrice.toFixed(2) : '待恢复') : null

  var l2 = _vm.__map(_vm.moreNormdata, function(obj, index) {
    var $orig = _vm.__get_orig(obj)

    var l1 = _vm.__map(obj.value, function(item, ind) {
      var $orig = _vm.__get_orig(item)

      var g2 = _vm.flavorDataes.findIndex(function(it) {
        return item === it
      })
      return {
        $orig: $orig,
        g2: g2
      }
    })

    return {
      $orig: $orig,
      l1: l1
    }
  })

  var g3 = _vm.dishDetailes.type == 1 ? _vm.dishDetailes.price.toFixed(2) : null

  if (!_vm._isMounted) {
    _vm.e0 = function() {
      return (_vm.openOrderCartList = !_vm.openOrderCartList)
    }

    _vm.e1 = function() {
      return (_vm.openDetailPop = false)
    }

    _vm.e2 = function() {
      return (_vm.openDetailPop = false)
    }

    _vm.e3 = function($event) {
      _vm.openOrderCartList = !_vm.openOrderCartList
    }

    _vm.e4 = function($event) {
      $event.stopPropagation()
      _vm.openOrderCartList = _vm.openOrderCartList
    }
  }

  _vm.$mp.data = Object.assign(
    {},
    {
      $root: {
        l0: l0,
        m0: m0,
        g1: g1,
        l2: l2,
        g3: g3
      }
    }
  )
}

render._withStripped = true;
module.exports = { default: load(11).default(options, render, [], false, null, '57280228', null, false).exports };
}
}, [[15,"common/runtime","common/vendor"]]]);
