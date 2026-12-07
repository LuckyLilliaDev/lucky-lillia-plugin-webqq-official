import React, { useEffect, useMemo, useState } from 'react'
import { Bot, ExternalLink, Loader2, RefreshCw } from 'lucide-react'
import { useBots } from '@luckylillia-dev/plugin-sdk/webui'
import { useWebQQOfficialStore } from './stores/webqqOfficialStore'
import { WebQQOfficialPage } from './components/WebQQOfficialPage'

/** Entry gate for WebQQ官机版: discovers QQ Official Bot instances or guides setup via `#qqofficial`. */
const WebQQOfficialEntry: React.FC = () => {
  const hostBots = useBots()
  const qqHostBots = useMemo(
    () => (hostBots ?? []).filter(b => b.platform === 'qq'),
    [hostBots],
  )
  const botSignature = useMemo(
    () => qqHostBots.map(b => `${b.sid}:${b.status}:${b.name ?? ''}`).join('|'),
    [qqHostBots],
  )

  const bots = useWebQQOfficialStore(state => state.bots)
  const botsError = useWebQQOfficialStore(state => state.botsError)
  const loadBots = useWebQQOfficialStore(state => state.loadBots)
  const [initialized, setInitialized] = useState(false)
  const [retrying, setRetrying] = useState(false)

  useEffect(() => {
    let active = true
    void loadBots().finally(() => {
      if (active) setInitialized(true)
    })
    return () => {
      active = false
    }
  }, [botSignature, loadBots])

  const handleRetry = async () => {
    if (retrying) return
    setRetrying(true)
    try {
      await loadBots()
    } finally {
      setRetrying(false)
    }
  }

  if (!initialized && bots.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-3 text-theme-hint text-sm">
        <Loader2 size={36} className="animate-spin text-[var(--accent)]" />
        <span>正在加载官方 QQ 机器人...</span>
      </div>
    )
  }

  if (bots.length === 0 && qqHostBots.length === 0) {
    return (
      <div className="max-w-lg mx-auto my-10 card p-6 space-y-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center flex-shrink-0">
            <Bot size={26} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-theme">尚未接入 QQ 官方机器人</h2>
            <p className="text-sm text-theme-secondary mt-1 leading-relaxed">
              WebQQ官机版 复用 LuckyLillia 内置的「QQ 官方机器人」协议连接。请先前往配置 AppID 与 ClientSecret 并启动连接，上线后即可自动进入聊天界面。
            </p>
          </div>
        </div>

        {botsError && (
          <div className="text-xs text-red-500 bg-theme-item border border-theme-divider rounded-xl px-3 py-2">
            {botsError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <a
            href="#qqofficial"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium btn-primary no-underline"
          >
            前往配置 QQ 官方机器人
            <ExternalLink size={14} />
          </a>
          <button
            type="button"
            onClick={() => void handleRetry()}
            disabled={retrying}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium btn-glass transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={14} className={retrying ? 'animate-spin' : ''} />
            重新检测
          </button>
        </div>
      </div>
    )
  }

  return <WebQQOfficialPage />
}

export default WebQQOfficialEntry
