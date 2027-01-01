const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const compiler = require('vue-template-compiler');
const { harness, plain, root } = require('../../checkout-source/tests/legacy-harness.cjs');
const { build } = require('../build.cjs');
// Keep test-before-build invocations on the saved source, as checkout-source does.
test.before(async () => { await build(); });
const flush = () => new Promise(resolve => setImmediate(resolve));
// Render the actual native WXML as Vue VNodes: only platform loop/condition/attribute
// syntax is translated. Keep original event-opts and dispatch through uni's real __e.
// shortcut: translates this page's native directive subset; extend when the page adds new directives.
function nativeTemplate(wxml) {
  const converted = wxml.replace(/<[^/!](?:"[^"]*"|'[^']*'|[^'">])*>/g, tag => {
    const loop = tag.match(/wx:for="{{(.*?)}}"/);
    if (loop) {
      const item = tag.match(/wx:for-item="(.*?)"/)?.[1] || 'item';
      const index = tag.match(/wx:for-index="(.*?)"/)?.[1] || 'index';
      tag = tag.replace(/wx:for="{{.*?}}"/, `v-for="(${item}, ${index}) in ${loop[1]}"`).replace(/wx:for-(item|index)=".*?"/g, '').replace(/wx:key=".*?"/g, '');
    }
    return tag.replace(/wx:if=/g, 'v-if=').replace(/wx:else/g, 'v-else').replace(/([\w:-]+)="{{(.*?)}}"/g, (_, attr, expr) => `${attr.startsWith('v-') ? attr : ':' + attr}="${expr.replace(/"/g, '&quot;')}"`);
  });
  const compiled = compiler.compile(converted);
  assert.deepEqual(compiled.errors, []);
  return new Function(compiled.render);
}
function nodes(tree) {
  if (!tree) return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (tree.data?.attrs?.hidden) return [];
  return [tree, ...nodes(tree.children)];
}
const text = tree => nodes(tree).map(node => node.text || '').join('');
const byClass = (tree, name) => nodes(tree).filter(node => String(node.data?.staticClass || '').split(' ').includes(name));
function tap(env, page, node) {
  assert.ok(node, 'native template target exists');
  const opts = node.data.attrs['data-event-opts'];
  assert.ok(opts, 'actual template event binding');
  return env.registrations.at(-1).methods.__e.call({ $vm: page }, { type: 'tap', currentTarget: { dataset: { eventOpts: opts } }, stopPropagation() {} });
}
function home(options) {
  const env = harness(options);
  env.wx.navigateTo = options => { env.redirects.push(options.url); options.success?.({ errMsg: 'navigateTo:ok' }); };
  env.capture('pages/index/index.js');
  const page = env.instance(env.load(16).default);
  // WXML property lookup is null-safe; Vue render needs neutral hidden-popover data.
  page.moreNormDishdata = {}; page.moreNormdata = []; page.dishDetailes = { type: 1, price: 0, flavors: [] };
  const render = nativeTemplate(fs.readFileSync(path.join(root, 'pages/index/index.wxml'), 'utf8'));
  function tree() { page.$options.render.call(page); Object.assign(page, page.$mp.data); return render.call(page); }
  return { env, page, tree };
}
const A = { id: 1, dishId: 11, name: '历史A', image: '/static/imgDefault.png', dishFlavor: '微辣', number: 2, amount: 18, available: true };
test('#91 首页电话和详情一致，空号走客服，有号保留电话弹窗', () => {
  const { env, page, tree } = home({ respond: () => ({ code: 1, data: [] }) });
  const opened = [];
  page.$refs.phone = { $refs: { popup: { open: type => opened.push(type) } } };
  try {
    tap(env, page, byClass(tree(), 'phone')[0]);
    assert.deepEqual(env.redirects, ['/pages/customer-service/index']);
    assert.deepEqual(opened, []);
    page.phoneData = '400-000-0000';
    tap(env, page, byClass(tree(), 'phone')[0]);
    assert.deepEqual(opened, ['bottom']);
    assert.equal(env.redirects.length, 1);
  } finally { page.$destroy(); }
});
const B = { id: 2, setmealId: 12, name: '历史B', image: '/static/imgDefault.png', dishFlavor: '', number: 2, amount: null, available: false, unavailableReason: '商品已删除' };
for (const meal of [false, true]) for (const reason of ['商品已停售', '商品已删除', '商品或订单金额无效或超出范围']) test(`native cart ${meal ? 'setmeal' : 'dish'} ${reason}: retained rows, no trusted subtotal, event-bound owned removal then checkout`, async () => {
  let cart = [plain(A), { ...plain(B), setmealId: meal ? 12 : null, dishId: meal ? null : 12, dishFlavor: meal ? '' : '重辣', unavailableReason: reason }];
  const { env, page, tree } = home({ respond: options => {
    if (options.url.endsWith('/shoppingCart/sub')) {
      assert.equal(options.data[meal ? 'setmealId' : 'dishId'], 12); assert.equal(options.data.dishFlavor, meal ? '' : '重辣');
      if (--cart[1].number === 0) cart.pop();
    }
    return { code: 1, data: plain(cart) };
  } });
  try {
    await page.getTableOrderDishListes(); page.openOrderCartList = true;
    let rendered = tree();
    assert.equal(byClass(rendered, 'cart-invalid-reason').length, 1);
    assert.match(text(rendered), new RegExp(reason));
    assert.match(text(rendered), /历史A/); assert.match(text(rendered), /历史B/);
    assert.match(text(byClass(rendered, 'order_price')), /待恢复/);
    assert.doesNotMatch(text(byClass(rendered, 'order_price')), /36|0\.00/);
    assert.equal(byClass(rendered, 'dish_number').at(-1).children[0].text, '2');
    assert.equal(byClass(rendered, 'clear').length, 0);
    assert.equal(byClass(rendered, 'dish_add').length, 1, 'invalid B cannot be incremented');
    tap(env, page, byClass(rendered, 'order_but').at(-1)); await flush();
    assert.deepEqual(env.redirects, []); assert.equal(cart.length, 2);
    for (let remaining = 1; remaining >= 0; remaining--) {
      tap(env, page, byClass(tree(), 'dish_red').at(-1)); await flush();
      assert.equal(cart.length, remaining ? 2 : 1);
      if (remaining) assert.equal(env.store.state.orderListData[1].number, 1);
    }
    assert.deepEqual(plain(env.store.state.orderListData), [A]);
    assert.match(text(byClass(tree(), 'order_price')), /36\.00/);
    tap(env, page, byClass(tree(), 'order_but').at(-1)); await flush();
    assert.deepEqual(env.redirects, ['/pages/order/index']);
    assert.equal(env.requests.filter(r => r.method === 'POST').length, 2);
    assert.ok(env.requests.every(r => r.header.authentication === 'synthetic-test-token'));
    assert.ok(!env.requests.some(r => /clean|submit/.test(r.url)));
  } finally { page.$destroy(); }
});
test('native network failure retains cart but hides stale subtotal/blocks navigation; empty retry stays empty', async () => {
  let answer = { code: 1, data: [A] };
  const { env, page, tree } = home({ respond: () => answer });
  try {
    await page.getTableOrderDishListes(); answer = new Error('offline');
    await page.getTableOrderDishListes();
    assert.deepEqual(plain(env.store.state.orderListData), [A]);
    assert.match(text(byClass(tree(), 'order_price')), /待恢复/);
    tap(env, page, byClass(tree(), 'order_but').at(-1)); await flush();
    assert.deepEqual(env.redirects, []); assert.ok(env.toasts.length);
    answer = { code: 1, data: [] }; await page.getTableOrderDishListes();
    assert.match(text(byClass(tree(), 'order_price')), /0/);
    assert.deepEqual(plain(env.store.state.orderListData), []);
  } finally { page.$destroy(); }
});
test('homepage build is deterministic, edits affect exact generated page; shared runtime remains byte-identical', async () => {
  const shared = ['common/vendor.js','common/runtime.js','common/main.js','app.js','app.json'].map(name => [name, fs.readFileSync(path.join(root,name))]);
  const first = await build(); assert.deepEqual(await build(), first);
  for (const [name, bytes] of shared) assert.ok(bytes.equals(fs.readFileSync(path.join(root,name))));
  const scratch = path.resolve(root, '../.scratch/issue59'); fs.mkdirSync(scratch,{recursive:true});
  const dir = fs.mkdtempSync(path.join(scratch,'home-edit-')); fs.cpSync(path.resolve(__dirname,'../src'),path.join(dir,'src'),{recursive:true});
  const source = path.join(dir,'src/index.wxml'); fs.writeFileSync(source,fs.readFileSync(source,'utf8').replace('待恢复','等待移除探针'));
  const edited = await build({sourceDir:path.join(dir,'src'),outDir:path.join(dir,'out')});
  assert.notEqual(edited['index.wxml'],first['index.wxml']);
  assert.match(edited['index.wxml'],/等待移除探针/);
});

