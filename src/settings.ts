import { Schema } from '@luckylillia-dev/plugin-sdk'

export interface WebQQOfficialSettings {
  autoHideSidebar: boolean
  fullscreenButton: boolean
  captureOtherPluginMessages: boolean
  maxHistoryPerChat: number
}

export const WebQQOfficialSchema: Schema<WebQQOfficialSettings> = Schema.object({
  autoHideSidebar: Schema.boolean().default(false).description('打开 WebQQ官机版 时自动收起侧边栏'),
  fullscreenButton: Schema.boolean().default(true).description('在 WebQQ官机版 页面右下角显示全屏按钮，点击后单独全屏打开'),
  captureOtherPluginMessages: Schema.boolean().default(true).description('记录其他插件通过官方机器人发出的消息（经 bot/before-send 钩子）'),
  maxHistoryPerChat: Schema.natural().min(50).max(5000).default(500).description('每个会话在本地数据库保留的最大历史消息数（50–5000）'),
})
