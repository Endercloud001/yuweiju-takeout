const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const compiler = require('vue-template-compiler');
const { harness, order, root, flush } = require('./runtime.cjs');

const source = fs.readFileSync(path.join(root, 'history-source/src/Pay.vue'), 'utf8');
const { render } = compiler.compileToFunctions(compiler.parseComponent(source).template.content, { optimize: false });
const wxml = fs.readFileSync(path.join(root, 'pages/pay/index.wxml'), 'utf8');
const button = wxml.match(/<button\b[^>]*handleSave[^>]*>/)[0];
const eventOpts = vm.runInNewContext('(' + button.match(/data-event-opts="{{(.*?)}}"/)[1] + ')');
const text = node => node.text || (node.children || []).map(text).join('').trim();
const hook = (page, name, ...args) => page.$options[name][0].apply(page, args);
const info = { id: 974, orderNumber: 'synthetic-974', orderAmount: 19, orderTime: '2026-12-31 12:00:00' };
const detail = status => ({ code: 1, data: { ...order(974, status), orderTime: info.orderTime } });

function payment(t, respond, stored = info) {
  const env = harness('Pay', { respond });
  let now = Date.parse('2026-12-31T12:14:59+08:00');
  env.context.Date = class extends Date { static now() { return now; } };
  env.store.commit('setOrderData', { ...stored });
  const page = env.instance();
  t.after(() => page.$destroy());
  return {
    ...env, page,
    advance(ms) { now += ms; },
    async open() {
      await hook(page, 'onLoad', { orderId: '974' });
      await hook(page, 'onShow');
    },
    async expire() {
      assert.equal(env.timers.size, 1);
      const [[id, timer]] = env.timers;
      env.timers.delete(id);
      now += 1000;
      timer.fn();
      await flush();
    },
    async tap() {
      page.$options.render.call(page);
      assert.match(button, /bindtap="__e"/);
      env.registrations.at(-1).methods.__e.call({ $vm: page }, { type: 'tap', currentTarget: { dataset: { eventOpts } } });
      await flush();
    },
    screen: () => text(render.call(page)),
    reads(count) {
      assert.equal(env.requests.length, count);
      for (const request of env.requests) {
        assert.equal(request.method, 'GET');
        assert.match(request.url, /\/user\/order\/orderDetail\/974$/);
        assert.equal(request.header.authentication, 'synthetic-test-token');
      }
      assert.equal(env.timers.size, 0);
    }
  };
}

for (const [status, label] of [[1, '支付时间已到'], [2, '等待商户接单'], [6, '订单已取消']]) {
  test(`#82 14:59 至到期仅查询一次，状态 ${status} 显示${label}，不代付或取消`, async t => {
    const app = payment(t, () => detail(status));
    await app.open();
    assert.match(app.screen(), /支付剩余时间\s*00:01/);
    assert.equal(app.requests.length, 0);
    await app.expire();
    assert.ok(app.screen().includes(label));
    assert.equal(app.screen().includes('已取消'), status === 6);
    assert.match(app.screen(), /查看详情/);
    app.reads(1);
    await app.tap();
    app.reads(1);
    assert.deepEqual(app.redirects, ['/pages/details/index?orderId=974']);
  });
}

for (const failure of [new Error('断网'), { code: 0, msg: '查询失败' }]) {
  test(`#82 到期${failure.message || failure.msg}后手动重新查询，保留已付款结果`, async t => {
    const replies = [failure, detail(2)];
    const app = payment(t, () => replies.shift());
    await app.open();
    await app.expire();
    assert.match(app.screen(), /状态未确认.*重新查询/s);
    assert.doesNotMatch(app.screen(), /已取消|确认支付/);
    app.reads(1);
    await app.tap();
    app.reads(2);
    assert.match(app.screen(), /等待商户接单/);
    assert.deepEqual(app.redirects, []);
  });
}

test('#82 缓存属于另一单时按当前路由查询，不能支付上一单', async t => {
  const app = payment(t, () => detail(2), { ...info, id: 975, orderNumber: 'other-975' });
  await app.open();
  app.reads(1);
  assert.match(app.screen(), /等待商户接单.*synthetic-974/s);
  assert.doesNotMatch(app.screen(), /other-975|确认支付/);
});

test('#82 未到期时用当前登录身份和业务单号模拟支付一次', async t => {
  const app = payment(t, () => ({ code: 1 }));
  await app.open();
  assert.match(app.screen(), /￥\s*19.*余味居.*synthetic-974.*模拟支付.*确认支付/s);
  app.store.commit('setToken', 'synthetic-current');
  await Promise.all([app.tap(), app.tap()]);
  assert.equal(app.requests.length, 1);
  const [request] = app.requests;
  assert.equal(request.method, 'PUT');
  assert.match(request.url, /\/user\/order\/payment$/);
  assert.equal(request.header.authentication, 'synthetic-current');
  assert.deepEqual(request.data, { orderNumber: info.orderNumber, payMethod: 1 });
  assert.deepEqual(app.redirects, ['/pages/success/index?orderId=974']);
  assert.equal(app.timers.size, 0);
});

