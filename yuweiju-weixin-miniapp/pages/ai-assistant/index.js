const baseUrl = 'http://localhost:8080'

function request(path, data, method = 'GET') {
  return new Promise((resolve, reject) => wx.request({
    url: baseUrl + path,
    method, data,
    header: { authentication: wx.getStorageSync('token'), 'content-type': 'application/json' },
    success({ data, statusCode }) {
      if (statusCode >= 200 && statusCode < 300 && data?.code === 1) resolve(data.data)
      else reject({ msg: data?.msg || '请求未确认', refused: data?.code === 0 && statusCode < 500 })
    },
    fail() { reject({ msg: '网络异常，请重试' }) },
  }))
}

const notify = title => wx.showToast({ title, icon: 'none' })

// 同一条回复能被历史查到时，菜单复查晚于消息写入。停售后没有菜卡，仍保留正文。
function mergeMessages(history, current) {
  const messages = new Map(history.map(item => [item.id, item]))
  for (const message of current) {
    const saved = messages.get(message.id)
    if (saved?.metadata || saved?.dishes?.length) {
      const dishes = saved.dishes.map(card => ({
        ...message.dishes.find(item => item.dishId === card.dishId), ...card,
      }))
      messages.set(message.id, { ...message, dishes })
    } else {
      messages.set(message.id, message)
    }
  }
  const order = id => Number.isInteger(id) ? id : Number.MAX_SAFE_INTEGER
  return Array.from(messages.values()).sort((a, b) => order(a.id) - order(b.id))
}