test('pre-fix legacy module reproduces partial-looking subtotal and unguarded checkout (regression control)', () => {
  const env = harness(); env.wx.navigateTo = options => env.redirects.push(options.url);
  const page = env.instance(env.load(20).default);
  try {
    env.store.commit('initdishListMut',[plain(A),plain(B)]); page.computOrderInfo();
    assert.equal(page.orderDishPrice,36,'old null coercion silently excludes invalid B');
    page.goOrder(); assert.deepEqual(env.redirects,['/pages/order/index'],'old consumer allowed checkout');
  } finally { page.$destroy(); }
});

test('homepage native catalog/menu/specification bindings retain authenticated legacy add and navigation', async () => {
  const categories = [{id:101,type:1,name:'菜品'},{id:102,type:2,name:'套餐'}];
  const flavored = {id:11,name:'口味菜品',image:'/static/imgDefault.png',price:18,description:'旧目录',flavors:[{name:'辣度',value:'["微辣","重辣"]'}]};
  const meal = {id:12,name:'目录套餐',image:'/static/imgDefault.png',price:9,flavors:[]};
  let cart = [];
  const { env,page,tree } = home({respond:options=> {
    if(options.url.endsWith('/category/list')) return {code:1,data:categories};
    if(options.url.endsWith('/dish/list')) return {code:1,data:[flavored]};
    if(options.url.endsWith('/setmeal/list')) return {code:1,data:[meal]};
    if(options.url.endsWith('/shoppingCart/add')) {
      assert.equal(options.data.dishId,11);assert.equal(options.data.dishFlavor,'微辣');
      cart=[plain(A)];
    }
    return {code:1,data:plain(cart)};
  }});
  try {
    page.$options.onShow[0].call(page);await flush();await flush();
    assert.equal(page.typeListData.length,2);assert.equal(page.dishListItems[0].name,'口味菜品');
    assert.match(text(tree()),/余味居/);assert.match(text(tree()),/选择规格/);
    tap(env,page,byClass(tree(),'check_but')[0]);
    assert.equal(page.openMoreNormPop,true);assert.deepEqual(plain(page.flavorDataes),['微辣']);
    tap(env,page,byClass(tree(),'dish_card_add').find(n=>text(n)==='加入购物车'));await flush();await flush();
    assert.deepEqual(plain(env.store.state.orderListData),[A]);
    assert.ok(env.requests.find(r=>r.url.endsWith('/shoppingCart/add')).header.authentication);
    // Menu switch goes through the existing native event-opts and legacy API/store.
    page.arr=[0,100]; page.menuHeight=200;page.menuItemHeight=50;
    const menu=nodes(tree()).find(n=>n.tag==='view' && n.data?.attrs?.['data-event-opts']?.[0]?.[1]?.[0]?.[0]==='swichMenu' && text(n)==='套餐');
    tap(env,page,menu);await flush();await flush();
    assert.equal(page.dishListItems[0].type,2);assert.equal(page.dishListItems[0].name,'目录套餐');
    assert.ok(env.requests.some(r=>r.url.endsWith('/setmeal/list') && r.data.categoryId===102));
    tap(env,page,byClass(tree(),'order_but').at(-1));await flush();
    assert.deepEqual(env.redirects,['/pages/order/index']);
  } finally {page.$destroy();}
});

