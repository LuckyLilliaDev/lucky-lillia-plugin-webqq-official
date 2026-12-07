import { useEffect } from 'react'
import { openOfficialSSE } from '../utils/api'
import { useWebQQOfficialStore } from '../stores/webqqOfficialStore'

/** Keeps the WebQQ官机版 SSE subscription open and refreshes active bot state on reconnect. */
export function useOfficialSSE(enabled = true): void {
  useEffect(() => {
    if (!enabled) return

    const handle = openOfficialSSE({
      onOpen: () => {
        useWebQQOfficialStore.getState().setSSEConnected(true)
      },
      onDisconnect: () => {
        useWebQQOfficialStore.getState().setSSEConnected(false)
      },
      onReconnect: () => {
        const store = useWebQQOfficialStore.getState()
        const botSid = store.activeBotSid
        if (botSid) {
          void store.loadChats(botSid)
          void store.loadNotifications(botSid)
          if (store.selectedChannelId) {
            void store.loadMessages(store.selectedChannelId).catch(() => { /* ignore */ })
          }
        } else {
          void store.loadBots()
        }
      },
      onEvent: (event) => {
        useWebQQOfficialStore.getState().handleSSEEvent(event)
      },
    })

    return () => {
      handle.close()
      useWebQQOfficialStore.getState().setSSEConnected(false)
    }
  }, [enabled])
}
