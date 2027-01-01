const test = require('node:test');
// The required test-before-build sequence must execute this task's current generated page.
test.before(async () => { await require('../build.cjs').compileCheckout(); });
const assert = require('node:assert/strict');
const { harness, plain, root } = require('./legacy-harness.cjs');
const address = { id: 41, provinceName: '测试省', cityName: '测试市', districtName: '测试区', detail: '合成路1号', phone: '15200000001', consignee: '合成收件人', sex: '1', label: '1' };
const cart = [
  { id: 1, name: '测试菜品', number: 2, amount: 12.5, image: '/static/test.png', dishFlavor: '少盐' },
  { id: 2, name: '测试套餐', number: 1, amount: 20, image: '/static/test.png' },
  { id: 3, name: '测试饮料', number: 3, amount: 4, image: '/static/test.png' },
  { id: 4, name: '测试小吃', number: 1, amount: 6, image: '/static/test.png' }
];
function response(options) {
  if (options.url.endsWith('/shoppingCart/list')) return { code: 1, data: plain(cart) };
  if (options.url.endsWith('/addressBook/list')) return { code: 1, data: [address] };
  if (options.url.endsWith('/addressBook/default')) return { code: 1, data: address };
  if (options.url.endsWith('/estimatedDeliveryTime')) return { code: 1, data: '12:30' };
  throw new Error('Unexpected synthetic request ' + options.url);
}
async function checkout(env) {
  env.store.commit('initdishListMut', plain(cart));
  const page = env.instance();
  await env.options.onLoad.call(page);
  await Promise.resolve();
  return page;
}
test('#87 旧地址缺省市区时，确认页只显示已有地址', async () => {
  const env = harness({ respond: response });
  const page = await checkout(env);
  try {
    await page.applyAddress({ ...address, provinceName: null, cityName: null, districtName: null });
    assert.equal(page.address, address.detail);
    assert.equal(page.addressBookId, address.id);
  } finally { page.$destroy(); }
});
test('real generated page registers with old adapter; cart quantities, fees and render stay compatible', async () => {
  const env = harness({ respond: response });
  const page = await checkout(env);
  assert.equal(env.registrations.length, 1);
  assert.equal(typeof env.registrations[0].methods.__e, 'function');
  assert.equal(env.options._scopeId, 'data-v-0ca91b30');
  assert.equal(page.orderDishNumber, 7);
  assert.equal(page.orderDishPrice, 72);
  assert.equal(page.orderDataes.length, 3);
  assert.equal(page.orderDataes[0].number, 2);
  env.options.render.call(page);
  assert.ok(Object.values(page.$mp.data.$root.l0[0]).includes('12.50'));
  assert.equal(Object.values(page.$mp.data.$root).filter(value => value === '72.00').length, 2);
  page.showDisplay = true;
  env.options.render.call(page);
  assert.equal(page.$mp.data.$root.l0.length, 4);
  env.store.commit('initdishListMut', []); page.computOrderInfo();
  assert.equal(page.orderDishNumber, 0); assert.equal(page.orderDishPrice, 0);
  page.$destroy();
});
test('default/selected address and actual old address/remark return handlers share the same store', async () => {
  const env = harness({ respond: response });
  const page = await checkout(env);
  assert.equal(page.addressBookId, 41);
  assert.equal(page.address, '测试省测试市测试区合成路1号');
  assert.equal(env.store.state.arrivals, '12:30');
  page.goAddress();
  assert.equal(env.store.state.addressBackUrl, '/pages/order/index');
  assert.equal(env.redirects.at(-1), '/pages/address/address');
  env.capture('pages/address/address.js');
  const addressScript = env.load(89).default;
  // Locate by the actual emitted Vue options, rather than asserting copied setter logic.
  assert.equal(typeof addressScript.methods.choseAddress, 'function');
  const chosen = { ...address, id: 42, detail: '合成路2号', label: '2' };
  const addressPage = { addressBackUrl: '/pages/order/index', setAddress: value => env.store.commit('setAddress', value) };
  addressScript.methods.choseAddress.call(addressPage, {}, chosen);
  assert.match(env.redirects.at(-1), /^\/pages\/order\/index\?address=/);
  env.capture('pages/remark/index.js');
  const remarkScript = env.load(104).default;
  assert.equal(typeof remarkScript.methods.handleSaveRemark, 'function');
  remarkScript.methods.handleSaveRemark.call({ remark: '合成备注：少辣', setRemark: value => env.store.commit('setRemark', value) });
  const returned = env.instance(); await env.options.onLoad.call(returned);
  assert.equal(returned.addressBookId, 42);
  assert.equal(returned.address, '测试省测试市测试区合成路2号');
  assert.equal(returned.tagLabel, '2');
  assert.equal(returned.remark, '合成备注：少辣');
  returned.goRemark(); assert.equal(env.redirects.at(-1), '/pages/remark/index');
  returned.addressList = []; returned.goAddress(); assert.equal(env.redirects.at(-1), '/pages/addOrEditAddress/addOrEditAddress');
  page.$destroy(); returned.$destroy();
});
test('tableware confirmation/cancel keeps existing behavior', async () => {
  const env = harness({ respond: response }); const page = await checkout(env);
  page.openPopuos('bottom'); assert.equal(page.popupMode, 'bottom');
  page.changeCont('3'); page.handlePiker();
  assert.equal(page.num, 3); assert.equal(page.status, 0); assert.equal(page.tablewareData, '3份'); assert.equal(page.popupMode, '');
  page.changeCont('无需餐具'); page.handlePiker(); assert.equal(page.num, 0); assert.equal(page.tablewareData, '无需餐具');
  page.tableware = ''; page.handleRadio({ detail: { value: '依据餐量提供' } }); page.handlePiker();
  assert.equal(page.status, 1); assert.equal(page.num, 7);
  page.openPopuos('bottom'); page.changeCont('5'); page.closePopup(); assert.equal(page.num, 7);
  page.$destroy();
});
test('submit sends public fields and current authentication, hands order to generated simulated payment', async () => {
  const orderTime = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const order = { id: 501, orderNumber: 'SYNTHETIC-501', orderAmount: 72, orderTime, estimatedDeliveryTime: '2026-10-10 12:35:00' };
  const env = harness({ respond: options => {
    if (options.url.endsWith('/submit')) return { code: 1, data: order };
    if (options.url.endsWith('/payment')) return { code: 1, data: null };
    return response(options);
  } });
  const page = await checkout(env);
  env.store.commit('setToken', 'synthetic-new-token');
  page.remark = '测试备注'; page.status = 1; page.num = 7;
  await page.payOrderHandle();
  const submit = env.requests.find(request => request.url.endsWith('/submit'));
  assert.equal(submit.url, 'http://localhost:8080/user/order/submit'); assert.equal(submit.method, 'POST');
  assert.equal(submit.header.authentication, 'synthetic-new-token');
  assert.equal(submit.header['Content-Type'], 'application/json');
  assert.deepEqual(submit.data, { payMethod: 1, addressBookId: 41, remark: '测试备注', estimatedDeliveryTime: null,
    deliveryStatus: 1, tablewareStatus: 1, tablewareNumber: 7, packAmount: 7, amount: 72 });
  assert.deepEqual(plain(env.store.state.orderData), order); assert.equal(env.store.state.remarkData, '');
  assert.equal(env.store.state.arrivals, '12:35'); assert.equal(env.redirects.at(-1), '/pages/pay/index?orderId=501');
  env.context.module = { exports: {} };
  env.capture('pages/pay/index.js');
  const payment = env.instance(env.context.module.exports.default);
  await payment.$options.onLoad[0].call(payment, { orderId: '501' });
  assert.equal(payment.orderDataInfo.orderAmount, 72);
  await payment.handleSave();
  payment.$destroy();
  const payRequest = env.requests.find(request => request.url.endsWith('/payment'));
  assert.deepEqual(payRequest.data, { orderNumber: 'SYNTHETIC-501', payMethod: 1 });
  assert.equal(payRequest.header.authentication, 'synthetic-new-token');
  assert.equal(env.redirects.at(-1), '/pages/success/index?orderId=501');
  page.$destroy();
});
test('missing address and rejected business/network submit preserve remark/order, unlock and allow retry', async () => {
  let answer = { code: 0, msg: '测试拒绝' };
  const env = harness({ respond: options => options.url.endsWith('/submit') ? answer : response(options) });
  const page = await checkout(env); page.address = '';
  const before = env.requests.length; await page.payOrderHandle(); assert.equal(env.requests.length, before);
  assert.equal(env.toasts.at(-1), '请选择收货地址'); assert.equal(page.isHandlePy, false);
  page.address = '合成地址'; page.remark = '保留备注'; env.store.commit('setRemark', page.remark);
  await page.payOrderHandle(); assert.equal(env.toasts.at(-1), '测试拒绝'); assert.equal(page.isHandlePy, false);
  assert.equal(env.store.state.remarkData, '保留备注'); assert.deepEqual(plain(env.store.state.orderData), {});
  answer = new Error('合成网络失败'); await page.payOrderHandle(); assert.equal(env.toasts.at(-1), '合成网络失败'); assert.equal(page.isHandlePy, false);
  assert.equal(env.redirects.length, 0);
  answer = { code: 1, data: { id: 502, orderAmount: 72 } }; await page.payOrderHandle(); assert.equal(env.redirects.at(-1), '/pages/pay/index?orderId=502');
  page.$destroy();
});
test('in-flight submit prevents duplicate requests; authentication rejection never navigates to payment', async () => {
  let finish;
  const env = harness({ respond: options => options.url.endsWith('/submit') ? { pending: opts => { finish = opts; } } : response(options) });
  const page = await checkout(env); const pending = page.payOrderHandle();
  await page.payOrderHandle(); assert.equal(env.requests.filter(request => request.url.endsWith('/submit')).length, 1);
  finish.success({ data: { code: 401, msg: '合成未登录' } }); await pending;
  assert.equal(page.isHandlePy, false); assert.equal(env.toasts.at(-1), '合成未登录'); assert.equal(env.redirects.length, 0);
  assert.equal(env.requests.at(-1).header.authentication, 'synthetic-test-token');
  page.$destroy();
});
test('unchanged normal login stores token and checkout uses it without a second store', async () => {
  const env = harness({ token: '', respond: options => options.url.endsWith('/user/user/login') ? { code: 1, data: { token: 'synthetic-login-token' } } : response(options) });
  const home = env.load(20).default;
  let initialized = false;
  home.methods.getData.call({
    getShopInfo() {}, token: () => env.store.state.token,
    setBaseUserInfo: user => env.store.commit('setBaseUserInfo', user),
    setToken: token => env.store.commit('setToken', token), init() { initialized = true; }
  });
  await Promise.resolve(); await Promise.resolve();
  assert.equal(initialized, true); assert.equal(env.store.state.token, 'synthetic-login-token');
  assert.equal(env.storage.get('token'), 'synthetic-login-token');
  assert.equal(env.store.state.baseUserInfo.nickName, '合成登录');
  const login = env.requests.find(request => request.url.endsWith('/user/user/login'));
  assert.equal(login.method, 'POST'); assert.deepEqual(login.data, { code: 'synthetic-login-code' });
  const page = await checkout(env);
  const estimate = env.requests.find(request => request.url.endsWith('/estimatedDeliveryTime'));
  assert.equal(estimate.header.authentication, 'synthetic-login-token');
  assert.deepEqual(estimate.data, { addressBookId: 41 });
  page.$destroy();
});
test('no default address remains editable; rejected estimation displays failure and does not forge a time', async () => {
  const env = harness({ respond: options => {
    if (options.url.endsWith('/addressBook/list')) return { code: 1, data: [] };
    if (options.url.endsWith('/addressBook/default')) return { code: 1, data: null };
    if (options.url.endsWith('/estimatedDeliveryTime')) return { code: 0, msg: '合成超出范围' };
    if (options.url.endsWith('/shoppingCart/list')) return { code: 1, data: plain(cart) };
    throw new Error('Unexpected request');
  } });
  const page = await checkout(env); assert.equal(page.address, ''); assert.equal(page.addressBookId, '');
  page.goAddress(); assert.equal(env.redirects.at(-1), '/pages/addOrEditAddress/addOrEditAddress');
  await page.applyAddress(address); assert.equal(page.arrivalTime, '合成超出范围'); assert.equal(env.store.state.arrivals, '合成超出范围');
  page.$destroy();
});

