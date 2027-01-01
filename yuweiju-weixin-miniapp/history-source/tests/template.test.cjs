const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const compiler = require('vue-template-compiler');
const vm = require('node:vm');
const { harness, order, plain, flush, root } = require('./runtime.cjs');

// Compile the saved SFC as a Vue VNode tree and run it on the actual old
// Vue/store/API/tools. This exposes row text, conditions, bindings and handlers
// without relying on uni compiler's private generated variable names.
function template(name) {
  const source = fs.readFileSync(path.resolve(__dirname, '../src', name + '.vue'), 'utf8');
  const compiled = compiler.compile(compiler.parseComponent(source).template.content);
  assert.deepEqual(compiled.errors, []);
  const render = new Function(compiled.render);
  return page => render.call(page);
}
function nodes(tree) {
  if (!tree) return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  // Popup slots live on the async placeholder until uni-popup is mounted.
  return [tree, ...nodes(tree.children || tree.asyncMeta?.children)];
}
function text(tree) { return nodes(tree).map(node => node.text || '').join('').trim(); }
function hasClass(node, name) {
  const classes = node.data && [node.data.staticClass, node.data.class].flat(Infinity);
  return (classes || []).some(value => typeof value === 'string' && value.split(/\s+/).includes(name));
}
function byClass(tree, name) { return nodes(tree).filter(node => hasClass(node, name)); }
function button(tree, label) { return nodes(tree).find(node => node.tag === 'button' && text(node) === label); }
function tap(node) {
  assert.ok(node, 'visible tap target');
  assert.equal(typeof node.data.on.tap, 'function');
  return node.data.on.tap({ type: 'tap' });
}
function timeAgo(minutes) {
  // The server returns a wall clock in UTC+8, including on test hosts running in UTC.
  return new Date(Date.now() + 8 * 3600000 - minutes * 60000).toISOString().slice(0, 19).replace('T', ' ');
}

// Exercise both the saved SFC's rendered button and the generated WeChat
// event dispatcher, including the order ID passed by each template.
function reorderTap(env, page, name, entry) {
  if (entry === 'rendered') return tap(button(template(name)(page), '再来一单'));
  page.$options.render.call(page);
  const target = name === 'Details' ? 'pages/details/index.wxml' : 'pages/historyOrder/historyOrder.wxml';
  const wxml = fs.readFileSync(path.join(root, target), 'utf8');
  const tag = [...wxml.matchAll(/<button\b[^>]*>/g)].map(match => match[0]).find(tag => tag.includes('oneMoreOrder'));
  assert.match(tag, /bindtap="__e"/);
  const binding = tag.match(/data-event-opts="{{(.*?)}}"/)[1];
  const eventOpts = vm.runInNewContext('(' + binding + ')', { index: 0, tabNumber: 0 });
  return env.registrations.at(-1).methods.__e.call({ $vm: page }, {
    type: 'tap', currentTarget: { dataset: { eventOpts } }
  });
}

