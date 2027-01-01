const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const compiler = require('vue-template-compiler');
const { harness, order, root, flush } = require('./runtime.cjs');

const source = fs.readFileSync(path.join(__dirname, '../src/Success.vue'), 'utf8');
const { render } = compiler.compileToFunctions(compiler.parseComponent(source).template.content, { optimize: false });
const wxml = fs.readFileSync(path.join(root, 'pages/success/index.wxml'), 'utf8');
const text = node => node.text || (node.children || []).map(text).join('').trim();
const detail = (status, id = 974) => ({
  code: 1, data: { ...order(id, status), estimatedDeliveryTime: '2026-12-31 13:25:00' }
});

function openPage(t, respond) {
  const env = harness('Success', { respond });
  env.store.commit('setArrivalTime', '18:01');
  const page = env.instance();
  t.after(() => page.$destroy());
  const hook = (name, ...args) => page.$options[name][0].apply(page, args);
  return {
    ...env, hook,
    open: () => hook('onLoad', { orderId: '974' }),
    screen: () => text(render.call(page)),
    async tap(method) {
      const tag = wxml.match(/<view\b[^>]*bindtap="__e"[^>]*>/g).find(tag => tag.includes(method));
      assert.ok(tag, method);
      const eventOpts = vm.runInNewContext('(' + tag.match(/data-event-opts="{{(.*?)}}"/)[1] + ')');
      env.registrations.at(-1).methods.__e.call({ $vm: page }, { type: 'tap', currentTarget: { dataset: { eventOpts } } });
      await flush();
    }
  };
}

test('支付结果按当前订单显示模拟支付与待接单，保留两条导航', async t => {
  const app = openPage(t, () => detail(2));
  await app.open();
  app.hook('onShow');
  assert.equal(app.requests.length, 1);
  const [request] = app.requests;
  assert.equal(request.method, 'GET');
  assert.match(request.url, /\/user\/order\/orderDetail\/974$/);
  assert.equal(request.header.authentication, 'synthetic-test-token');
  assert.match(app.screen(), /已模拟支付.*13:25.*等待商户接单/s);
  assert.doesNotMatch(app.screen(), /18:01|备餐/);
  await app.tap('goOrder');
  await app.tap('goIndex');
  assert.deepEqual(app.redirects, ['/pages/details/index?orderId=974', '/pages/index/index?status=不验证']);
});

test('其他订单状态按服务端结果显示，已完成或取消不再预告送达', async t => {
  let status = 1;
  const app = openPage(t, () => detail(status));
  await app.open();
  assert.match(app.screen(), /等待支付/);
  assert.doesNotMatch(app.screen(), /已模拟支付|13:25/);
  for (const [next, label] of [[3, '商家已接单'], [4, '订单派送中'], [5, '订单已完成'], [6, '订单已取消']]) {
    status = next;
    app.hook('onHide');
    await app.hook('onShow');
    assert.ok(app.screen().includes(label));
    assert.doesNotMatch(app.screen(), /等待商户接单/);
    if (status >= 5) assert.doesNotMatch(app.screen(), /13:25/);
    if (status === 6) assert.doesNotMatch(app.screen(), /已模拟支付/);
  }
});

test('失败和异单不冒充成功，重新查询只读原订单', async t => {
  const replies = [new Error('网络超时'), detail(2, 975), { code: 0, msg: '拒绝' }, detail(2)];
  const app = openPage(t, () => replies.shift());
  await app.open();
  for (let i = 0; i < 3; i++) {
    assert.match(app.screen(), /状态未确认.*重新查询/s);
    assert.doesNotMatch(app.screen(), /已模拟支付|13:25|18:01/);
    await app.tap('reload');
  }
  assert.match(app.screen(), /已模拟支付/);
  assert.equal(app.requests.length, 4);
  assert.ok(app.requests.every(r => r.method === 'GET' && r.url.endsWith('/orderDetail/974')));
});

test('离开页面前的迟到结果不能覆盖重进后的当前状态', async t => {
  let pending;
  const app = openPage(t, () => pending ? detail(4) : { pending: req => { pending = req; } });
  const first = app.open();
  app.hook('onHide');
  await app.hook('onShow');
  pending.success({ data: detail(2), statusCode: 200 });
  await first;
  assert.match(app.screen(), /订单派送中/);
  assert.doesNotMatch(app.screen(), /等待商户接单/);
});
