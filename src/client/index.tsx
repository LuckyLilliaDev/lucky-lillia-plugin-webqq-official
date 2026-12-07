import { lazy } from 'react'
import type { WebUIPlugin } from '@luckylillia-dev/plugin-sdk/webui'
import { PAGE_ID, PAGE_TITLE } from '../shared/types'
import { bindContext } from './context'

const WebQQOfficialEntry = lazy(() => import('./WebQQOfficialEntry'))

export const name = '@luckylillia-dev/plugin-webqq-official'

const apply: WebUIPlugin = (ctx) => {
  bindContext(ctx)
  ctx.page({
    id: PAGE_ID,
    title: PAGE_TITLE,
    icon: 'messages-square',
    component: WebQQOfficialEntry,
    order: 51,
  })
}

export default apply
