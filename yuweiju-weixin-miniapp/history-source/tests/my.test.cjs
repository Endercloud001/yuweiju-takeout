const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const compiler = require('vue-template-compiler');
const { harness, order, plain, root, flush } = require('./runtime.cjs');

const wxml = fs.readFileSync(path.join(root, 'pages/my/my.wxml'), 'utf8');
const source = fs.readFileSync(path.join(__dirname, '../src/My.vue'), 'utf8');
const { render } = compiler.compileToFunctions(compiler.parseComponent(source).template.content, { optimize: false });
const cartB = [{ id: 11, dishId: 21, name: '原购物车 B', number: 3, amount: 5 }];
const cartA = [{ id: 12, dishId: 22, name: '重买 A', number: 2, amount: 18 }];
const nodes = tree => [tree, ...(tree.children || []).flatMap(nodes)];

function profile(t, respond) {
  const env = harness('My', { respond });
  env.store.commit('initdishListMut', plain(cartB));
  const page = env.instance();
  t.after(() => page.$destroy());
  function dispatch(method, index = 0, type = 'tap', dataset = {}) {
    page.$options.render.call(page);
    const tag = wxml.match(/<[^>]*data-event-opts="[^"]*"[^>]*>/g).find(tag => tag.includes(method));
    assert.ok(tag?.includes('bind' + type + '="__e"'), method);
    const binding = tag.match(/data-event-opts="{{(.*?)}}"/)[1];
    const eventOpts = vm.runInNewContext('(' + binding + ')', { index, y: 0 });
    env.registrations.at(-1).methods.__e.call({ $vm: page }, { type, currentTarget: { dataset: { ...dataset, eventOpts } } });
  }
  return { ...env, page, dispatch, hook: name => page.$options[name][0].call(page) };
}

for (const outcome of ['成功', '拒绝', '提交前超时', '提交后超时', '超时且回查失败']) {
  test(`#86 车里有 B，重买 A：${outcome}，只提交一次`, async t => {
    let cart = plain(cartB);
    const app = profile(t, request => {
      if (request.url.endsWith('/shoppingCart/clean')) { cart = []; return { code: 1 }; }
      if (request.url.endsWith('/shoppingCart/list')) {
        return outcome === '超时且回查失败' ? new Error('断网') : { code: 1, data: plain(cart) };
      }
      if (request.url.endsWith('/repetition/974')) {
        if (outcome === '拒绝') return { code: 0, msg: '订单不存在' };
        if (outcome === '成功' || outcome === '提交后超时') cart = plain(cartA);
        return outcome === '成功' ? { code: 1 } : new Error('request:fail timeout');
      }
      throw new Error('意外的请求');
    });
    app.page.recentOrdersList = [order(973), order(974)];
    app.store.commit('setToken', 'synthetic-current');
    app.dispatch('oneOrderFun', 1);
    app.dispatch('oneOrderFun', 1); // 首次提交尚未结束。
    await flush();
    const expected = ['POST /user/order/repetition/974'];
    if (outcome.includes('超时')) expected.push('GET /user/shoppingCart/list');
    assert.deepEqual(app.requests.map(r => r.method + ' ' + new URL(r.url).pathname), expected);
    assert.ok(app.requests.every(r => r.header.authentication === 'synthetic-current'));
    assert.deepEqual(cart, outcome === '成功' || outcome === '提交后超时' ? cartA : cartB);
    assert.deepEqual(app.redirects, []);
    if (outcome === '成功') {
      assert.deepEqual(app.navigation, [1]);
      assert.deepEqual(app.toasts, []);
    } else {
      assert.deepEqual(app.navigation, []);
      assert.equal(app.toasts.length, 1);
      assert.match(app.toasts[0], outcome === '拒绝' ? /订单不存在/ : /购物车/);
      assert.deepEqual(plain(app.store.state.orderListData), cart);
    }
  });
}

test('#86 重买成功时首页不在栈内，直接打开首页', async t => {
  const app = profile(t, () => ({ code: 1 }));
  app.context.getCurrentPages = () => [{ route: 'pages/my/my' }];
  app.page.recentOrdersList = [order()];
  app.dispatch('oneOrderFun');
  await flush();
  assert.deepEqual(app.navigation, []);
  assert.deepEqual(app.redirects, ['/pages/index/index']);
});

