// Generated from history-source/src/My.vue. Run npm run build in history-source.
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

// src/My.vue
var My_exports = {};
__export(My_exports, {
  default: () => My_default
});
module.exports = __toCommonJS(My_exports);

// ../checkout-source/src/legacy.js
function legacyDependencies() {
  const load2 = wx.__webpack_require_UNI_MP_PLUGIN__;
  if (typeof load2 !== "function") throw new Error("Checkout requires the existing uni-app main runtime");
  return {
    store: load2(12).default,
    api: load2(24),
    uni: load2(1).default,
    tools: load2(29),
    components: {
      uniNavBar: () => load2.e("components/uni-nav-bar/uni-nav-bar").then(() => load2(145)),
      uniList: () => load2.e("uni_modules/uni-list/components/uni-list/uni-list").then(() => load2(152)),
      uniListItem: () => load2.e("node-modules/@dcloudio/uni-ui/lib/uni-list-item/uni-list-item").then(() => load2(173)),
      uniPopup: () => load2.e("uni_modules/uni-popup/components/uni-popup/uni-popup").then(() => load2(166)),
      pikers: () => load2.e("components/uni-piker/index").then(() => load2(180))
    }
  };
}

// src/legacy.js
function dependencies() {
  const deps = legacyDependencies();
  const load2 = wx.__webpack_require_UNI_MP_PLUGIN__;
  return __spreadProps(__spreadValues({}, deps), { components: {
    uniNavBar: deps.components.uniNavBar,
    uniPopup: deps.components.uniPopup,
    Empty: () => load2.e("components/empty/empty").then(() => load2(194))
  } });
}
function accepted(res) {
  if (!res || res.code !== 1) throw res || new Error("\u8BF7\u6C42\u5931\u8D25");
  return res.data;
}
function failure(uni2, error) {
  uni2.showToast({ title: error && (error.msg || error.message || error.data && error.data.msg) || "\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5", icon: "none" });
}

// src/historical-image.js
var fallback = "/static/history-dish-placeholder.png";
var historical_image_default = {
  data() {
    return { failedHistoricalImages: [] };
  },
  created() {
    this._historicalImageRows = /* @__PURE__ */ new WeakMap();
    this._nextHistoricalImageRow = 0;
  },
  methods: {
    historicalImageRow(row) {
      const previous = this._historicalImageRows.get(row);
      if (!previous || previous.source !== row.image) this._historicalImageRows.set(row, { id: ++this._nextHistoricalImageRow, source: row.image });
      return this._historicalImageRows.get(row).id;
    },
    resetHistoricalImages() {
      this.failedHistoricalImages = [];
      this._historicalImageRows = /* @__PURE__ */ new WeakMap();
    },
    historicalImage(row) {
      const source = row.image;
      if (typeof source !== "string" || !source.trim()) return fallback;
      return this.failedHistoricalImages.includes(this.historicalImageRow(row)) ? fallback : source;
    },
    historicalImageError(row, event) {
      const source = event.currentTarget.dataset.historySrc;
      if (String(event.currentTarget.dataset.historyRow) === String(this.historicalImageRow(row)) && source !== fallback && source === row.image && this.historicalImage(row) !== fallback) {
        this.failedHistoricalImages.push(this.historicalImageRow(row));
      }
    }
  }
};

// src/payment-time.js
function remainingMs(orderTime, now = Date.now()) {
  if (typeof orderTime !== "string") return 0;
  const placed = Date.parse(orderTime.replace(" ", "T") + "+08:00");
  return Number.isFinite(placed) ? placed + 15 * 60 * 1e3 - now : 0;
}

// src/order-summary.js
var { tools } = dependencies();
var order_summary_default = {
  methods: {
    numes(list) {
      return { count: (list || []).reduce((count, item) => count + Number(item.number), 0) };
    },
    statusWord(status, remaining) {
      if (status === 1) return remaining > 0 ? "\u5F85\u4ED8\u6B3E" : "\u652F\u4ED8\u65F6\u95F4\u5DF2\u5230";
      return tools.statusWord(status);
    },
    getOvertime(time) {
      return remainingMs(time);
    }
  }
};

