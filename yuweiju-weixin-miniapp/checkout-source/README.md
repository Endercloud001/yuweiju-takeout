# 结算页源码与独立重建（Issue #5）

编辑 [src/Checkout.vue](src/Checkout.vue) 的模板和样式，在 [src/checkout.js](src/checkout.js) 修改业务逻辑。这个构建包只生成结算页。首页、历史订单与详情各自的编辑入口见[小程序规范](../../docs/standards/miniapp.md)。

使用 Node 22.x，已验证的组合为 Node 22.23.3 与 npm 10.9.9。[锁文件](package-lock.json) 固定了 @dcloudio/uni-template-compiler **2.0.0-22420190823021**、vue-template-compiler **2.6.10**、vue-template-es2015-compiler **1.9.1**、esbuild **0.25.12**。无需 HBuilderX、完整 uni CLI 或新 Vue runtime。

在 `yuweiju-weixin-miniapp/checkout-source/` 目录依次运行以下命令。

```sh
npm ci --cache ../../.scratch/issue5/npm-cache --no-audit --no-fund
npm run build
npm test
```

`npm run build` 将 Vue 模板编译成 WXML 和 render 函数，移除 render 的 with，再用 esbuild 打包页面脚本。产物包括 `../pages/order/index.js`、`index.wxml`、`index.wxss`、`index.json`。模板与样式沿用 `data-v-0ca91b30` 作用域标记。组件和 static 路径保持原样，构建不改共享运行时及其他页面。

[src/legacy.js](src/legacy.js) 通过 `wx.__webpack_require_UNI_MP_PLUGIN__` 复用以下现有模块。

| 依赖 | 现有模块/产物 | 目的 |
| --- | --- | --- |
| Vuex | 12 | 同一 token、购物车、选中地址、备注与订单 |
| API/request | 24/25 | 原公开路由/字段/code 与 authentication |
| uni/Vue/normalizer | 1/4/11 | 继续使用旧页面生命周期与组件关系 |
| 标签/星期 | 29 | 原地址标签和日期显示 |
| navbar/list/list-item/popup/pikers | 145/152/173/166/180 | 复用原组件视觉、slot、ref 与事件 |

微信开发者工具导入整个小程序，从 [app.js](../app.js) 启动。结算页需要 `common/main.js` 提供的加载器。若重建共享运行时，先核对表中的模块编号。旧结算模块 39 仍在 `vendor.js` 中，当前页面已改用本目录源码。

新单合计为商品小计 + 每份 1 元打包费 + 每单 2 元配送费。一份 18 元合计 21 元，两份 40 元，一份零价套餐 3 元。进入结算和点击「去支付」时重读购物车。按菜品或套餐、口味、单价和份数逐行匹配，顺序变化可直接提交。遇到[同价换菜](../../docs/verification-evidence/2026-12-31/87-cart-change.png)等变化时，先展示差异，等顾客再次确认。报价失败或有失效商品时停止提交。后端按当前在售价格重新计算，历史订单保留原金额。

新单只支持立即配送，预计送达时间由后端按地址计算。提交时传 `deliveryStatus: 1` 和 `estimatedDeliveryTime: null`。选择「依据餐量提供」时，餐具数随最新商品份数更新。手选份数和「无需餐具」保持原选择。

`npm test` 会重建结算页。它使用原 Vue、Vuex 和请求模块，模拟微信与服务端响应。[页面测试](tests/checkout.test.cjs) 覆盖登录与 `authentication`、地址和备注往返、餐具、可信报价、失效商品、打烊、立即配送、重复点击、提交失败后重试和模拟支付交接。[构建测试](tests/build.test.cjs) 连续编译两次，检查其他页面和共享文件未变，并在 `.scratch/issue5/` 修改临时源码副本验证模板与业务逻辑确实生效。

改动后在微信开发者工具编译整个小程序，使用隔离服务实际完成首页加购、结算、地址与备注往返、餐具选择和模拟支付。核对送达时间、金额、失败提示及按钮状态，比较相同场景的改动前后截图。回退页面不能撤销已提交的订单。