for (const meal of [false,true]) test(`native ${meal?'setmeal':'dish'} detail popup preserves visible add event (scope regression)`,async()=>{
  const item={id:meal?12:11,name:'详情商品',image:'/static/imgDefault.png',price:18,flavors:[]};
  let cart=[meal?{...plain(A),dishId:null,setmealId:12}:plain(A)];
  const {env,page,tree}=home({respond:options=>{
    if(options.url.endsWith('/category/list'))return {code:1,data:[{id:101,name:'目录',type:meal?2:1}]};
    if(/\/(dish|setmeal)\/list$/.test(options.url))return {code:1,data:[item]};
    if(options.url.includes('/setmeal/dish/'))return {code:1,data:[]};
    if(options.url.endsWith('/shoppingCart/add')){
      assert.equal(options.data[meal?'setmealId':'dishId'],item.id);cart[0].number++;
    }
    return {code:1,data:plain(cart)};
  }});
  try{
    page.$options.onShow[0].call(page);await flush();await flush();
    tap(env,page,byClass(tree(),'dish_img')[0]);await flush();
    assert.equal(page.openDetailPop,true);
    const popup=byClass(tree(),'dish_detail_pop')[0];assert.ok(popup);
    const add=byClass(popup,'dish_add')[0];assert.ok(add,'normal catalog detail add remains visible');
    tap(env,page,add);await flush();await flush();
    assert.equal(env.store.state.orderListData[0].number,3);
    assert.equal(page.dishDetailes.dishNumber,3);
    assert.equal(env.requests.filter(r=>r.url.endsWith('/shoppingCart/add')).length,1);
    assert.ok(!env.requests.some(r=>/clean|submit/.test(r.url)));
  }finally{page.$destroy();}
});