Page({
  data: {
    sessionId: null, sessionDateKey: '', messages: [], inputValue: '', hasMore: false,
    loading: false, sending: false, scrollTarget: '', historyError: '',
  },

  onLoad() { this.ensureTodaySession() },
  onShow() { this.ensureTodaySession() },
  onUnload() { this.disposed = true; this.view = null },

  getTodayKey() {
    return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
  },

  current(view) {
    return !!view && view === this.view && !this.disposed &&
      view.token === wx.getStorageSync('token') && view.day === this.getTodayKey()
  },

  async ensureTodaySession() {
    if (this.disposed || this.current(this.view)) return
    const view = { token: wx.getStorageSync('token'), day: this.getTodayKey() }
    this.view = view
    this.setData({
      sessionId: null, sessionDateKey: view.day, messages: [], inputValue: '', hasMore: false,
      sending: false, loading: false, scrollTarget: '', historyError: '',
    })
    if (!view.token) return notify('请先回首页登录')
    try {
      const session = await request('/user/aiAssistant/session/open', {}, 'POST')
      if (!this.current(view)) return
      this.setData({ sessionId: session.id })
      await this.fetchMessages()
    } catch (error) {
      if (!this.current(view)) return
      this.view = null
      this.setData({ historyError: error.msg || '打开会话失败' })
    }
  },

  async fetchMessages(beforeId) {
    const view = this.view
    if (!this.current(view)) return this.ensureTodaySession()
    const { sessionId, loading } = this.data
    if (!sessionId || loading) return
    this.setData({ loading: true, historyError: '' })
    try {
      const params = { sessionId, limit: 50 }
      if (beforeId) params.beforeId = beforeId
      const rows = await request('/user/aiAssistant/message/list', params)
      if (!this.current(view)) return
      const list = rows.map(item => ({
        ...item, createTimeText: this.formatTime(item.createTime), dishes: item.dishes || [],
      }))
      this.setMessages({
        messages: mergeMessages(list, this.data.messages),
        hasMore: list.length >= params.limit && (!beforeId || list[0].id < beforeId),
      }, !beforeId)
    } catch (error) {
      if (this.current(view)) this.setData({ historyError: error.msg || '消息读取失败' })
    } finally {
      if (this.current(view)) this.setData({ loading: false })
    }
  },

  loadMore() {
    const { messages, hasMore, historyError } = this.data
    if (hasMore) return this.fetchMessages(messages[0].id)
    if (historyError) return this.fetchMessages()
  },

  onInput(e) {
    if (!this.current(this.view)) return this.ensureTodaySession()
    this.setData({ inputValue: e.detail.value })
  },

  sendInputMessage() {
    const content = this.data.inputValue.trim()
    if (content) return this.sendMessageRequest(content, 1)
  },

  async sendMessageRequest(content, senderType) {
    const view = this.view
    if (!this.current(view)) return this.ensureTodaySession()
    const { sessionId, sending } = this.data
    if (!sessionId || sending) return
    const outgoing = this.buildLocalMessage(senderType, content)
    this.setData({ sending: true })
    if (senderType === 1) {
      this.setMessages({ messages: [...this.data.messages, outgoing], inputValue: '' })
    }
    try {
      const reply = await request('/user/aiAssistant/message/send', { sessionId, content, senderType }, 'POST')
      if (!this.current(view)) return
      const messages = this.data.messages.map(item => item.id === outgoing.id && reply.userMessageId
        ? { ...item, id: reply.userMessageId } : item)
      const incoming = this.buildLocalMessage(2, reply.reply || '好的', reply.dishes || [])
      if (reply.assistantMessageId) incoming.id = reply.assistantMessageId
      this.setMessages({ messages: mergeMessages(messages, [incoming]) })
    } catch (error) {
      if (!this.current(view)) return
      if (senderType === 1) {
        this.setData({
          messages: this.data.messages.filter(item => item.id !== outgoing.id),
          inputValue: this.data.inputValue || content,
        })
      }
      notify(error.msg || '发送失败')
    } finally {
      if (this.current(view)) this.setData({ sending: false })
    }
  },

  async onDishAdd(e) {
    const view = this.view
    if (!this.current(view)) return this.ensureTodaySession()
    const { dishId } = e.detail.dish
    const { messageId } = e.currentTarget.dataset
    const message = this.data.messages.find(item => item.id === messageId)
    const card = message?.dishes.find(item => item.dishId === dishId)
    if (!card || card.busy || card.added) return

    const active = () => this.current(view)
    const update = patch => {
      if (!active()) return
      const messages = this.data.messages.map(msg => msg.id !== messageId ? msg : {
        ...msg, dishes: msg.dishes.map(dish => dish.dishId === dishId ? { ...dish, ...patch } : dish),
      })
      this.setData({ messages })
    }

    // 以首次加购前的同菜同口味总份数为起点，车里可能有多行。
    const resume = card.uncertain || card.confirmed > 0
    const { quantity, selectedFlavors } = resume ? card : e.detail
    const flavor = resume ? card.cartFlavor : e.detail.flavor || ''
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) return
    let start = resume ? card.cartStart : null
    let confirmed = card.confirmed || 0
    let uncertain = !!card.uncertain
    const check = async () => {
      const rows = await request('/user/shoppingCart/list')
      if (!Array.isArray(rows)) throw new Error('购物车读取失败')
      const count = rows.filter(row => row.dishId === dishId && (row.dishFlavor || '') === flavor)
        .reduce((n, row) => n + row.number, 0)
      if (!Number.isInteger(count) || count < 0) throw new Error('购物车数量异常')
      if (start == null) start = count
      confirmed = Math.max(0, Math.min(quantity, count - start))
      uncertain = false
    }

    update({ busy: true, quantity, selectedFlavors, cartFlavor: flavor })
    try {
      await check()
      // “核对购物车”只读。写入结果不明确时也只读一次，不自动补发。
      while (!card.uncertain && confirmed < quantity && active()) {
        try {
          await request('/user/shoppingCart/add', { dishId, dishFlavor: flavor }, 'POST')
          confirmed++
        } catch (error) {
          if (error.refused || !active()) throw error
          uncertain = true
          await check()
          break
        }
      }
      if (active()) notify(confirmed === quantity ? '已加入购物车' : `已核对，已加 ${confirmed} 份`)
    } catch (error) {
      if (active()) notify(uncertain ? '加购结果待核对' : error.msg || error.message)
    } finally {
      update({ busy: false, confirmed, uncertain, cartStart: start, added: confirmed === quantity })
    }
  },

  onDishCancel(e) {
    const dish = e.detail?.dish
    if (!dish || !dish.name || dish.busy || this.data.sending) return
    const content = `用户拒绝了菜品[${dish.name}]，请换一个推荐菜品。`
    this.sendMessageRequest(content, 3)
  },

  buildLocalMessage(senderType, content, dishes = []) {
    return {
      id: `local_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      senderType,
      content,
      createTime: new Date().toISOString(),
      createTimeText: this.formatTime(new Date()),
      dishes,
    }
  },

  formatTime(input) {
    const d = new Date(input)
    if (Number.isNaN(d.getTime())) return ''
    const pad = (n) => (n < 10 ? `0${n}` : `${n}`)
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`
  },

  setMessages(patch, follow = true) {
    const view = this.view
    const last = patch.messages[patch.messages.length - 1]
    if (!follow || !last) return this.setData(patch)
    // 等微信把菜卡渲染出来，再定位到卡片下方。加载更早的记录不跟随。
    this.setData(patch, () => {
      if (this.current(view)) this.setData({ scrollTarget: 'end-' + last.id })
    })
  },
})
