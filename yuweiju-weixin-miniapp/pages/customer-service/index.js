const baseUrl = 'http://localhost:8080'
const Conversation = require('./session')

Page({
  data: {
    sessionId: null, messages: [], inputValue: '', hasMore: false,
    loading: false, wsConnected: false, canRetry: false, scrollTop: 0,
  },

  onLoad() {
    this.openSession()
  },

  onShow() {
    if (this.session && !this.session.active()) this.openSession()
  },

  onUnload() {
    if (this.session) this.session.close()
  },

  retrySession() {
    if (this.data.canRetry) this.openSession()
  },

  openSession() {
    const sameUser = this.session?.active()
    if (!sameUser) this.draftSessionId = null
    if (this.session) {
      this.session.close()
      this.setData({
        sessionId: null, messages: [], inputValue: sameUser ? this.data.inputValue : '',
        loading: false, hasMore: false, wsConnected: false, canRetry: false,
      })
    }
    const session = new Conversation(wx.getStorageSync('token'))
    this.session = session
    if (!session.token) return wx.showToast({ title: '请先登录', icon: 'none' })
    wx.request({
      url: `${baseUrl}/user/customerService/session/open`,
      method: 'POST',
      header: { authentication: session.token },
      success: ({ data }) => {
        if (!session.active()) return
        if (data?.code !== 1 || !data.data?.id) {
          this.setData({ canRetry: true })
          wx.showToast({ title: data?.msg || '打开会话失败', icon: 'none' })
          return
        }
        session.open(data.data.id)
        // 重连可能连续失败，草稿仍归最后一次成功打开的会话。
        if (this.draftSessionId && this.draftSessionId !== session.id) this.setData({ inputValue: '' })
        this.draftSessionId = session.id
        this.setData({ sessionId: session.id, messages: session.messages })
        this.connectSocket(session)
        this.fetchMessages()
      },
      fail: () => {
        if (session.active()) {
          this.setData({ canRetry: true })
          wx.showToast({ title: '网络异常', icon: 'none' })
        }
      },
    })
  },

  fetchMessages(beforeId) {
    const session = this.session
    if (!session.active() || !session.id || this.data.loading) return
    this.setData({ loading: true })
    const params = { sessionId: session.id, limit: 50 }
    if (beforeId) params.beforeId = beforeId
    wx.request({
      url: `${baseUrl}/user/customerService/message/list`,
      method: 'GET',
      header: { authentication: session.token },
      data: params,
      success: ({ data }) => {
        if (!session.active()) return
        if (data?.code !== 1 || !Array.isArray(data.data)) {
          wx.showToast({ title: data?.msg || '获取消息失败', icon: 'none' })
          return
        }
        const list = data.data.filter(item => item.sessionId === session.id).map(item => this.formatMessage(item))
        // 翻页位置由本批历史决定，实时消息和旧缓存不推进游标。
        session.beforeId = list[0]?.id
        this.setData({ messages: session.merge(list), hasMore: list.length >= params.limit })
        if (!beforeId) this.scrollToBottom()
      },
      fail: () => {
        if (session.active()) wx.showToast({ title: '网络异常', icon: 'none' })
      },
      complete: () => {
        if (session.active()) this.setData({ loading: false })
      },
    })
  },

  loadMore() {
    if (this.data.hasMore) this.fetchMessages(this.session.beforeId)
  },

  onInput(e) {
    this.setData({ inputValue: e.detail.value })
  },

  sendMessage() {
    const session = this.session
    const content = this.data.inputValue.trim()
    if (this.data.canRetry) return wx.showToast({ title: '请点上方重连', icon: 'none' })
    if (!content || !session.active() || !session.id || session.pending) return
    if (!this.data.wsConnected) return wx.showToast({ title: '连接中，请稍后', icon: 'none' })
    session.pending = content
    this.setData({ inputValue: '' })
    session.socket.send({
      data: JSON.stringify({ type: 'CHAT_SEND', sessionId: session.id, content }),
      fail: () => this.sendFailed(session, '发送失败，请重试'),
    })
  },

  sendFailed(session, title) {
    if (!session.active()) return
    if (session.pending && !this.data.inputValue) this.setData({ inputValue: session.pending })
    session.pending = ''
    wx.showToast({ title, icon: 'none' })
  },

  connectSocket(session) {
    const url = baseUrl.replace(/^http/, 'ws') + '/ws/customer-service/user?token=' +
      encodeURIComponent(session.token) + '&sessionId=' + session.id
    const socket = wx.connectSocket({ url, success() {} })
    session.socket = socket
    const current = () => session.active() && session.socket === socket
    socket.onOpen(() => {
      if (current()) this.setData({ wsConnected: true, canRetry: false })
    })
    socket.onMessage(res => {
      if (!current()) return
      let payload
      try { payload = JSON.parse(res.data) } catch { return }
      if (payload.type === 'ERROR') return this.sendFailed(session, payload.message || '发送失败，请重试')
      const message = payload.data
      if (payload.type !== 'CHAT_MESSAGE' || message?.sessionId !== session.id) return
      if (message.senderType === 1 && message.content === session.pending) session.pending = ''
      this.setData({ messages: session.merge([this.formatMessage(message)]) })
      this.scrollToBottom()
    })
    const disconnected = () => {
      if (!current()) return
      this.setData({ wsConnected: false, canRetry: true })
      if (session.pending) this.sendFailed(session, '连接已断开，请核对会话')
    }
    socket.onError(disconnected)
    socket.onClose(disconnected)
  },

  formatMessage(message) {
    if (!message) return message
    const createTime = message.createTime ? this.formatTime(message.createTime) : ''
    return { ...message, createTime }
  },

  formatTime(input) {
    const d = new Date(input)
    if (Number.isNaN(d.getTime())) return input
    const pad = (n) => (n < 10 ? `0${n}` : `${n}`)
    const y = d.getFullYear()
    const m = pad(d.getMonth() + 1)
    const day = pad(d.getDate())
    const hh = pad(d.getHours())
    const mm = pad(d.getMinutes())
    const ss = pad(d.getSeconds())
    return `${y}-${m}-${day} ${hh}:${mm}:${ss}`
  },

  scrollToBottom() {
    this.setData({ scrollTop: this.data.scrollTop + 9999 })
  },
})