for (const meal of [false,true]) test(`#60 native zero-price ${meal?'independent setmeal':'dish'} catalog and cart allow checkout`,async()=>{
  const item={id:meal?602:601,name:'零价目录',image:'/static/imgDefault.png',price:0,flavors:[]};
  let cart=[];
  const {env,page,tree}=home({respond:options=>{
    if(options.url.endsWith('/category/list'))return {code:1,data:[{id:600,name:'零价分类',type:meal?2:1}]};
    if(/\/(dish|setmeal)\/list$/.test(options.url))return {code:1,data:[item]};
    if(options.url.includes('/setmeal/dish/'))return {code:1,data:[{id:603,name:'存在的停售组成菜',copies:3,image:'/static/imgDefault.png'}]};
    if(options.url.endsWith('/shoppingCart/add')){
      assert.equal(options.data[meal?'setmealId':'dishId'],item.id);
      cart=[{id:604,[meal?'setmealId':'dishId']:item.id,name:item.name,number:1,amount:0,available:true}];
    }
    return {code:1,data:plain(cart)};
  }});
  try{
    page.$options.onShow[0].call(page);await flush();await flush();
    assert.equal(page.dishListItems[0].price,0);
    assert.match(text(byClass(tree(),'dish_price')),/￥\s*0/);
    tap(env,page,byClass(tree(),'dish_name')[0]);await flush();
    if(meal){assert.match(text(byClass(tree(),'dish_items')),/存在的停售组成菜\s*X3/);}
    const popup=byClass(tree(),'dish_detail_pop')[0];
    tap(env,page,byClass(popup,'dish_card_add')[0]);await flush();await flush();
    assert.equal(env.store.state.orderListData[0].amount,0);
    assert.equal(env.store.state.orderListData[0].available,true);
    assert.equal(byClass(tree(),'cart-invalid-reason').length,0);
    assert.doesNotMatch(text(byClass(tree(),'order_price')),/待恢复/);
    tap(env,page,byClass(tree(),'order_but').at(-1));await flush();
    assert.deepEqual(env.redirects,['/pages/order/index']);
    assert.ok(env.requests.every(r=>r.header.authentication==='synthetic-test-token'));
  }finally{page.$destroy();}
});

