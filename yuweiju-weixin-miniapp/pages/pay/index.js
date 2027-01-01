// Generated from history-source/src/Pay.vue. Run npm run build in history-source.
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

// src/Pay.vue
var Pay_exports = {};
__export(Pay_exports, {
  default: () => Pay_default
});
module.exports = __toCommonJS(Pay_exports);

// ../checkout-source/src/legacy.js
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

// src/legacy.js
function dependencies() {
  const deps = legacyDependencies();
  const load = wx.__webpack_require_UNI_MP_PLUGIN__;
  return __spreadProps(__spreadValues({}, deps), { components: {
    uniNavBar: deps.components.uniNavBar,
    uniPopup: deps.components.uniPopup,
    Empty: () => load.e("components/empty/empty").then(() => load(194))
  } });
}
function accepted(res) {
  if (!res || res.code !== 1) throw res || new Error("\u8BF7\u6C42\u5931\u8D25");
  return res.data;
}

// src/payment-time.js
function remainingMs(orderTime, now = Date.now()) {
  if (typeof orderTime !== "string") return 0;
  const placed = Date.parse(orderTime.replace(" ", "T") + "+08:00");
  return Number.isFinite(placed) ? placed + 15 * 60 * 1e3 - now : 0;
}
function countdown(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1e3));
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}
function statusText(status) {
  return {
    1: "\u7B49\u5F85\u652F\u4ED8",
    2: "\u7B49\u5F85\u5546\u6237\u63A5\u5355",
    3: "\u5546\u5BB6\u5DF2\u63A5\u5355",
    4: "\u8BA2\u5355\u6D3E\u9001\u4E2D",
    5: "\u8BA2\u5355\u5DF2\u5B8C\u6210",
    6: "\u8BA2\u5355\u5DF2\u53D6\u6D88"
  }[status] || "";
}

// src/pay.js
var { store, api, uni } = dependencies();
var pay_default = {
  data() {
    return {
      orderId: null,
      orderDataInfo: {},
      status: null,
      timeout: false,
      rocallTime: "",
      timer: null,
      checking: false,
      paying: false,
      hidden: false,
      requestVersion: 0
    };
  },
  computed: {
    busy() {
      return this.checking || this.paying;
    },
    canPay() {
      return this.status === 1 && !this.timeout;
    },
    statusLabel() {
      if (!this.status) return this.busy ? "\u6B63\u5728\u67E5\u8BE2\u8BA2\u5355\u72B6\u6001" : "\u72B6\u6001\u672A\u786E\u8BA4";
      if (this.status === 2) return "\u5DF2\u6A21\u62DF\u652F\u4ED8\uFF0C\u7B49\u5F85\u5546\u6237\u63A5\u5355";
      return this.timeout ? "\u652F\u4ED8\u65F6\u95F4\u5DF2\u5230" : statusText(this.status);
    },
    buttonLabel() {
      if (this.paying) return "\u652F\u4ED8\u4E2D";
      if (!this.status) return "\u91CD\u65B0\u67E5\u8BE2";
      return this.canPay ? "\u786E\u8BA4\u652F\u4ED8" : "\u67E5\u770B\u8BE6\u60C5";
    }
  },
  onLoad(options) {
    const id = String(options && options.orderId);
    if (!/^[1-9]\d*$/.test(id)) return;
    this.orderId = id;
    const order = store.state.orderData;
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
  onHide() {
    this.stop(true);
  },
  onUnload() {
    this.stop();
  },
  beforeDestroy() {
    this.stop();
  },
  methods: {
    clearTimer() {
      if (this.timer !== null) clearTimeout(this.timer);
      this.timer = null;
    },
    stop(keepPayment = false) {
      this.hidden = true;
      this.requestVersion++;
      this.checking = false;
      if (!keepPayment) this.paying = false;
      this.clearTimer();
    },
    tick() {
      this.clearTimer();
      if (this.hidden || !this.canPay) return;
      const left = remainingMs(this.orderDataInfo.orderTime);
      if (left <= 0) return this.refreshStatus();
      this.rocallTime = countdown(left);
      this.timer = setTimeout(this.tick, Math.min(left, 1e3));
    },
    refreshStatus() {
      return __async(this, null, function* () {
        if (!this.orderId || this.hidden || this.busy) return;
        this.clearTimer();
        this.checking = true;
        this.status = null;
        const version = ++this.requestVersion;
        const requestedAt = Date.now();
        try {
          const order = accepted(yield api.getOrderDetail(this.orderId));
          if (version !== this.requestVersion) return;
          if (!order || String(order.id) !== this.orderId || !statusText(order.status) || !order.number || order.amount == null) return;
          this.orderDataInfo = { orderNumber: order.number, orderAmount: order.amount, orderTime: order.orderTime };
          this.status = order.status;
          this.timeout = this.status === 1 && remainingMs(order.orderTime, requestedAt) <= 0;
        } catch (e) {
          if (version === this.requestVersion) this.status = null;
        } finally {
          if (version === this.requestVersion) this.checking = false;
        }
        if (this.canPay) return this.tick();
      });
    },
    recheckPayment() {
      if (!this.paying) return;
      this.paying = false;
      return this.refreshStatus();
    },
    handleSave() {
      return __async(this, null, function* () {
        if (!this.orderId || this.busy || this.hidden) return;
        if (!this.status) return this.refreshStatus();
        if (!this.canPay) return uni.redirectTo({ url: "/pages/details/index?orderId=" + this.orderId });
        if (remainingMs(this.orderDataInfo.orderTime) <= 0) return this.refreshStatus();
        this.clearTimer();
        this.paying = true;
        const version = ++this.requestVersion;
        try {
          accepted(yield api.paymentOrder({ orderNumber: this.orderDataInfo.orderNumber, payMethod: 1 }));
          if (version !== this.requestVersion) return this.recheckPayment();
          uni.redirectTo({
            url: "/pages/success/index?orderId=" + this.orderId,
            fail: this.recheckPayment
          });
        } catch (error) {
          if (!this.hidden) {
            const title = error && error.code === 0 ? error.msg || error.message || "\u6A21\u62DF\u652F\u4ED8\u88AB\u62D2\u7EDD" : "\u6B63\u5728\u6838\u5BF9\u652F\u4ED8\u7ED3\u679C";
            uni.showToast({ title, icon: "none" });
          }
          return this.recheckPayment();
        }
      });
    }
  }
};

// src/Pay.vue
var Pay_default = pay_default;

var render = function() {var _vm=this;var _h=_vm.$createElement;var _c=_vm._self._c||_h;}; var staticRenderFns = [];
render._withStripped = true;
var load = wx.__webpack_require_UNI_MP_PLUGIN__;
var page = load(11).default(module.exports.default, render, staticRenderFns, false, null, '32f2f1fc', null, false).exports;
load(1).createPage(page);
