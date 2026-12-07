import type { SSEStreamingApi } from 'hono/streaming'
import type { OfficialSSEEvent } from '../shared/types.js'

const HEARTBEAT_INTERVAL_MS = 25_000

export class SSEHub {
  private readonly clients = new Set<SSEStreamingApi>()
  private heartbeatTimer?: ReturnType<typeof setInterval>
  private disposed = false

  constructor(heartbeatMs = HEARTBEAT_INTERVAL_MS) {
    if (heartbeatMs > 0) {
      this.heartbeatTimer = setInterval(() => {
        this.heartbeat()
      }, heartbeatMs)
      this.heartbeatTimer.unref?.()
    }
  }

  get size(): number {
    return this.clients.size
  }

  add(stream: SSEStreamingApi): void {
    if (this.disposed) {
      stream.abort()
      return
    }
    this.clients.add(stream)
    const connected: OfficialSSEEvent = { type: 'connected', data: { timestamp: Date.now() } }
    void stream.writeSSE({ event: 'connected', data: JSON.stringify(connected.data) }).catch(() => {
      this.clients.delete(stream)
    })
    stream.onAbort(() => {
      this.clients.delete(stream)
    })
  }

  broadcast(event: OfficialSSEEvent): void {
    if (this.clients.size === 0) return
    const payload = JSON.stringify(event)
    for (const client of [...this.clients]) {
      void client.writeSSE({ event: 'message', data: payload }).catch(() => {
        this.clients.delete(client)
      })
    }
  }

  heartbeat(): void {
    if (this.clients.size === 0) return
    for (const client of [...this.clients]) {
      void client.write(': heartbeat\n\n').catch(() => {
        this.clients.delete(client)
      })
    }
  }

  dispose(): void {
    this.disposed = true
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = undefined
    }
    for (const client of [...this.clients]) {
      try {
        client.abort()
      } catch {}
    }
    this.clients.clear()
  }
}
