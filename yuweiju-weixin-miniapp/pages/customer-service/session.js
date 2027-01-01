// 一个页面实例只持有自己的请求、连接和已授权的会话。
class Conversation {
  constructor(token) {
    this.token = token
    this.closed = false
    this.messages = []
  }

  active() {
    return !this.closed && this.token === wx.getStorageSync('token')
  }

  open(id) {
    this.id = id
    this.cacheKey = 'cs_messages_' + id
    try {
      const cache = wx.getStorageSync(this.cacheKey)
      if (Array.isArray(cache)) this.merge(cache)
    } catch {
      // 本地缓存不可用时仍从服务端加载历史。
    }
  }

  merge(incoming) {
    const byId = new Map(this.messages.map(item => [item.id, item]))
    for (const message of incoming) {
      if (message && message.id != null && message.sessionId === this.id) byId.set(message.id, message)
    }
    this.messages = Array.from(byId.values()).sort((a, b) => {
      if (a.createTime && b.createTime && a.createTime !== b.createTime) return a.createTime < b.createTime ? -1 : 1
      return a.id - b.id
    })
    try {
      wx.setStorageSync(this.cacheKey, this.messages)
    } catch {
      // 写缓存失败不影响当前对话。
    }
    return this.messages
  }

  close() {
    this.closed = true
    if (this.socket) this.socket.close({})
    this.socket = null
  }
}

module.exports = Conversation
