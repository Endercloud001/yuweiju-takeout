const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { compileFunction } = require('node:vm');
const entry = require.resolve('../pages/customer-service/index.js');
const token = 'synthetic/customer+11';
const message = (id, sessionId = 11, createTime = '2026-12-31 12:00:00') =>
  ({ id, sessionId, senderType: 2, content: '合成消息' + id, createTime });
const ids = list => list.map(item => item.id);

// 同一个微信进程可反复进入页面。旧版全局监听与每次连接独立的 SocketTask 共用事件驱动。
function runtime() {
  const storage = new Map([['token', token]]);
  const requests = [], sockets = [], sent = [], tips = [];
  const wx = {
    getStorageSync: key => structuredClone(storage.get(key)),
    setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
    request: options => requests.push(options),
    showToast: options => tips.push(options.title),
    connectSocket({ url }) {
      const task = {
        url, closed: false,
        close() { this.closed = true; },
        send(options) {
          sent.push(JSON.parse(options.data));
          options.success?.({});
        }
      };
      const emitTask = events(task, '');
      task.emit = (type, data) => {
        const event = type === 'Message' ? { data: JSON.stringify(data) } : {};
        emitTask(type, event);
        emitGlobal(type, event);
      };
      task.receive = data => task.emit('Message', { type: 'CHAT_MESSAGE', data });
      sockets.push(task);
      return task;
    },
    closeSocket() { sockets.at(-1).close(); },
    sendSocketMessage(options) { sockets.at(-1).send(options); }
  };
  function events(target, prefix) {
    const listeners = {};
    for (const type of ['Open', 'Message', 'Error', 'Close']) {
      const callbacks = listeners[type] = new Set();
      target['on' + prefix + type] = fn => callbacks.add(fn);
      target['off' + prefix + type] = fn => fn ? callbacks.delete(fn) : callbacks.clear();
    }
    return (type, event) => listeners[type].forEach(fn => fn(event));
  }
  const emitGlobal = events(wx, 'Socket');
  let definition;
  // 微信按 CommonJS 解析页面与同目录模块，仓库根的 Node 配置为 ESM。
  function load(filename) {
    const module = { exports: {} };
    const source = fs.readFileSync(filename, 'utf8');
    const run = compileFunction(source, ['wx', 'Page', 'module', 'require'], { filename });
    const localRequire = name => load(require.resolve(path.resolve(path.dirname(filename), name)));
    run(wx, options => { definition = options; }, module, localRequire);
    return module.exports;
  }
  load(entry);

  function mount() {
    const page = {
      ...definition, data: structuredClone(definition.data), updates: 0,
      setData(patch, done) { this.updates++; Object.assign(this.data, patch); done?.(); }
    };
    page.onLoad();
    return page;
  }
  function reply(data) {
    const request = requests.shift();
    request.success({ data: { code: 1, data }, statusCode: 200 });
    request.complete?.();
  }
  function enter(id = 11) {
    const page = mount();
    const auth = storage.get('token');
    assert.equal(requests[0].method, 'POST');
    assert.match(requests[0].url, /\/user\/customerService\/session\/open$/);
    assert.equal(requests[0].header.authentication, auth);
    reply({ id });
    const socket = sockets.at(-1);
    const url = new URL(socket.url);
    assert.equal(url.pathname, '/ws/customer-service/user');
    assert.equal(url.searchParams.get('token'), auth);
    assert.equal(url.searchParams.get('sessionId'), String(id));
    socket.emit('Open');
    assert.equal(page.data.wsConnected, true);
    assert.equal(requests[0].method, 'GET');
    assert.match(requests[0].url, /\/user\/customerService\/message\/list$/);
    assert.equal(requests[0].header.authentication, auth);
    assert.deepEqual(requests[0].data, { sessionId: id, limit: 50 });
    return { page, socket };
  }
  return { storage, requests, sockets, sent, tips, mount, reply, enter };
}

test('#64 实时 102 先到，历史 101 后到，页面和缓存保留两条', () => {
  const app = runtime();
  const { page, socket } = app.enter();
  socket.receive(message(102));
  app.reply([message(101)]);
  assert.deepEqual(ids(page.data.messages), [101, 102]);
  assert.deepEqual(ids(app.storage.get('cs_messages_11')), [101, 102]);
});

test('#64 首次打开失败可手动重连，连点只重开一次，草稿不自动发送', () => {
  const app = runtime();
  const page = app.mount();
  app.requests.shift().fail();
  page.onInput({ detail: { value: '保留草稿' } });
  assert.equal(page.data.canRetry, true);
  page.retrySession();
  page.retrySession();
  assert.equal(app.requests.length, 1);
  app.reply({ id: 11 });
  app.sockets.at(-1).emit('Open');
  assert.equal(page.data.wsConnected, true);
  assert.equal(page.data.inputValue, '保留草稿');
  assert.equal(app.sent.length, 0);
});

test('#64 断线重进只保留同一会话草稿，旧连接不能写回', () => {
  const app = runtime();
  const { page, socket } = app.enter();
  app.reply([message(11)]);
  page.onInput({ detail: { value: '尚未发送' } });
  socket.emit('Close');
  assert.equal(page.data.canRetry, true);
  page.retrySession();
  app.reply({ id: 11 });
  app.reply([message(11)]);
  const next = app.sockets.at(-1);
  next.emit('Open');
  socket.receive(message(12));
  assert.deepEqual(ids(page.data.messages), [11]);
  assert.equal(page.data.inputValue, '尚未发送');
  next.emit('Close');
  page.retrySession();
  app.reply({ id: 22 });
  assert.equal(page.data.inputValue, '');
  assert.equal(app.sent.length, 0);
});

