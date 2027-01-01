// Generated from history-source/src/Success.vue. Run npm run build in history-source.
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

// src/Success.vue
var Success_exports = {};
__export(Success_exports, {
  default: () => Success_default
});
module.exports = __toCommonJS(Success_exports);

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

// src/success.js
var { api, uni } = dependencies();
var success_default = {
  data() {
    return {
      orderId: null,
      status: null,
      arrivalTime: "",
      loading: false,
      hidden: false,
      requestVersion: 0
    };
  },
  computed: {
    paid() {
      return this.status >= 2 && this.status <= 5;
    },
    title() {
      if (this.loading) return "\u6B63\u5728\u67E5\u8BE2\u652F\u4ED8\u7ED3\u679C";
      if (!this.orderId) return "\u8BA2\u5355\u4E0D\u5B58\u5728";
      if (this.paid) return "\u5DF2\u6A21\u62DF\u652F\u4ED8";
      return statusText(this.status) || "\u72B6\u6001\u672A\u786E\u8BA4";
    },
    progress() {
      return this.paid ? statusText(this.status) : "";
    }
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
  onHide() {
    this.stop();
  },
  onUnload() {
    this.stop();
  },
  beforeDestroy() {
    this.stop();
  },
  methods: {
    stop() {
      this.hidden = true;
      this.requestVersion++;
      this.loading = false;
    },
    reload() {
      return __async(this, null, function* () {
        if (!this.orderId || this.hidden || this.loading) return;
        this.loading = true;
        this.status = null;
        this.arrivalTime = "";
        const version = ++this.requestVersion;
        try {
          const order = accepted(yield api.getOrderDetail(this.orderId));
          if (version !== this.requestVersion || !order || String(order.id) !== this.orderId) return;
          if (!Number.isInteger(order.status) || !statusText(order.status)) return;
          this.status = order.status;
          if (this.paid && this.status !== 5 && typeof order.estimatedDeliveryTime === "string") {
            const match = order.estimatedDeliveryTime.match(/^\d{4}-\d{2}-\d{2} (\d{2}:\d{2}):\d{2}$/);
            if (match) this.arrivalTime = match[1];
          }
        } catch (e) {
          if (version === this.requestVersion) this.status = null;
        } finally {
          if (version === this.requestVersion) this.loading = false;
        }
      });
    },
    goIndex() {
      uni.navigateTo({ url: "/pages/index/index?status=\u4E0D\u9A8C\u8BC1" });
    },
    goOrder() {
      if (this.orderId) uni.navigateTo({ url: "/pages/details/index?orderId=" + this.orderId });
    }
  }
};

// src/Success.vue
var Success_default = success_default;

var render = function() {var _vm=this;var _h=_vm.$createElement;var _c=_vm._self._c||_h;}; var staticRenderFns = [];
render._withStripped = true;
var load = wx.__webpack_require_UNI_MP_PLUGIN__;
var page = load(11).default(module.exports.default, render, staticRenderFns, false, null, '6fde291d', null, false).exports;
load(1).createPage(page);
