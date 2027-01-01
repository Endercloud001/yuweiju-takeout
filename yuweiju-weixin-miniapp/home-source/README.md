# 首页和购物车

在本目录使用 Node 22.x。先运行 `npm ci --no-audit --no-fund`，再运行 `npm run build` 和 `npm test`。

在 [home.js](src/home.js) 修改页面行为。[index.wxml](src/index.wxml) 和 [render.js](src/render.js) 配套维护，[index.wxss](src/index.wxss) 管样式。构建只写 `pages/index/index.*` 四个文件。首页继续复用旧菜单、口味选择和导航，以及原 Vuex 和请求模块。

- 空缓存先读公开营业状态。点「微信登录后点餐」再取店铺地址、目录和本人的购物车。回到首页会重查营业状态。
- 登录失效清除原身份资料。切换账号时，让旧购物车最后返回，新账号的商品、地址和备注仍应独立。
- 失效商品可以逐项移除。进入结算前再读车，核对商品、份数和商品小计。送达时间与配送费在结算页展示。

[页面测试](tests/cart.test.cjs) 运行原 Vue、模板和事件分发。微信开发者工具另查登录、分类、选规格、加减和结算，步骤见[小程序规范](../../docs/standards/miniapp.md)。
