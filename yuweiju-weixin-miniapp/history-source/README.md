# 历史订单、详情与模拟支付

本包重建 `pages/historyOrder/historyOrder`、`pages/details/index` 和 `pages/pay/index` 三页。管理端接单或派送后，小程序再次显示页面时向后端读取新状态。其他页面的编辑入口见[小程序规范](../../docs/standards/miniapp.md)。

## 编辑与构建

编辑 [HistoryOrder.vue](src/HistoryOrder.vue)、[Details.vue](src/Details.vue)、[Pay.vue](src/Pay.vue) 的模板和样式。对应的页面行为在 [history.js](src/history.js)、[details.js](src/details.js)、[pay.js](src/pay.js)。支付沿用原生导航栏和微信支付单选项。SFC样式保留旧WXSS原文及既有scope选择器，使用WXSS/CSS语法；不依赖Sass。scopeId与normalizer保持原值；新增样式应沿用相应页面类及原scope选择器。不要直接改生成JS/WXML作为业务来源。

使用 Node 22.x 和 npm 10。本包与 `checkout-source` 分别安装依赖，避免跨平台复用 `node_modules`。两份锁文件都指定 @dcloudio/uni-template-compiler `2.0.0-22420190823021`、vue-template-compiler `2.6.10`、vue-template-es2015-compiler `1.9.1`、esbuild `0.25.12`。无需 HBuilderX 或完整的 uni CLI。

以下命令在 Bash 中从仓库根目录执行。括号内的命令只在各自包目录中运行。PowerShell 步骤见[小程序规范](../../docs/standards/miniapp.md)。

```sh
(cd yuweiju-weixin-miniapp/history-source && npm ci --no-audit --no-fund && npm run build && npm test)
(cd yuweiju-weixin-miniapp/checkout-source && npm ci --no-audit --no-fund && npm run build && npm test)
node --check yuweiju-weixin-miniapp/pages/historyOrder/historyOrder.js && node --check yuweiju-weixin-miniapp/pages/details/index.js && node --check yuweiju-weixin-miniapp/pages/pay/index.js
python3 .agents/skills/yuweiju-afk/scripts/check-doc-links.py --root . yuweiju-weixin-miniapp/history-source/README.md docs/standards/miniapp.md
```

[构建器](build.cjs) 每次只写三页的 JS、WXML、WXSS、JSON，共 12 个文件。模板由真实uni编译器处理，业务经esbuild打包，Vue render去with后交给旧normalizer。测试以普通字节比较验证重复构建一致及其他 10 页/共享运行时/组件不变；在项目 `.scratch/issue6` 内修改临时SFC并执行编译后的页面，验证源编辑改变真实模板及行为。没有hash、冻结contract或额外gate。

结算页的临时副本默认写入 `.scratch/issue5/`。需要统一存放时，在运行命令前从仓库根执行 `export YUWEIJU_TEST_SCRATCH="$PWD/.scratch/issue6"`。该变量同时设置两包测试的临时目录。

## 兼容性与交互

[局部桥接](src/legacy.js) 复用 [checkout runtime bridge](../checkout-source/src/legacy.js)，从 `wx.__webpack_require_UNI_MP_PLUGIN__` 取得原uni、store、API、组件和工具，不复制/改写vendor。运行必须使用当前小程序app/main/common启动链及已有组件/static，不能把三页拷入空微信工程独立启动。

公开页面路由、`orderId`、API字段/类型保持。请求继续走原API24/request25，带原store的 `authentication`；页面严格判断 `code === 1`，业务拒绝或网络失败如实提示。订单归属仍由后端确认，页面不以路由参数代替认证。列表分页成功后才推进页码，失败可重试同页；tab使用全部 `''`、待付 `1`、已取消 `6`，刷新/onShow重新加载第一页，防重复追加/旧响应覆盖。空列表用已有Empty组件。

详情加载失败、空响应或拒绝时清空当前详情及原共享明细，隐藏旧金额和操作。有效详情将明细写入旧 store 保持跨页兼容，但本页展示使用自己的明细。保留原支付路由、取消和催单弹窗、联系商家入口及返回路径。

[三页共用的倒计时](src/payment-time.js)按北京时间从下单起算 15 分钟。打开已过期的订单时，首次查询就是本次核对。页面停在倒计时期间，到点再查一次。列表只设一个计时器，等最近一笔到期。隐藏或卸载时清理计时器。

| 查到的结果 | 顾客看到什么 |
| --- | --- |
| 1 且已过期 | 支付时间已到。详情仍可主动取消 |
| 2 | 等待商户接单。顾客仍可主动取消 |
| 6 | 订单已取消 |
| 查询失败 | 点「重新查询」再试，页面不自动重试或发起取消 |

结算或详情把订单 ID、号码、金额和下单时间交给支付页。缺少 ID 或与路由不一致时，按路由重新查本人订单。确认模拟支付用订单号码，成功回到对应订单的成功页。

历史列表和详情的「再来一单」各只发送一次 `POST /user/order/repetition/{id}`。后端负责在事务中替换购物车，页面不提前清车。收到业务拒绝时保留原购物车，网络超时后需回到首页核对实际状态。个人中心的「最近订单」仍是另一套旧实现，见[后续处理 #86](https://github.com/Endercloud001/yuweiju-takeout/issues/86)。

## 回归测试

[模板行为测试](tests/template.test.cjs) 编译两个 Vue 模板，使用原 Vue、store 和请求模块检查订单行的实际文案、支付按钮、详情路由、取消与催单、再来一单、履约状态刷新和明细展开。旧页面曾把下单时间字符串传给只接收剩余毫秒的 `statusWord`，导致订单行的状态为空。测试应核对具体订单行，不能只匹配顶部标签。

[页面行为测试](tests/pages.test.cjs) 使用模拟微信请求和计时器，覆盖分页、切换标签、空列表、失败重试、请求头、详情读取被拒、页面销毁及跨页导航。归属校验再用隔离后端复核。

[支付页测试](tests/pay.test.cjs)和[模板测试](tests/template.test.cjs)把时间推进到第 15 分整。用微信开发者工具复测时，让另一个客户端在到期前一秒完成模拟支付，三页都应读回状态 2，自动取消请求为 0 次。

在微信开发者工具编译整个小程序，实际检查分页、返回、模拟支付、取消、催单、再来一单和联系商家。比较历史列表与详情的正常图、缺图和加载失败截图。

## 历史金额与图片

列表和详情显示订单保存的 `amount`，详情同时显示已有的 `packAmount`。配送费沿用「以订单合计为准」。测试中的旧订单总额为 19 元，按原值展示，不套用新单公式。

[历史图片展示逻辑](src/historical-image.js) 保留有效的历史 URL。图片为空或加载失败时，两页统一使用本地 [172 × 172 补位图](../static/history-dish-placeholder.png)。复用原图片框、显示模式与样式，不用当前商品图覆盖历史图片。

失败状态与明细和原始地址绑定，换行、换地址或刷新时重置。通过事件节点的 `dataset` 忽略迟到的旧图错误，补位图失败时停止重试。展示逻辑不改接口响应、store 明细、历史图片或金额。

[图片行为测试](tests/images.test.cjs) 在 Vue 模板和生成的微信页面中检查缺图、正常图、重复报错、共用 URL 的两行、迟到错误、刷新与原数据保留。