test('#84 明确拒绝后读回待付，恢复原倒计时，点按后再试一次', async t => {
  const replies = [{ code: 0, msg: '模拟支付被拒绝' }, detail(1), { code: 1 }];
  const app = payment(t, () => replies.shift());
  await app.open();
  await app.tap();
  assert.deepEqual(app.toasts, ['模拟支付被拒绝']);
  assert.deepEqual(app.requests.map(r => r.method), ['PUT', 'GET']);
  assert.match(app.screen(), /00:01.*确认支付/s);
  assert.equal(app.timers.size, 1);
  await app.tap();
  assert.deepEqual(app.requests.map(r => r.method), ['PUT', 'GET', 'PUT']);
  assert.deepEqual(app.requests[2].data, app.requests[0].data);
  assert.deepEqual(app.redirects, ['/pages/success/index?orderId=974']);
});

test('#84 支付回包丢失，核对原单失败后手动查到已付，不再支付', async t => {
  const replies = [new Error('断网'), new Error('读取失败'), detail(2)];
  const app = payment(t, () => replies.shift());
  await app.open();
  await app.tap();
  assert.deepEqual(app.requests.map(r => r.method), ['PUT', 'GET']);
  assert.match(app.requests[1].url, /orderDetail\/974$/);
  assert.match(app.screen(), /状态未确认.*重新查询/s);
  await app.tap();
  assert.deepEqual(app.requests.map(r => r.method), ['PUT', 'GET', 'GET']);
  assert.match(app.screen(), /已模拟支付.*等待商户接单.*查看详情/s);
  assert.equal(app.timers.size, 0);
});

for (const when of ['在后台', '回到前台后']) {
  test('#84 支付请求' + when + '返回，切回时只查原单，不提前重付', async t => {
    let paymentRequest;
    let status = 1;
    const app = payment(t, request => request.method === 'PUT'
      ? { pending: req => { paymentRequest = req; } }
      : detail(status));
    await app.open();
    await app.tap();
    hook(app.page, 'onHide');
    if (when === '回到前台后') {
      await hook(app.page, 'onShow');
      await app.tap();
      assert.equal(app.page.busy, true);
    }
    assert.deepEqual(app.requests.map(r => r.method), ['PUT']);
    status = 2;
    paymentRequest.success({ data: { code: 1 }, statusCode: 200 });
    await flush();
    if (when === '在后台') {
      assert.deepEqual(app.requests.map(r => r.method), ['PUT']);
      await hook(app.page, 'onShow');
    }
    assert.deepEqual(app.requests.map(r => r.method), ['PUT', 'GET']);
    assert.equal(app.page.busy, false);
    assert.match(app.screen(), /已模拟支付.*等待商户接单.*查看详情/s);
    assert.deepEqual(app.redirects, []);
  });
}

test('#84 支付成功但跳转失败，留在原页核对订单并可查看详情', async t => {
  const app = payment(t, request => request.method === 'PUT' ? { code: 1 } : detail(2));
  const redirect = app.wx.redirectTo;
  app.wx.redirectTo = options => options.fail?.({ errMsg: 'redirectTo:fail' });
  await app.open();
  await app.tap();
  assert.deepEqual(app.requests.map(r => r.method), ['PUT', 'GET']);
  assert.equal(app.page.busy, false);
  assert.match(app.screen(), /已模拟支付.*等待商户接单.*查看详情/s);
  app.wx.redirectTo = redirect;
  await app.tap();
  assert.deepEqual(app.redirects, ['/pages/details/index?orderId=974']);
  assert.equal(app.requests.length, 2);
});

test('#84 切回后支付被拒绝，读回待付才恢复倒计时，离开页面后不跳转', async t => {
  let paymentRequest;
  const app = payment(t, request => request.method === 'PUT'
    ? { pending: req => { paymentRequest = req; } }
    : detail(1));
  await app.open();
  await app.tap();
  hook(app.page, 'onHide');
  await hook(app.page, 'onShow');
  assert.match(app.screen(), /支付中/);
  paymentRequest.success({ data: { code: 0, msg: '模拟支付被拒绝' }, statusCode: 200 });
  await flush();
  assert.deepEqual(app.toasts, ['模拟支付被拒绝']);
  assert.match(app.screen(), /00:01.*确认支付/s);
  assert.equal(app.timers.size, 1);
  await app.tap();
  hook(app.page, 'onUnload');
  paymentRequest.success({ data: { code: 1 }, statusCode: 200 });
  await flush();
  assert.deepEqual(app.requests.map(r => r.method), ['PUT', 'GET', 'PUT']);
  assert.deepEqual(app.redirects, []);
  assert.equal(app.timers.size, 0);
});

test('#82 回到支付页时发出的旧查询跨过到期点，再读一次刚支付的订单', async t => {
  let pending;
  const app = payment(t, () => pending ? detail(2) : { pending: options => { pending = options; } });
  await app.open();
  hook(app.page, 'onHide');
  const refresh = hook(app.page, 'onShow');
  app.advance(1500);
  pending.success({ data: detail(1), statusCode: 200 });
  await refresh;
  await flush();
  app.reads(2);
  assert.match(app.screen(), /等待商户接单/);
});

test('#82 隐藏停表，返回后核对原单，卸载忽略迟到响应', async t => {
  let pending;
  const app = payment(t, () => ({ pending: options => { pending = options; } }));
  await app.open();
  assert.equal(app.timers.size, 1);
  hook(app.page, 'onHide');
  app.reads(0);
  const refresh = hook(app.page, 'onShow');
  hook(app.page, 'onUnload');
  pending.success({ data: detail(6), statusCode: 200 });
  await refresh;
  app.reads(1);
  assert.doesNotMatch(app.screen(), /已取消/);
  assert.deepEqual(app.redirects, []);
});