test('#86 重买期间进入 AI 助手，迟到的成功响应不关闭新页面', async t => {
  let pending;
  const app = profile(t, () => ({ pending: req => { pending = req; } }));
  const stack = app.context.getCurrentPages();
  app.context.getCurrentPages = () => stack;
  app.page.recentOrdersList = [order()];
  app.dispatch('oneOrderFun');
  stack.push({ route: 'pages/ai-assistant/index' });
  pending.success({ data: { code: 1 }, statusCode: 200 });
  await flush();
  assert.deepEqual(app.requests.map(r => r.method + ' ' + new URL(r.url).pathname), ['POST /user/order/repetition/974']);
  assert.deepEqual(app.navigation, []);
  assert.deepEqual(app.redirects, []);
  assert.equal(app.page.reordering, false);
});

test('#86 换账号后旧回查不改新购物车，当前顾客仍能重买', async t => {
  let pending;
  const app = profile(t, request => {
    if (request.url.endsWith('/historyOrders')) {
      const id = request.header.authentication === 'synthetic-next' ? 975 : 974;
      return { code: 1, data: { records: [order(id)], total: 1 } };
    }
    if (request.url.endsWith('/shoppingCart/list')) return { pending: options => { pending = options; } };
    return request.url.endsWith('/repetition/974') ? new Error('request:fail timeout') : { code: 1 };
  });
  await app.hook('onLoad');
  await app.hook('onShow');
  app.dispatch('oneOrderFun');
  await flush();
  app.store.commit('setToken', 'synthetic-next');
  app.store.commit('initdishListMut', []);
  await app.hook('onShow');
  pending.success({ data: { code: 1, data: plain(cartA) }, statusCode: 200 });
  await flush();
  assert.deepEqual(plain(app.store.state.orderListData), []);
  assert.deepEqual(app.toasts, []);
  assert.deepEqual(app.navigation, []);
  app.dispatch('oneOrderFun');
  await flush();
  const writes = app.requests.filter(r => r.method !== 'GET');
  assert.deepEqual(writes.map(r => new URL(r.url).pathname), ['/user/order/repetition/974', '/user/order/repetition/975']);
  assert.equal(writes[1].header.authentication, 'synthetic-next');
  assert.deepEqual(app.navigation, [1]);
});

test('#86 个人中心首屏只读一次，分页、返回刷新和原导航可用', async t => {
  const app = profile(t, req => {
    const records = req.data.page === 1 ? Array.from({ length: 10 }, (_, i) => order(974 + i)) : [order(984)];
    return { code: 1, data: { records, total: 11 } };
  });
  app.store.commit('setBaseUserInfo', { nickName: '合成顾客', gender: 1 });
  await app.hook('onLoad');
  await app.hook('onShow');
  assert.equal(app.page.nickName, '合成顾客');
  app.dispatch('lower', 0, 'scrolltolower');
  await flush();
  assert.equal(app.page.recentOrdersList.length, 11);
  app.dispatch('goOrder');
  await app.hook('onShow');
  assert.equal(app.page.recentOrdersList.length, 10);
  assert.deepEqual(app.requests.map(r => r.data.page), [1, 2, 1]);
  assert.ok(app.requests.every(r => r.url.endsWith('/user/order/historyOrders') && r.method === 'GET'));
  app.dispatch('goDetail', 1);
  assert.equal(app.store.state.addressBackUrl, '/pages/my/my');
  app.dispatch('goAddress');
  app.page.goBack();
  assert.deepEqual(app.redirects, ['/pages/historyOrder/historyOrder', '/pages/details/index?orderId=975',
    '/pages/address/address?form=my', '/pages/index/index']);
});

test('#86 旧单原图加载失败只替换显示，不改历史记录或购物车', t => {
  const app = profile(t);
  const row = order();
  app.page.recentOrdersList = [plain(row)];
  const image = () => nodes(render.call(app.page)).find(n => n.data?.attrs?.['data-history-src']).data.attrs;
  const original = image();
  assert.equal(original.src, row.orderDetailList[0].image);
  app.dispatch('historicalImageError', 0, 'error', {
    historySrc: original.src, historyRow: original['data-history-row']
  });
  assert.equal(image().src, '/static/history-dish-placeholder.png');
  assert.deepEqual(plain(app.page.recentOrdersList), [row]);
  assert.deepEqual(plain(app.store.state.orderListData), cartB);
  assert.equal(app.requests.length, 0);
});