// src/my.js
var { store, api, uni, components } = dependencies();
var load = wx.__webpack_require_UNI_MP_PLUGIN__;
var my_default = {
  mixins: [historical_image_default, order_summary_default],
  components: {
    uniNavBar: components.uniNavBar,
    ReachBottom: () => load.e("components/reach-bottom/reach-bottom").then(() => load(90))
  },
  data() {
    return {
      psersonUrl: "",
      nickName: "",
      gender: 0,
      phoneNumber: "",
      scrollH: 0,
      recentOrdersList: [],
      pageInfo: { page: 0, pageSize: 10, total: 0 },
      loadingText: "",
      loading: false,
      reordering: false,
      shown: false,
      disposed: false,
      requestVersion: 0
    };
  },
  onLoad() {
    return this.reload();
  },
  onShow() {
    if (!this.shown) {
      this.shown = true;
      return;
    }
    return this.reload();
  },
  onReady() {
    uni.getSystemInfo({ success: (res) => {
      if (!this.disposed) this.scrollH = res.windowHeight - uni.upx2px(100);
    } });
  },
  onUnload() {
    this.disposed = true;
  },
  beforeDestroy() {
    this.disposed = true;
  },
  methods: {
    reload() {
      const info = store.state.baseUserInfo || uni.getStorageSync("baseUserInfo") || {};
      this.psersonUrl = info.avatarUrl || "../../static/btn_waiter_sel.png";
      this.nickName = info.nickName || "";
      this.gender = Number(info.gender || 0);
      this.phoneNumber = String(store.state.shopPhone || "").replace(/-/g, "");
      this.recentOrdersList = [];
      this.resetHistoricalImages();
      this.pageInfo.page = this.pageInfo.total = 0;
      return this.getList(1);
    },
    getList(page) {
      return __async(this, null, function* () {
        const version = ++this.requestVersion;
        const token = store.state.token;
        this.loading = true;
        this.loadingText = "\u6570\u636E\u52A0\u8F7D\u4E2D...";
        try {
          const data = accepted(yield api.getOrderPage({ page, pageSize: this.pageInfo.pageSize }));
          if (this.disposed || version !== this.requestVersion || token !== store.state.token) return;
          if (!Array.isArray(data && data.records)) throw new Error("\u8BA2\u5355\u5217\u8868\u8BFB\u53D6\u5931\u8D25");
          this.recentOrdersList = this.recentOrdersList.concat(data.records);
          this.pageInfo.page = page;
          this.pageInfo.total = data.total;
        } catch (error) {
          if (!this.disposed && version === this.requestVersion && token === store.state.token) failure(uni, error);
        } finally {
          if (!this.disposed && version === this.requestVersion) this.loading = false;
        }
      });
    },
    lower() {
      if (this.loading || this.recentOrdersList.length >= this.pageInfo.total) return;
      return this.getList(this.pageInfo.page + 1);
    },
    oneOrderFun(id) {
      return __async(this, null, function* () {
        var _a;
        if (this.reordering || this.disposed) return;
        this.reordering = true;
        const token = store.state.token;
        const current = () => !this.disposed && token === store.state.token;
        try {
          accepted(yield api.repetitionOrder(id));
          if (!current()) return;
          const pages = getCurrentPages();
          if (((_a = pages[pages.length - 1]) == null ? void 0 : _a.route) !== "pages/my/my") return;
          const home = pages.findIndex((page) => page.route === "pages/index/index");
          if (home >= 0) uni.navigateBack({ delta: pages.length - 1 - home });
          else this.goBack();
        } catch (error) {
          if (!current()) return;
          if (error && error.code === 0) return failure(uni, error);
          try {
            const cart = accepted(yield api.getShoppingCartList({}));
            if (current() && Array.isArray(cart)) store.commit("initdishListMut", cart);
          } catch (e) {
          }
          if (current()) uni.showToast({ title: "\u91CD\u4E70\u7ED3\u679C\u5F85\u786E\u8BA4\uFF0C\u8BF7\u6838\u5BF9\u8D2D\u7269\u8F66", icon: "none" });
        } finally {
          if (!this.disposed) this.reordering = false;
        }
      });
    },
    goAddress() {
      store.commit("setAddressBackUrl", "/pages/my/my");
      uni.redirectTo({ url: "/pages/address/address?form=my" });
    },
    goOrder() {
      uni.navigateTo({ url: "/pages/historyOrder/historyOrder" });
    },
    goDetail(id) {
      store.commit("setAddressBackUrl", "/pages/my/my");
      uni.redirectTo({ url: "/pages/details/index?orderId=" + id });
    },
    goBack() {
      uni.redirectTo({ url: "/pages/index/index" });
    }
  }
};

// src/My.vue
var My_default = my_default;

var render = function() {var _vm=this;var _h=_vm.$createElement;var _c=_vm._self._c||_h;
  var l1 = _vm.__map(_vm.recentOrdersList, function (item, index) {
    var m0 = _vm.statusWord(item.status, _vm.getOvertime(item.orderTime));
    var l0 = _vm.__map(item.orderDetailList, function (num, y) {
      var m1 = _vm.historicalImage(num);
      var m2 = _vm.historicalImage(num);
      var m3 = _vm.historicalImage(num);
      var m4 = _vm.historicalImageRow(num);
      return {
        $orig: _vm.__get_orig(num),
        m1: m1,
        m2: m2,
        m3: m3,
        m4: m4
      };
    });
    var g0 = item.amount.toFixed(2);
    var m5 = _vm.numes(item.orderDetailList);
    var m6 = _vm.getOvertime(item.orderTime);
    return {
      $orig: _vm.__get_orig(item),
      m0: m0,
      l0: l0,
      g0: g0,
      m5: m5,
      m6: m6
    };
  });
  _vm.$mp.data = Object.assign({}, {
    $root: {
      l1: l1
    }
  });
}; var staticRenderFns = [];
render._withStripped = true;
var load = wx.__webpack_require_UNI_MP_PLUGIN__;
var page = load(11).default(module.exports.default, render, staticRenderFns, false, null, '0be17cc6', null, false).exports;
load(1).createPage(page);