for (const firstType of [1, 2]) {
  test('#61 首页按分类返回顺序展示，类型 ' + firstType + ' 在首位时仍能切换菜品和套餐', async t => {
    const categories = [
      { id: 61101, type: firstType, name: '改名后的分类', sort: 1 },
      { id: 61102, type: 3 - firstType, name: '改型后上架', sort: 9 }
    ];
    const { env, page, tree } = home({ respond: request => {
      if (request.url.endsWith('/shop/info')) return { code: 1, data: { status: 1 } };
      if (request.url.endsWith('/category/list')) return { code: 1, data: plain(categories) };
      if (request.url.endsWith('/shoppingCart/list')) return { code: 1, data: [] };
      const category = categories.find(item => item.id === request.data.categoryId);
      assert.ok(category, '应按当前分类 ID 取商品');
      return { code: 1, data: [{ id: category.id + 100, name: category.name + '商品',
        price: 3, image: '/static/imgDefault.png', flavors: [] }] };
    } });
    t.after(() => page.$destroy());

    page.$options.onShow[0].call(page);
    await flush();
    assert.deepEqual(plain(page.typeListData), categories);
    assert.equal(page.dishListItems[0].type, firstType);
    assert.match(text(tree()), /改名后的分类商品/);

    page.arr = [0, 100];
    page.menuHeight = 200;
    page.menuItemHeight = 50;
    const menu = nodes(tree()).find(node => node.tag === 'view' && text(node) === categories[1].name &&
      node.data?.attrs?.['data-event-opts']?.[0]?.[1]?.[0]?.[0] === 'swichMenu');
    tap(env, page, menu);
    await flush();
    assert.equal(page.dishListItems[0].type, categories[1].type);
    assert.match(text(tree()), /改型后上架商品/);
    const reads = env.requests.filter(r => /\/(dish|setmeal)\/list$/.test(r.url));
    assert.deepEqual(reads.map(r => [new URL(r.url).pathname, r.data.categoryId]),
      categories.map(c => [c.type === 1 ? '/user/dish/list' : '/user/setmeal/list', c.id]));
    assert.ok(env.requests.every(r => r.method === 'GET' && r.header.authentication === 'synthetic-test-token'));
  });
}

test('#89 空缓存只读公开状态，点击登录后才带上新身份读地址', async t => {
  const { page, env, tree } = home({ token: '', respond: r => {
    if (r.url.endsWith('/shop/status')) return { code: 1, data: 1 };
    if (r.url.endsWith('/user/login')) return { code: 1, data: { token: 'new-session' } };
    if (r.url.endsWith('/shop/info')) return { code: 1, data: { status: 0, address: '合成地址' } };
    return { code: 1, data: [] };
  } });
  t.after(() => page.$destroy());
  page.$options.onShow[0].call(page);
  await flush();
  assert.deepEqual(env.requests.map(r => new URL(r.url).pathname), ['/user/shop/status']);
  assert.match(text(tree()), /营业中/);
  assert.doesNotMatch(text(tree()), /1\.5km|12min|打样|预约/);
  tap(env, page, byClass(tree(), 'shop-login')[0]);
  await flush();
  const reads = env.requests.filter(r => r.url.endsWith('/shop/info'));
  assert.deepEqual(reads.map(r => r.header.authentication), ['new-session']);
  assert.match(text(tree()), /打烊/);
  assert.match(text(tree()), /合成地址/);
  assert.equal(env.store.state.shopStatus, 0);
  assert.equal(env.storage.get('baseUserInfo').nickName, '合成登录');
});

test('#89 失效身份回到登录入口，登录失败保留重试，成功后可点餐', async t => {
  let login = 0;
  const { page, env, tree } = home({ respond: r => {
    if (r.url.endsWith('/shop/status')) return { code: 1, data: 1 };
    if (r.url.endsWith('/user/login')) return ++login === 1 ? { code: 0, msg: '登录失败' } : { code: 1, data: { token: 'new-session' } };
    if (r.url.endsWith('/shop/info')) return r.header.authentication === 'new-session'
      ? { code: 1, data: { status: 1, address: '营业地址' } } : { code: 0, msg: '登录已失效' };
    return { code: 1, data: [] };
  } });
  t.after(() => page.$destroy());
  page.$options.onShow[0].call(page);
  await flush();
  assert.equal(env.storage.get('token'), '');
  assert.match(text(tree()), /营业中/);
  assert.equal(env.requests.some(r => r.url.endsWith('/shoppingCart/list')), false);
  for (let i = 0; i < 2; i++) {
    const loginButton = byClass(tree(), 'shop-login')[0];
    tap(env, page, loginButton);
    tap(env, page, loginButton);
    await flush();
  }
  assert.equal(login, 2);
  assert.equal(env.storage.get('token'), 'new-session');
  assert.equal(byClass(tree(), 'shop-login').length, 0);
  assert.match(text(tree()), /营业地址/);
  assert.equal(env.requests.filter(r => r.url.endsWith('/shoppingCart/list')).length, 1);
});

