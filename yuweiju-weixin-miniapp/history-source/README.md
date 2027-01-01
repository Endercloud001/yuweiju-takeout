# 订单、模拟支付和个人中心

本包重建 5 页。微信开发者工具仍导入整个小程序。核心交互的入口和复测方法见[小程序规范](../../docs/standards/miniapp.md)。

## 编辑与构建

| 页面 | 模板和样式 | 行为 | 生成目录 |
| --- | --- | --- | --- |
| 历史订单 | [HistoryOrder.vue](src/HistoryOrder.vue) | [history.js](src/history.js) | `pages/historyOrder` |
| 订单详情 | [Details.vue](src/Details.vue) | [details.js](src/details.js) | `pages/details` |
| 模拟支付 | [Pay.vue](src/Pay.vue) | [pay.js](src/pay.js) | `pages/pay` |
| 支付结果 | [Success.vue](src/Success.vue) | [success.js](src/success.js) | `pages/success` |
| 个人中心 | [My.vue](src/My.vue) | [my.js](src/my.js) | `pages/my` |

在源文件保留原有样式作用域，使用 WXSS/CSS。新增交互同时核对模板事件和业务方法。支付页沿用原生导航栏和微信支付单选项。

使用 Node 22.x 和 npm 10。本包与 `checkout-source` 分别安装依赖，避免跨平台复用 `node_modules`。两份锁文件都指定 @dcloudio/uni-template-compiler `2.0.0-22420190823021`、vue-template-compiler `2.6.10`、vue-template-es2015-compiler `1.9.1`、esbuild `0.25.12`。无需 HBuilderX 或完整的 uni CLI。

以下命令在 Bash 中从仓库根目录执行。括号内的命令只在各自包目录中运行。PowerShell 步骤见[小程序规范](../../docs/standards/miniapp.md)。

```sh
(cd yuweiju-weixin-miniapp/history-source && npm ci --no-audit --no-fund && npm run build && npm test)
(cd yuweiju-weixin-miniapp/checkout-source && npm ci --no-audit --no-fund && npm run build && npm test)
node --check yuweiju-weixin-miniapp/pages/pay/index.js && node --check yuweiju-weixin-miniapp/pages/success/index.js && node --check yuweiju-weixin-miniapp/pages/my/my.js
python3 .agents/skills/yuweiju-afk/scripts/check-doc-links.py --root . yuweiju-weixin-miniapp/history-source/README.md docs/standards/miniapp.md
```

[构建器](build.cjs) 从 Vue 模板和对应 JS 生成每页的 JS、WXML、WXSS 和 JSON，共 20 个文件。[构建测试](tests/build.test.cjs) 核对重复编译结果和写入范围，并在临时副本验证源文件确实控制对应页面。

结算页的临时副本默认写入 `.scratch/issue5/`。需要统一存放时，在运行命令前从仓库根执行 `export YUWEIJU_TEST_SCRATCH="$PWD/.scratch/issue6"`。该变量同时设置两包测试的临时目录。

## 兼容性与交互

[局部桥接](src/legacy.js) 复用[结算页适配](../checkout-source/src/legacy.js)，通过 `wx.__webpack_require_UNI_MP_PLUGIN__` 读取原有组件、Vuex 和请求模块。调试时保留共享的 `common/`、`components/` 和 `static/`。

请求带 `authentication`，以 `code === 1` 判断成功，订单归属由后端核对。历史列表的标签为全部、待付款 `1`、已取消 `6`。返回页面时重新取第一页，翻页成功后才前进，失败可重试同页。

详情加载失败、空响应或被拒时清空旧金额和操作。催单只模拟，不向商家推送。接单后如需协商取消，或完成后需要售后帮助，可联系商家。有电话时先确认拨号，缺电话时进入人工客服，返回后仍在原订单。

[倒计时](src/payment-time.js)按北京时间从下单起算 15 分钟。打开已过期的订单时，首次查询就是本次核对。停在倒计时页面时，到期再查一次。列表只设一个计时器，等最近一笔到期。隐藏或卸载时清理计时器。

| 查到的结果 | 顾客看到什么 |
| --- | --- |
| 1 且已过期 | 支付时间已到。详情仍可主动取消 |
| 2 | 等待商户接单。顾客仍可主动取消 |
| 6 | 订单已取消 |
| 查询失败 | 点「重新查询」再试，页面不自动重试或发起取消 |

结算或详情把订单 ID、号码、金额和下单时间交给支付页。确认模拟支付用订单号，连续点击只发起一次。结果不明先查本人原单。已付显示实际履约状态，仍待付且未到期才可重试。支付成功后，[结果页](src/success.js)以查询到的订单为准。

个人中心、历史列表和详情的「再来一单」都只发一次 `POST /user/order/repetition/{id}`，由后端事务替换购物车。拒绝时保留原车。个人中心遇到响应丢失会查车，用户已经离开时不把新页面关掉。

## 回归测试

[模板行为测试](tests/template.test.cjs) 核对订单行文案、支付按钮、详情路由、主动取消、模拟催单、重买、售后说明和明细展开。另用[个人中心测试](tests/my.test.cjs)和[支付结果测试](tests/success.test.cjs)核对入口和返回路径。

[页面行为测试](tests/pages.test.cjs) 使用模拟微信请求和计时器，覆盖分页、切换标签、空列表、失败重试、请求头、详情读取被拒、页面销毁及跨页导航。归属校验再用隔离后端复核。

[支付页测试](tests/pay.test.cjs)和[模板测试](tests/template.test.cjs)把时间推进到第 15 分整。用微信开发者工具复测时，让另一个客户端在到期前一秒完成模拟支付，三页都应读回状态 2，自动取消请求为 0 次。

在微信开发者工具编译整个小程序，实际检查分页、返回、模拟支付、取消、催单、再来一单和联系商家。比较历史列表与详情的正常图、缺图和加载失败截图。

## 历史金额与图片

列表和详情显示订单保存的 `amount`，详情同时显示已有的 `packAmount`。配送费沿用「以订单合计为准」。测试中的旧订单总额为 19 元，按原值展示，不套用新单公式。

[历史图片展示逻辑](src/historical-image.js) 保留有效的历史 URL。图片为空或加载失败时，两页统一使用本地 [172 × 172 补位图](../static/history-dish-placeholder.png)。复用原图片框、显示模式与样式，不用当前商品图覆盖历史图片。

失败状态与明细和原始地址绑定，换行、换地址或刷新时重置。通过事件节点的 `dataset` 忽略迟到的旧图错误，补位图失败时停止重试。展示逻辑不改接口响应、store 明细、历史图片或金额。

[图片行为测试](tests/images.test.cjs) 在 Vue 模板和生成的微信页面中检查缺图、正常图、重复报错、共用 URL 的两行、迟到错误、刷新与原数据保留。