test('checkout refreshes trusted prices, computes cents, and confirms changed price before submitting', async () => {
  let trusted = [{ number: 2, amount: '18.00', dishId: 10 }];
  const env = harness({ respond: options => {
    if (options.url.endsWith('/shoppingCart/list')) return { code: 1, data: plain(trusted) };
    if (options.url.endsWith('/submit')) return { code: 1, data: { id: 700, orderAmount: 40.74, orderNumber: 'synthetic-700' } };
    return response(options);
  } });
  env.store.commit('initdishListMut', [{ number: 2, amount: 1 }]);
  const page = env.instance(); await env.options.onLoad.call(page);
  assert.equal(page.orderDishPrice, 40); assert.equal(page.pricingReady, true);
  trusted = [{ number: 2, amount: '18.37', dishId: 10 }];
  await page.payOrderHandle();
  assert.equal(page.orderDishPrice, 40.74); assert.equal(page.isHandlePy, false);
  assert.equal(env.requests.filter(r => r.url.endsWith('/submit')).length, 0);
  assert.equal(env.toasts.at(-1), '购物车已更新，请确认后再次提交');
  assert.match(page.cartChange, /原有.*18\.00.*现在.*18\.37/);
  await page.payOrderHandle();
  assert.equal(env.store.state.orderData.orderAmount, 40.74);
  assert.equal(env.redirects.at(-1), '/pages/pay/index?orderId=700');
  page.$destroy();
});
const dishA = { id: 1, dishId: 11, name: '鸡排', dishFlavor: '少辣', number: 1, amount: 18 };
const dishB = { ...dishA, id: 2, dishId: 12, name: '炒饭' };
for (const [name, initial, refreshed, amount, change, tableware] of [
  ['同价换菜', [dishA], [dishB], 21, /原有.*鸡排.*现在.*炒饭/],
  ['只换口味', [dishA], [{ ...dishA, dishFlavor: '重辣' }], 21, /原有.*少辣.*现在.*重辣/],
  ['总份数相同，分配不同', [{ ...dishA, number: 2 }, dishB], [dishA, { ...dishB, number: 2 }], 59,
    /原有.*鸡排.*×2.*炒饭.*×1.*现在.*鸡排.*×1.*炒饭.*×2/],
  ['两行调价相抵', [dishA, dishB], [{ ...dishA, amount: 17 }, { ...dishB, amount: 19 }], 40,
    /原有.*18\.00.*18\.00.*现在.*17\.00.*19\.00/],
  ['同编号菜品换套餐', [dishA], [{ ...dishA, dishId: null, setmealId: 11 }], 21, /原有.*菜品.*现在.*套餐/],
  ['按餐量提供的餐具从 1 份变 2 份', [{ ...dishA, amount: 7 }], [{ ...dishB, amount: 3, number: 2 }], 10,
    /原有.*×1.*现在.*×2/, '依据餐量提供'],
  ['餐量改变仍保留手选的 3 份餐具', [{ ...dishA, amount: 7 }], [{ ...dishB, amount: 3, number: 2 }], 10,
    /原有.*×1.*现在.*×2/, '3'],
  ['内容不变', [dishA, dishB], [dishA, dishB], 40],
  ['仅换顺序', [dishA, dishB], [dishB, dishA], 40],
]) {
  test('#87 结算重新报价：' + name, async t => {
    const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
    const compiler = require('vue-template-compiler');
    const source = compiler.parseComponent(fs.readFileSync(path.join(root, 'checkout-source/src/Checkout.vue'), 'utf8'));
    const { render } = compiler.compileToFunctions(source.template.content, { optimize: false });
    const wxml = fs.readFileSync(path.join(root, 'pages/order/index.wxml'), 'utf8');
    const button = wxml.match(/<view\b[^>]*payOrderHandle[^>]*>/)[0];
    const eventOpts = vm.runInNewContext('(' + button.match(/data-event-opts="{{(.*?)}}"/)[1] + ')');
    let items = initial;
    const env = harness({ respond: request => {
      if (request.url.endsWith('/shoppingCart/list')) return { code: 1, data: plain(items) };
      if (request.url.endsWith('/submit')) return { code: 1, data: { id: 8701, orderAmount: amount } };
      return response(request);
    } });
    const page = await checkout(env);
    t.after(() => page.$destroy());
    const submissions = () => env.requests.filter(r => r.url.endsWith('/order/submit'));
    async function tap() {
      env.options.render.call(page);
      env.registrations[0].methods.__e.call({ $vm: page }, { type: 'tap', currentTarget: { dataset: { eventOpts } } });
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.equal(page.orderDishPrice, amount);
    if (tableware) {
      if (tableware === '依据餐量提供') page.handleRadio({ detail: { value: tableware } });
      else page.changeCont(tableware);
      page.handlePiker();
    }
    items = refreshed;
    await tap();
    if (change) {
      assert.equal(submissions().length, 0);
      assert.deepEqual(env.redirects, []);
      assert.equal(page.orderDishPrice, amount);
      assert.deepEqual(plain(page.orderDataes), refreshed);
      assert.match(wxml, /cartChange/);
      assert.match(page.cartChange, change);
      if (tableware === '依据餐量提供') assert.equal(page.tablewareData, '依据餐量提供（2份）');
      const nodes = node => [node, ...(node.children || []).flatMap(nodes)];
      const text = node => nodes(node).map(n => n.text || '').join('').replace(/\s/g, '');
      const tree = render.call(page);
      assert.ok(text(tree).includes(page.cartChange.replace(/\s/g, '')));
      const rows = nodes(tree).filter(n => n.data?.staticClass === 'type_item');
      assert.equal(rows.length, refreshed.length);
      refreshed.forEach((item, index) => {
        const line = text(rows[index]);
        for (const value of [item.name, item.dishFlavor, '×' + item.number, item.amount.toFixed(2)]) {
          assert.ok(line.includes(value), value);
        }
      });
      await tap();
    }
    assert.equal(submissions().length, 1);
    assert.equal(submissions()[0].method, 'POST');
    assert.equal(submissions()[0].data.amount, amount);
    assert.equal(submissions()[0].data.tablewareStatus, tableware === '依据餐量提供' ? 1 : 0);
    assert.equal(submissions()[0].data.tablewareNumber, tableware === '依据餐量提供' ? 2 : Number(tableware || 0));
    assert.deepEqual(env.redirects, ['/pages/pay/index?orderId=8701']);
  });
}

test('failed/empty/malformed trusted cart cannot submit stale cached amount and allows recovery', async () => {
  let trusted = { code: 401, msg: '合成价格读取未登录' };
  const env = harness({ respond: options => options.url.endsWith('/shoppingCart/list') ? trusted : response(options) });
  const page = await checkout(env);
  assert.equal(page.pricingReady, false); assert.equal(page.orderDishPrice, 0);
  for (const data of [[], [{ number: 0, amount: 18 }], [{ number: 1, amount: null }], [{ number: 1, amount: -1 }], [{ number: 2147483647, amount: 18 }]]) {
    trusted = { code: 1, data }; await page.payOrderHandle();
    assert.equal(page.pricingReady, false); assert.equal(page.isHandlePy, false);
  }
  assert.equal(env.requests.filter(r => r.url.endsWith('/submit')).length, 0);
  trusted = { code: 1, data: [{ number: 1, amount: '0.10' }, { number: 1, amount: '0.20' }] };
  await page.refreshCart(); assert.equal(page.orderDishPrice, 4.30); assert.equal(page.pricingReady, true);
  page.$destroy();
});


test('old detail and payment reuse stored amounts even when current checkout policy changes', async () => {
  const env = harness({ respond: response });
  const detail = env.load(51).default;
  const page = env.instance(detail);
  page.orderDetailsData = { id: 974, amount: 19, packAmount: 1, number: 'historical-974', orderTime: '2026-10-01 12:00:00' };
  page.handlePay(974);
  assert.equal(env.store.state.orderData.orderAmount, 19);
  assert.equal(env.redirects.at(-1), '/pages/pay/index?orderId=974');
  page.$destroy();
});

for (const message of ['店铺已打烊，暂时无法下单', '店铺状态读取失败，请稍后再试']) {
  test(`issue57 generated checkout button displays ${message}, preserves form/cart and retries open`, async () => {
    const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
    let open = false;
    const env = harness({ respond: options => {
      if (options.url.endsWith('/submit')) return open
        ? { code: 1, success: true, data: { id: 5701, orderNumber: 'I57', orderAmount: 72 } }
        : { code: 0, success: false, message, msg: message, data: null };
      return response(options);
    } });
    const page = await checkout(env);
    page.remark = '保留打烊备注'; env.store.commit('setRemark', page.remark);
    page.status = 0; page.num = 3; page.tablewareData = '3份';
    const beforeCart = plain(env.store.state.orderListData);
    const beforeAddress = page.address;
    const wxml = fs.readFileSync(path.join(root, 'pages/order/index.wxml'), 'utf8');
    const tag = wxml.match(/<view[^>]*data-event-opts="[^"\n]*payOrderHandle[^"\n]*"[^>]*>/)[0];
    const eventOpts = vm.runInNewContext('(' + tag.match(/data-event-opts="{{(.*?)}}"/)[1] + ')');
    async function tapSubmit() {
      env.registrations[0].methods.__e.call({ $vm: page }, { type: 'tap', currentTarget: { dataset: { eventOpts } } });
      await new Promise(resolve => setImmediate(resolve));
    }
    await tapSubmit();
    assert.equal(env.toasts.at(-1), message); assert.equal(page.isHandlePy, false);
    assert.equal(page.address, beforeAddress); assert.equal(page.addressBookId, 41);
    assert.equal(page.remark, '保留打烊备注'); assert.equal(env.store.state.remarkData, page.remark);
    assert.equal(page.num, 3); assert.equal(page.status, 0); assert.equal(page.tablewareData, '3份');
    assert.deepEqual(plain(env.store.state.orderListData), beforeCart);
    assert.equal(page.orderDishPrice, 72); assert.equal(page.orderDishNumber, 7);
    assert.deepEqual(plain(env.store.state.orderData), {}); assert.equal(env.redirects.length, 0);
    assert.equal(env.requests.some(r => r.url.endsWith('/shoppingCart/clean') || r.url.endsWith('/payment')), false);
    open = true; await tapSubmit();
    assert.equal(env.requests.filter(r => r.url.endsWith('/submit')).length, 2);
    assert.equal(env.redirects.at(-1), '/pages/pay/index?orderId=5701');
    page.$destroy();
  });
}

for (const estimate of ['23:59', '明天 00:15']) {
  test(`issue58 compiled checkout displays server ETA ${estimate} read-only and submits immediate`, async () => {
    const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
    const compiler = require('vue-template-compiler');
    const env = harness({ respond: options => {
      if (options.url.endsWith('/estimatedDeliveryTime')) return { code: 1, data: estimate };
      if (options.url.endsWith('/submit')) return { code: 1, data: { id: 5801, orderAmount: 72 } };
      return response(options);
    } });
    const page = await checkout(env);
    // Render the editable template through the existing Vue compiler against the real generated page instance.
    const source = compiler.parseComponent(fs.readFileSync(path.join(root, 'checkout-source/src/Checkout.vue'), 'utf8'));
    const compiled = compiler.compileToFunctions(source.template.content);
    const tree = compiled.render.call(page);
    function nodes(node) { return [node].concat(...(node.children || []).map(nodes)); }
    const all = nodes(tree);
    const row = all.find(node => node.data && node.data.staticClass === 'bottomTime _div');
    assert.ok(row, 'delivery row renders');
    const deliveryNodes = nodes(row);
    assert.ok(deliveryNodes.some(node => node.text === '立即送出'));
    assert.ok(deliveryNodes.some(node => node.text === '预计送达：' + estimate));
    assert.ok(deliveryNodes.every(node => !node.data || !node.data.on || !Object.keys(node.data.on).length));
    assert.ok(all.every(node => !node.data || node.data.ref !== 'timePopup'));
    assert.ok(deliveryNodes.every(node => !node.data || node.data.staticClass !== 'to_right'));
    // Inspect the actual uni compiled WXML as a tree, including all emitted event/ref attributes.
    const wxml = fs.readFileSync(path.join(root, 'pages/order/index.wxml'), 'utf8');
    const ast = compiler.compile(wxml).ast;
    function elements(node) { return [node].concat(...(node.children || []).filter(child => child.type === 1).map(elements)); }
    const elementsAll = elements(ast);
    const emittedRow = elementsAll.find(node => (node.attrsMap.class || '').split(' ').includes('bottomTime'));
    assert.ok(emittedRow);
    assert.ok(elements(emittedRow).every(node => Object.keys(node.attrsMap).every(name => !name.startsWith('bind') && !name.startsWith('catch') && name !== 'data-event-opts')));
    assert.ok(elementsAll.every(node => node.attrsMap['data-ref'] !== 'timePopup' && node.tag !== 'picker'));
    const button = elementsAll.find(node => (node.attrsMap['data-event-opts'] || '').includes('payOrderHandle'));
    assert.ok(button);
    const eventOpts = vm.runInNewContext('(' + button.attrsMap['data-event-opts'].slice(2, -2) + ')');
    env.registrations[0].methods.__e.call({ $vm: page }, { type: 'tap', currentTarget: { dataset: { eventOpts } } });
    await new Promise(resolve => setImmediate(resolve));
    const submitted = env.requests.find(request => request.url.endsWith('/submit'));
    assert.equal(submitted.data.deliveryStatus, 1);
    assert.equal(submitted.data.estimatedDeliveryTime, null);
    assert.equal(env.redirects.at(-1), '/pages/pay/index?orderId=5801');
    assert.equal(page.timeMode, undefined);
    page.$destroy();
  });
}

for (const reason of ['商品已停售', '商品已删除', '商品或订单金额无效或超出范围']) {
  test(`issue59 real checkout template retains invalid ${reason}, hides trusted total, blocks generated submit then returns to cart`, async () => {
    const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
    const compiler = require('vue-template-compiler');
    const invalid = { id: 59, setmealId: 5901, name: '停售历史套餐', image: '/static/old.png', dishFlavor: '微辣', number: 2, available: false, unavailableReason: reason, amount: null };
    const env = harness({ respond: options => options.url.endsWith('/shoppingCart/list') ? { code: 1, data: [plain(cart[0]), invalid] } : response(options) });
    const page = await checkout(env);
    try {
      assert.equal(page.pricingReady, false);
      const before = plain(env.store.state.orderListData);
      const source = compiler.parseComponent(fs.readFileSync(path.join(root, 'checkout-source/src/Checkout.vue'), 'utf8'));
      const render = compiler.compileToFunctions(source.template.content).render;
      const tree = render.call(page);
      function nodes(node) { return [node].concat(...(node.children || []).map(nodes)); }
      const all = nodes(tree); const text = all.map(n => n.text || '').join('');
      assert.match(text, /停售历史套餐/); assert.match(text, new RegExp(reason)); assert.match(text, /微辣/);
      const totals = all.filter(n => n.data && ['totalMoney', 'order_price'].includes(n.data.staticClass));
      assert.equal(totals.length, 2);
      for (const total of totals) { const text = nodes(total).map(n => n.text || '').join(''); assert.match(text, /--/); assert.doesNotMatch(text, /25|NaN|null/); }
      // Also execute the actual MP render, which must never dereference null.toFixed.
      env.options.render.call(page);
      const wxml = fs.readFileSync(path.join(root,'pages/order/index.wxml'),'utf8');
      const tag = [...wxml.matchAll(/<view\b[^>]*>/g)].map(m=>m[0]).find(t=>t.includes('payOrderHandle'));
      const eventOpts = vm.runInNewContext('('+tag.match(/data-event-opts="{{(.*?)}}"/)[1]+')');
      env.registrations[0].methods.__e.call({ $vm: page }, { type:'tap',currentTarget:{dataset:{eventOpts}} });
      await new Promise(resolve=>setImmediate(resolve));
      assert.ok(!env.requests.some(r=>/submit|clean/.test(r.url)));
      assert.deepEqual(plain(env.store.state.orderListData),before);
      assert.deepEqual(env.redirects,[]);
      const recovery = all.find(n=>n.data?.staticClass==='cart-problem'); assert.ok(recovery);
      recovery.data.on.tap({type:'tap'});
      assert.equal(env.redirects.at(-1),'/pages/index/index');
    } finally { page.$destroy(); }
  });
}

for (const meal of [false,true]) test(`#60 real zero-price ${meal?'setmeal':'dish'} checkout keeps trusted fees and submits`,async()=>{
  const zero=[{id:601,[meal?'setmealId':'dishId']:602,name:'零价目录',number:1,amount:'0.00',available:true}];
  const env=harness({respond:options=>{
    if(options.url.endsWith('/shoppingCart/list'))return {code:1,data:plain(zero)};
    if(options.url.endsWith('/submit'))return {code:1,data:{id:603,orderAmount:3,orderNumber:'synthetic-60-zero'}};
    return response(options);
  }});
  env.store.commit('initdishListMut',plain(zero));
  const page=env.instance();
  try{
    await env.options.onLoad.call(page);
    assert.equal(page.pricingReady,true);assert.equal(page.orderDishNumber,1);assert.equal(page.orderDishPrice,3);
    env.options.render.call(page);
    assert.ok(Object.values(page.$mp.data.$root).includes('3.00'));
    await page.payOrderHandle();
    const submitted=env.requests.filter(r=>r.url.endsWith('/submit'));
    assert.equal(submitted.length,1);assert.equal(submitted[0].data.amount,3);assert.equal(submitted[0].data.packAmount,1);
    assert.equal(env.store.state.orderData.orderAmount,3);
    assert.equal(env.redirects.at(-1),'/pages/pay/index?orderId=603');
  }finally{page.$destroy();}
});