test('#89 状态读失败显示未知，可重试，晚到的旧结果不会覆盖返回首页后的打烊', async t => {
  let first, read = 0;
  const { page, env, tree } = home({ respond: r => {
    if (r.url.endsWith('/shop/info')) {
      read++;
      if (read === 1) return { pending: req => { first = req; } };
      if (read === 2) return new Error('offline');
      return { code: 1, data: { status: 0, address: '新地址' } };
    }
    if (r.url.endsWith('/shop/status')) return { code: 1, data: 99 };
    return { code: 1, data: [] };
  } });
  t.after(() => page.$destroy());
  page.$options.onShow[0].call(page);
  await flush();
  page.$options.onShow[0].call(page);
  await flush();
  assert.equal(page.shopStatus, null);
  assert.match(text(tree()), /未知/);
  assert.doesNotMatch(text(tree()), /休息中|已打烊/);
  assert.equal(env.storage.get('token'), 'synthetic-test-token');
  tap(env, page, byClass(tree(), 'shop-retry')[0]);
  await flush();
  first.success({ data: { code: 1, data: { status: 1, address: '旧地址' } }, statusCode: 200 });
  await flush();
  assert.equal(page.shopStatus, 0);
  assert.equal(page.shopAddress, '新地址');
  assert.doesNotMatch(text(tree()), /旧地址/);
});

test('#89 登录失效清除收货资料，重新登录后结算使用新顾客的默认地址', async t => {
  const address = { id: 22, consignee: '新顾客', phone: '新号码', detail: '新地址', label: 1 };
  const { page, env, tree } = home({ respond: r => {
    if (r.url.endsWith('/shop/info')) return r.header.authentication === 'new-session'
      ? { code: 1, data: { status: 1 } } : { code: 0, msg: '登录已失效' };
    if (r.url.endsWith('/shop/status')) return { code: 1, data: 1 };
    if (r.url.endsWith('/user/login')) return { code: 1, data: { token: 'new-session' } };
    if (r.url.endsWith('/shoppingCart/list')) return { code: 1, data: [plain(A)] };
    if (r.url.endsWith('/addressBook/default')) return { code: 1, data: address };
    return { code: 1, data: [] };
  } });
  t.after(() => page.$destroy());
  env.store.commit('setAddress', { id: 11, detail: '原地址', phone: '原号码' });
  env.store.commit('setRemark', '原备注');
  env.store.commit('setOrderData', { id: 11 });
  env.store.commit('initdishListMut', [plain(B)]);
  page.openOrderCartList = true;
  await page.getShopInfo();
  assert.equal(page.openOrderCartList, false);
  assert.deepEqual(plain(env.store.state.orderListData), []);
  assert.equal(env.storage.get('baseUserInfo'), '');
  assert.deepEqual(plain(env.store.state.orderData), {});
  tap(env, page, byClass(tree(), 'shop-login')[0]);
  await flush();
  assert.equal(env.storage.get('baseUserInfo').nickName, '合成登录');
  assert.equal(env.store.state.baseUserInfo.nickName, '合成登录');
  const checkout = env.instance();
  t.after(() => checkout.$destroy());
  await checkout.$options.onLoad[0].call(checkout);
  assert.equal(checkout.addressBookId, 22);
  assert.equal(checkout.phoneNumber, '新号码');
  assert.equal(checkout.remark, '');
  const reads = env.requests.filter(r => r.url.endsWith('/addressBook/default'));
  assert.deepEqual(reads.map(r => r.header.authentication), ['new-session']);
});