for (const name of ['HistoryOrder', 'Details']) for (const entry of ['rendered', 'generated']) {
  for (const outcome of ['refused', 'success', 'timeout-before-commit', 'timeout-after-commit']) {
    test(`issue55 ${name} ${entry} reorder ${outcome}: one replacement request and actual cart state`, async () => {
      const oldCart = [{ id: 11, dishId: 21, name: '原购物车', number: 3, amount: 5 }];
      const targetCart = [{ id: 12, dishId: 22, name: '目标订单', number: 2, amount: 18 }];
      let cart = plain(oldCart);
      const env = harness(name, { respond: options => {
        if (options.url.endsWith('/shoppingCart/clean')) { cart = []; return { code: 1 }; }
        if (options.url.endsWith('/repetition/974')) {
          if (outcome === 'refused') return { code: 0, msg: '订单不存在' };
          if (outcome !== 'timeout-before-commit') cart = plain(targetCart);
          if (outcome.startsWith('timeout')) return new Error('request:fail timeout');
          return { code: 1 };
        }
        if (options.url.endsWith('/shoppingCart/list')) return { code: 1, data: plain(cart) };
        return { code: 1, data: [] }; // Homepage categories; no login/external calls.
      } });
      const page = env.instance();
      try {
        if (name === 'Details') { page.orderDetailsData = order(); page.loaded = true; }
        else page.recentOrdersList = [order()];
        await reorderTap(env, page, name, entry); await flush();
        assert.deepEqual(env.requests.map(request => [request.method, request.url.replace(/^.*\/user\//, '/user/')]),
          [['POST', '/user/order/repetition/974']], 'no independent clean or other mutation');
        assert.equal(env.requests[0].header.authentication, 'synthetic-test-token');
        assert.deepEqual(cart, outcome === 'success' || outcome === 'timeout-after-commit' ? targetCart : oldCart);
        if (outcome === 'success') {
          assert.equal(env.toasts.length, 0);
          if (name === 'Details') assert.deepEqual(env.redirects, ['/pages/index/index']);
          else assert.deepEqual(env.navigation, [3]);
        } else {
          assert.deepEqual(env.redirects, []); assert.deepEqual(env.navigation, []);
          assert.ok(env.toasts.length, 'failure is visible');
          if (outcome === 'refused') assert.equal(env.toasts.at(-1), '订单不存在');
          else assert.doesNotMatch(env.toasts.join(' '), /未提交|未更改|保持不变|已回滚|exactly.once/i);
        }
        // The actual homepage onShow/init/API/store chain reads the IO fixture's
        // current cart state, including a commit whose response was lost.
        env.capture('pages/index/index.js');
        const home = env.instance(env.load(16).default);
        try {
          env.store.commit('initdishListMut', plain(oldCart));
          home.$options.onShow[0].call(home); await flush();
          assert.ok(env.requests.some(request => request.url.endsWith('/shoppingCart/list') && request.method === 'GET'));
          assert.deepEqual(plain(env.store.state.orderListData), cart);
          assert.equal(env.requests.filter(request => request.url.includes('/repetition/')).length, 1, 'refresh never retries mutation');
        } finally { home.$destroy(); }
      } finally { page.$destroy(); }
    });
  }
  for (const accepted of [true, false]) {
    test(`issue55 ${name} ${entry} disposed late ${accepted ? 'success' : 'refusal'} has no UI side effects`, async () => {
      let pending;
      const env = harness(name, { respond: () => ({ pending: options => { pending = options; } }) });
      const page = env.instance();
      if (name === 'Details') { page.orderDetailsData = order(); page.loaded = true; }
      else page.recentOrdersList = [order()];
      const result = reorderTap(env, page, name, entry);
      page.$destroy();
      pending.success({ data: accepted ? { code: 1 } : { code: 0, msg: '拒绝' }, statusCode: 200 });
      await result; await flush();
      assert.equal(env.requests.length, 1);
      assert.match(env.requests[0].url, /\/repetition\/974$/);
      assert.deepEqual(env.redirects, []); assert.deepEqual(env.navigation, []); assert.deepEqual(env.toasts, []);
    });
  }
}

for (const [age, label, canPay] of [[1, '待付款', true], [20, '支付时间已到', false]]) {
  test(`actual history SFC pending row ${label}: scoped label, bindings and detail route`, async () => {
    const data = { ...order(974, 1), orderTime: timeAgo(age) };
    const env = harness('HistoryOrder', { respond: () => ({ code: 1, data: { records: [data], total: 1 } }) });
    const page = env.instance();
    try {
      await page.$options.onLoad[0].call(page);
      const tree = template('HistoryOrder')(page);
      const rows = byClass(tree, 'order_lists');
      assert.equal(rows.length, page.tabBars.length);
      for (const row of rows) {
        assert.equal(text(byClass(row, 'type')[0]), label); // Never match top tab labels.
        assert.equal(text(byClass(row, 'numAndAum')[0]), '￥19.00共1件');
        assert.equal(nodes(row).find(node => node.tag === 'image').data.attrs.src, data.orderDetailList[0].image);
      }
      tap(byClass(rows[0], 'orderBox')[0]);
      assert.equal(env.redirects.at(-1), '/pages/details/index?orderId=974');
      assert.equal(env.store.state.addressBackUrl, '/pages/historyOrder/historyOrder');
    } finally { page.$destroy(); }
  });
  test(`actual history SFC ${canPay ? 'fresh' : 'expired'} pending payment button and route`, () => {
    const env = harness('HistoryOrder'); const page = env.instance();
    try {
      page.recentOrdersList = [{ ...order(974, 1), orderTime: timeAgo(age) }];
      const row = byClass(template('HistoryOrder')(page), 'order_lists')[0];
      const payment = button(row, '去支付');
      assert.equal(Boolean(payment), canPay);
      if (canPay) {
        tap(payment);
        assert.equal(env.redirects.at(-1), '/pages/details/index?orderId=974');
        assert.equal(env.store.state.addressBackUrl, '/pages/historyOrder/historyOrder');
      }
    } finally { page.$destroy(); }
  });
}

for (const name of ['HistoryOrder', 'Details']) {
  const detail = name === 'Details';
  const pay = detail ? '立即支付' : '去支付';
  const path = detail ? '/user/order/orderDetail/974' : '/user/order/historyOrders';
  const labels = { 1: '支付时间已到', 2: detail ? '等待商户接单' : '待接单', 6: detail ? '订单已取消' : '已取消' };

  for (const result of [1, 2, 6, new Error('断网'), { code: 0, msg: '查询被拒' }]) {
    test(`#82 ${name} 14:59 跨到期只读一次，${labels[result] || result.message || result.msg}`, async t => {
      let now = Date.parse('2026-12-31T12:14:59+08:00');
      let status = 1;
      const env = harness(name, { respond() {
        if (typeof status !== 'number') return status;
        const row = { ...order(974, status), orderTime: '2026-12-31 12:00:00' };
        return { code: 1, data: detail ? row : { records: [row], total: 1 } };
      } });
      env.context.Date = class extends Date { static now() { return now; } };
      const page = env.instance();
      t.after(() => page.$destroy());
      const render = template(name);
      const title = () => text(byClass(render(page), detail ? 'tit' : 'type')[0]);
      await page.$options.onLoad[0].call(page, { orderId: '974' });
      await page.$options.onShow[0].call(page);
      assert.ok(button(render(page), pay));
      assert.equal(env.timers.size, 1);
      const [[id, timer]] = env.timers;
      assert.equal(timer.ms, 1000);
      env.timers.delete(id);
      status = result; // 另一页在最后一秒支付，或查询时仍待付款、已取消、失败。
      now += 1000;
      timer.fn();
      await flush();
      assert.equal(env.requests.length, 2);
      assert.equal(env.timers.size, 0);
      assert.equal(button(render(page), pay), undefined);
      if (typeof result !== 'number') {
        assert.doesNotMatch(title(), /已取消/);
        status = 2;
        await tap(button(render(page), '重新查询'));
        await flush();
        assert.equal(env.requests.length, 3);
      }
      assert.equal(title(), labels[status]);
      assert.equal(env.timers.size, 0);
      for (const request of env.requests) {
        assert.equal(request.method, 'GET');
        assert.equal(new URL(request.url).pathname, path);
        assert.equal(request.header.authentication, 'synthetic-test-token');
      }
    });
  }
}

test('actual SFC onShow refresh renders fulfilment status and clears the pending payment action', async () => {
  let data = { ...order(974, 1), orderTime: timeAgo(1) };
  const env = harness('HistoryOrder', { respond: () => ({ code: 1, data: { records: [data], total: 1 } }) });
  const page = env.instance(); const render = template('HistoryOrder');
  try {
    await page.$options.onLoad[0].call(page); page.$options.onShow[0].call(page);
    assert.ok(button(byClass(render(page), 'order_lists')[0], '去支付'));
    data = order(974, 5);
    await page.$options.onShow[0].call(page);
    const rows = byClass(render(page), 'order_lists');
    for (const row of rows) {
      assert.equal(text(byClass(row, 'type')[0]), '已完成');
      assert.equal(button(row, '去支付'), undefined);
    }
    assert.equal(page.recentOrdersList.length, 1);
    assert.equal(env.requests.length, 2);
  } finally { page.$destroy(); }
});

for (const age of [1, 20]) {
  test(`actual detail SFC ${age < 15 ? 'fresh' : 'expired'} pending countdown and payment route`, async () => {
    const data = { ...order(974, 1), orderTime: timeAgo(age) };
    const env = harness('Details', { respond: options => ({ code: 1, data: options.method === 'GET' ? data : null }) });
    const page = env.instance();
    try {
      await page.$options.onLoad[0].call(page, { orderId: '974' });
      await flush();
      const tree = template('Details')(page);
      assert.equal(Boolean(button(tree, '立即支付')), age < 15);
      assert.ok(button(tree, '取消订单'));
      if (age < 15) {
        assert.match(text(byClass(tree, 'time')[0]), /等待支付：\s*\d{2}:\d{2}/);
        assert.equal(env.timers.size, 1);
        tap(button(tree, '立即支付'));
        assert.equal(env.redirects.at(-1), '/pages/pay/index?orderId=974');
        assert.deepEqual(plain(env.store.state.orderData), { id: 974, orderNumber: data.number, orderAmount: 19, orderTime: data.orderTime });
      } else {
        assert.equal(text(byClass(tree, 'tit')[0]), '支付时间已到');
        assert.equal(env.timers.size, 0);
        assert.deepEqual(env.requests.map(request => request.method), ['GET']);
        page.handlePay(974);
        assert.deepEqual(env.redirects, []);
        await tap(button(tree, '取消订单'));
        assert.deepEqual(env.requests.map(request => request.method), ['GET', 'PUT']);
        assert.match(env.requests[1].url, /\/cancel\/974$/);
      }
    } finally { page.$destroy(); }
  });
}

test('actual detail SFC retains cancellation precedence, status buttons and event arguments', async () => {
  const env = harness('Details', { respond: () => ({ code: 1 }) });
  const page = env.instance(); const render = template('Details');
  try {
    page.loaded = true;
    for (const [status, timeout, labels, title] of [
      [1, false, ['取消订单', '立即支付', '再来一单'], '等待支付'],
      [1, true, ['取消订单', '再来一单'], '支付时间已到'],
      [2, true, ['取消订单', '催单', '再来一单'], '等待商户接单'],
      [3, true, ['协商取消', '再来一单'], '商家已接单'],
      [4, true, ['协商取消', '再来一单'], '订单派送中'],
      [5, false, ['售后说明', '再来一单'], '订单已完成'],
      [6, false, ['再来一单'], '订单已取消'],
      [7, false, [], '']
    ]) {
      page.orderDetailsData = order(974, status); page.timeout = timeout;
      const tree = render(page); const actions = byClass(tree, 'againBtn')[0];
      assert.deepEqual(nodes(actions).filter(node => node.tag === 'button').map(text), labels);
      assert.ok(text(byClass(tree, 'orderInfoTip')[0]).includes(title));
      if (status === 2) {
        await tap(button(actions, '催单'));
        assert.match(env.requests.at(-1).url, /\/reminder\/974$/);
        assert.deepEqual(page.popups.at(-1), ['common', 'open', 'center']);
        await tap(button(actions, '取消订单'));
        assert.match(env.requests.at(-1).url, /\/cancel\/974$/);
        assert.equal(env.requests.at(-1).method, 'PUT');
      }
      if (status === 3 || status === 4) {
        const count = env.requests.length; tap(button(actions, '协商取消'));
        assert.equal(env.requests.length, count);
        assert.match(page.textTip, /联系商家/);
      }
      if (status === 5) {
        const count = env.requests.length;
        tap(button(actions, '售后说明'));
        assert.match(page.textTip, /模拟支付.*没有真实扣款/);
        assert.equal(env.requests.length, count);
        tap(nodes(render(page)).find(node => text(node) === '联系人工客服' && node.data?.on?.tap));
        assert.deepEqual(env.redirects, ['/pages/customer-service/index']);
        assert.deepEqual(env.phones, []);
      }
      if (status === 6) {
        page.orderDetailsData.payStatus = 2;
        assert.match(text(render(page)), /没有真实扣款/);
        assert.doesNotMatch(text(render(page)), /退款成功/);
      }
    }
  } finally { page.$destroy(); }
});

test('actual detail SFC binds persisted amount/image and expands original detail rows', () => {
  const env = harness('Details'); const page = env.instance(); const render = template('Details');
  try {
    page.loaded = true;
    page.orderDetailsData = { ...order(), orderDetailList: [1, 2, 3].map(id => ({ ...order().orderDetailList[0], id, name: '合成' + id })) };
    let tree = render(page);
    assert.equal(text(byClass(tree, 'totalMoney')[0]).replace(/\s/g, ''), '合计￥19');
    assert.equal(byClass(tree, 'type_item').length, 2);
    assert.equal(nodes(tree).find(node => hasClass(node, 'dish_img_url')).data.attrs.src, order().orderDetailList[0].image);
    const expand = nodes(byClass(tree, 'iconUp')[0]).find(node => node.data && node.data.on && node.data.on.tap);
    tap(expand); tree = render(page);
    assert.equal(byClass(tree, 'type_item').length, 3);
    assert.equal(text(byClass(tree, 'iconUp')[0]), '点击收起');
    tap(expand); assert.equal(byClass(render(page), 'type_item').length, 2);
  } finally { page.$destroy(); }
});