for (const sessionId of [11, 22]) {
  test(`#64 重连连续失败后打开会话 ${sessionId}，只恢复属于它的草稿`, () => {
    const app = runtime();
    const { page, socket } = app.enter(11);
    app.reply([]);
    page.onInput({ detail: { value: '会话 11 的草稿' } });
    socket.emit('Close');
    page.retrySession();
    app.requests.shift().fail();
    page.retrySession();
    app.reply(null);
    page.retrySession();
    app.reply({ id: sessionId });
    app.sockets.at(-1).emit('Open');
    assert.equal(page.data.inputValue, sessionId === 11 ? '会话 11 的草稿' : '');
    assert.equal(app.sent.length, 0);
    page.sendMessage();
    assert.equal(app.sent.length, sessionId === 11 ? 1 : 0);
  });
}

test('#64 缓存、历史和实时只接纳当前会话，按时间和 ID 排序去重', () => {
  const app = runtime();
  app.storage.set('cs_messages_11', [message(101), message(99, 22)]);
  const { page, socket } = app.enter();
  assert.deepEqual(ids(page.data.messages), [101]);
  socket.receive(message(102));
  app.reply([message(101), message(98, 22), message(102)]);
  socket.receive(message(97, 22));
  socket.receive(message(102));
  socket.receive(message(103, 11, '2026-12-31 11:59:59'));
  assert.deepEqual(ids(page.data.messages), [103, 101, 102]);
  assert.deepEqual(ids(app.storage.get('cs_messages_11')), [103, 101, 102]);
});

test('#64 翻页与新消息交错，49 到 101 共 53 条', () => {
  const app = runtime();
  app.storage.set('cs_messages_11', [message(49)]);
  const { page, socket } = app.enter();
  app.reply(Array.from({ length: 50 }, (_, i) => message(i + 50)));
  page.loadMore();
  page.loadMore();
  assert.equal(app.requests.length, 1);
  assert.deepEqual(app.requests[0].data, { sessionId: 11, beforeId: 50, limit: 50 });
  socket.receive(message(100));
  socket.receive(message(101));
  app.reply([message(49)]);
  assert.deepEqual(ids(page.data.messages), Array.from({ length: 53 }, (_, i) => i + 49));
  assert.equal(page.data.hasMore, false);
  assert.equal(page.data.loading, false);
});

test('#64 离开后才打开会话，不再查历史、建连接或更新页面', () => {
  const app = runtime();
  const page = app.mount();
  page.onUnload();
  const before = page.updates;
  app.reply({ id: 11 });
  assert.equal(app.sockets.length, 0);
  assert.equal(app.requests.length, 0);
  assert.equal(page.updates, before);
});

test('#64 退出后旧历史与旧连接均失效，重新进入时不串缓存', () => {
  const app = runtime();
  const first = app.enter();
  first.socket.receive(message(101));
  first.page.onUnload();
  const before = first.page.updates;
  assert.ok(first.socket.closed);
  app.reply([message(102)]);
  first.socket.receive(message(103));
  assert.equal(first.page.updates - before, 0);
  first.socket.emit('Close');
  app.storage.set('token', 'synthetic-next');
  const second = app.enter(22);
  app.reply([]);
  first.socket.receive(message(104));
  second.socket.receive(message(201, 22));
  assert.equal(first.page.updates - before, 0);
  assert.deepEqual(ids(app.storage.get('cs_messages_11')), [101]);
  assert.deepEqual(ids(app.storage.get('cs_messages_22')), [201]);
  assert.deepEqual(ids(second.page.data.messages), [201]);
});

test('#64 切换登录后再次显示，旧连接不能把原顾客的消息带回来', () => {
  const app = runtime();
  const { page, socket } = app.enter();
  app.reply([message(101)]);
  page.onInput({ detail: { value: '原草稿' } });
  app.storage.set('token', 'synthetic-next');
  page.onShow?.();
  assert.ok(socket.closed);
  assert.equal(page.data.inputValue, '');
  assert.deepEqual(page.data.messages, []);
  assert.equal(app.requests[0].header.authentication, 'synthetic-next');
  app.reply({ id: 22 });
  app.sockets[1].emit('Open');
  app.reply([message(201, 22)]);
  socket.receive(message(102));
  socket.emit('Close');
  assert.equal(page.data.wsConnected, true);
  assert.deepEqual(ids(page.data.messages), [201]);
  assert.deepEqual(ids(app.storage.get('cs_messages_11')), [101]);
});

for (const typed of ['', '下一条草稿']) {
  test(`#64 服务端 ERROR 提示一次，${typed ? '保留新文字' : '可重试原草稿'}`, () => {
    const app = runtime();
    const { page, socket } = app.enter();
    app.reply([]);
    const original = '合成回复';
    page.onInput({ detail: { value: original } });
    page.sendMessage();
    assert.deepEqual(app.sent, [{ type: 'CHAT_SEND', sessionId: 11, content: original }]);
    if (typed) page.onInput({ detail: { value: typed } });
    socket.emit('Message', { type: 'ERROR', message: '消息发送失败' });
    assert.equal(app.tips.length, 1);
    assert.match(app.tips[0], /失败/);
    assert.equal(page.data.inputValue, typed || original);
    assert.equal(app.sent.length, 1);
    page.sendMessage();
    assert.equal(app.sent.length, 2);
    assert.equal(app.sent[1].content, typed || original);
    socket.receive({ ...message(101), senderType: 1, content: typed || original });
    assert.deepEqual(ids(page.data.messages), [101]);
    assert.equal(page.data.inputValue, '');
  });
}