test('#89 旧购物车迟到不能覆盖新顾客的商品或触发旧结算跳转', async t => {
  let first;
  const { page, env, tree } = home({ respond: r => {
    if (r.url.endsWith('/shoppingCart/list')) return r.header.authentication === 'new-session'
      ? { code: 1, data: [plain(A)] } : { pending: req => { first = req; } };
    if (r.url.endsWith('/shop/info')) return r.header.authentication === 'new-session'
      ? { code: 1, data: { status: 1 } } : { code: 0, msg: '未登录' };
    if (r.url.endsWith('/shop/status')) return { code: 1, data: 1 };
    if (r.url.endsWith('/user/login')) return { code: 1, data: { token: 'new-session' } };
    return { code: 1, data: [] };
  } });
  t.after(() => page.$destroy());
  const pending = page.goOrder();
  await page.getShopInfo();
  tap(env, page, byClass(tree(), 'shop-login')[0]);
  await flush();
  assert.deepEqual(plain(env.store.state.orderListData), [A]);
  first.success({ data: { code: 1, data: [{ ...A, name: '旧车', number: 7 }] }, statusCode: 200 });
  await pending;
  assert.equal(page.orderDishPrice, 36);
  assert.deepEqual(plain(env.store.state.orderListData), [A]);
  assert.deepEqual(env.redirects, []);
});

test('#89 结算前查车，断网保留资料，明确登录失效才回到登录入口', async t => {
  let answer = new Error('offline');
  const { page, env, tree } = home({ respond: () => answer });
  t.after(() => page.$destroy());
  env.store.commit('setAddress', { id: 11 });
  env.store.commit('initdishListMut', [plain(A)]);
  await page.goOrder();
  assert.equal(env.store.state.addressData.id, 11);
  assert.equal(page.loginRequired, false);
  answer = { code: 0, msg: '登录已失效' };
  await page.goOrder();
  assert.equal(byClass(tree(), 'shop-login').length, 1);
  assert.equal(env.storage.get('token'), '');
  assert.deepEqual(plain(env.store.state.addressData), {});
  assert.deepEqual(plain(env.store.state.orderListData), []);
  assert.deepEqual(env.redirects, []);
});

for (const [name, path, perform] of [
  ['菜单加购', 'add', page => page.addDishAction({ id: 11, type: 1 }, '普通')],
  ['菜单减购', 'sub', page => page.redDishAction({ id: 12, type: 2 }, '普通')],
  ['购物车加购', 'add', page => page.addDishAction(A, '购物车')],
  ['购物车减购', 'sub', page => page.redDishAction(A, '购物车')],
  ['清空', 'clean', page => page.clearCardOrder()]
]) {
  test('#89 停留首页后登录失效，' + name + '提示一次并可重新登录，不重发操作', async t => {
    const { page, env, tree } = home({ respond: r => {
      if (r.url.endsWith('/user/login')) return { code: 1, data: { token: 'new-session' } };
      if (r.url.endsWith('/shop/info')) return { code: 1, data: { status: 1 } };
      if (r.method !== 'GET') return { code: 0, msg: '登录已失效' };
      return { code: 1, data: [] };
    } });
    t.after(() => page.$destroy());
    env.store.commit('setAddress', { id: 11 });
    env.store.commit('initdishListMut', [plain(A)]);
    page.openOrderCartList = page.cartReady = true;
    await perform(page);
    await flush();
    assert.deepEqual(env.toasts, ['登录已失效']);
    assert.equal(env.storage.get('token'), '');
    assert.deepEqual(plain(env.store.state.orderListData), []);
    assert.deepEqual(plain(env.store.state.addressData), {});
    assert.equal(page.openOrderCartList, false);
    tap(env, page, byClass(tree(), 'shop-login')[0]);
    await flush();
    assert.equal(env.storage.get('token'), 'new-session');
    assert.equal(page.cartBusy, false);
    assert.deepEqual(env.requests.filter(r => r.method !== 'GET').map(r => new URL(r.url).pathname),
      ['/user/shoppingCart/' + path, '/user/user/login']);
  });
}

test('#89 同一账号重新登录后，旧操作迟到不能清掉新身份或解开正在进行的操作', async t => {
  const pending = [];
  const { page, env } = home({ respond: r => {
    if (r.url.endsWith('/shoppingCart/add')) return { pending: req => pending.push(req) };
    if (r.url.endsWith('/user/login')) return { code: 1, data: { token: 'synthetic-test-token' } };
    if (r.url.endsWith('/shop/info')) return { code: 1, data: { status: 1 } };
    return { code: 1, data: [] };
  } });
  t.after(() => page.$destroy());
  const old = page.addDishAction(A, '购物车');
  page.clearCustomer();
  await page.signIn();
  const fresh = page.addDishAction({ id: 12, type: 2 }, '普通');
  pending[0].success({ data: { code: 0, msg: '登录已失效' }, statusCode: 401 });
  await old;
  assert.equal(page.loginRequired, false);
  assert.equal(page.cartBusy, true);
  assert.deepEqual(env.toasts, []);
  pending[1].success({ data: { code: 1 }, statusCode: 200 });
  await fresh;
  assert.equal(page.cartBusy, false);
  assert.equal(page.cartReady, true);
  assert.deepEqual(env.requests.filter(r => r.url.endsWith('/shoppingCart/add')).map(r => r.data),
    [{ dishId: 11, dishFlavor: '微辣' }, { setmealId: 12 }]);
});

test('#89 多组口味加购丢响应，先读回实际份数，仍保留登录', async t => {
  const { page, env } = home({ respond: r => r.method === 'POST'
    ? new Error('断网') : { code: 1, data: [{ ...A, dishFlavor: '微辣,少蒜' }] } });
  t.after(() => page.$destroy());
  page.openMoreNormPop = true;
  page.flavorDataes = ['微辣', '少蒜'];
  await page.addDishAction({ id: 11, type: 1 }, '普通');
  assert.deepEqual(env.requests.map(r => r.method), ['POST', 'GET']);
  assert.deepEqual(env.requests[0].data, { dishId: 11, dishFlavor: '微辣,少蒜' });
  assert.equal(page.loginRequired, false);
  assert.equal(page.orderDishNumber, 2);
  assert.equal(page.cartBusy, false);
  assert.match(env.toasts.at(-1), /核对购物车/);
});

test('#89 普通加购丢响应，菜单份数与购物车读回相同', async t => {
  let added = false;
  const { page, env } = home({ respond: request => {
    if (request.url.endsWith('/shop/info')) return { code: 1, data: { status: 1 } };
    if (request.url.endsWith('/category/list')) return { code: 1, data: [{ id: 10, type: 1 }] };
    if (request.url.endsWith('/dish/list')) return { code: 1, data: [{ id: 11, price: 18, flavors: [] }] };
    if (request.method === 'POST') { added = true; return new Error('断网'); }
    return { code: 1, data: added ? [{ ...A, dishFlavor: '', number: 1 }] : [] };
  } });
  t.after(() => page.$destroy());
  await page.getShopInfo();
  await flush();
  await page.addDishAction(page.dishListItems[0], '普通');
  await flush();
  assert.equal(page.orderDishNumber, 1);
  assert.equal(page.dishListItems[0].dishNumber, 1);
  assert.equal(env.requests.filter(r => r.method === 'POST').length, 1);
});

test('#89 结算查车后又改购物车，旧查询不能触发跳转，写入期间只处理一次', async t => {
  let checkout, add;
  const { page, env } = home({ respond: request => {
    if (request.method === 'POST') return { pending: req => { add = req; } };
    if (!checkout) return { pending: req => { checkout = req; } };
    return { code: 1, data: [{ ...A, number: 3 }] };
  } });
  t.after(() => page.$destroy());
  const previous = page.goOrder();
  const writing = page.addDishAction(A, '购物车');
  await page.addDishAction(A, '购物车');
  checkout.success({ data: { code: 1, data: [plain(A)] }, statusCode: 200 });
  await previous;
  assert.deepEqual(env.redirects, []);
  add.success({ data: { code: 1 }, statusCode: 200 });
  await writing;
  assert.deepEqual(env.requests.map(r => r.method), ['GET', 'POST', 'GET']);
  assert.equal(page.orderDishNumber, 3);
  assert.equal(page.orderDishPrice, 54);
  assert.equal(page.cartBusy, false);
});
