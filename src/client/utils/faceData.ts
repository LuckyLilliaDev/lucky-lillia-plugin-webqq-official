import { faceUrl } from '../context'

export interface UnicodeEmojiItem {
  codePoint: number
  char: string
}

/** Bundled QQ face PNG IDs under `assets/face/<id>.png`. */
export const QQ_FACE_IDS: readonly number[] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 19,
  20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39,
  41, 42, 43, 46, 49, 53, 56, 59, 60, 63, 64, 66, 67, 74, 75, 76, 77, 78, 79,
  85, 86, 89, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109,
  110, 111, 112, 114, 116, 118, 119, 120, 121, 123, 124, 125, 129, 137, 144, 146, 147,
  169, 171, 172, 173, 174, 175, 176, 177, 178, 179, 181, 182, 183, 185, 187,
  201, 212, 262, 263, 264, 265, 266, 267, 268, 269, 270, 271, 272, 273, 277,
  281, 282, 283, 284, 285, 286, 287, 289, 293, 294, 295, 297, 298, 299,
  300, 302, 303, 305, 306, 307, 311, 312, 314, 317, 318, 319, 320, 323, 324, 325, 326,
  332, 333, 334, 336, 337, 338, 339, 341, 342, 343, 344, 345, 346, 347, 349,
  350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368, 369,
  370, 371, 372, 373, 374, 375, 376, 377, 378, 379, 380, 381, 382, 383, 384, 385, 386, 387, 388, 389,
  390, 391, 392, 393, 394, 395, 396, 397, 398, 399, 400, 401, 402, 403, 404, 405, 406, 407, 408, 409,
  410, 411, 412, 413, 415, 416, 417, 419, 420, 421, 422, 423, 424, 425, 426, 427, 428, 429, 430, 431, 432,
  451, 453, 454, 458, 459, 460, 461, 462,
]

const QQ_FACE_ID_SET = new Set<number>(QQ_FACE_IDS)

/** Bundled Unicode emoji PNGs under `assets/face/emoji-<hex>.png`. */
export const UNICODE_EMOJI_LIST: readonly UnicodeEmojiItem[] = [
  { codePoint: 0x2600, char: '☀' },
  { codePoint: 0x2615, char: '☕' },
  { codePoint: 0x263a, char: '☺' },
  { codePoint: 0x2728, char: '✨' },
  { codePoint: 0x2754, char: '❔' },
  { codePoint: 0x1f339, char: '🌹' },
  { codePoint: 0x1f349, char: '🍉' },
  { codePoint: 0x1f34e, char: '🍎' },
  { codePoint: 0x1f353, char: '🍓' },
  { codePoint: 0x1f35c, char: '🍜' },
  { codePoint: 0x1f35e, char: '🍞' },
  { codePoint: 0x1f367, char: '🍧' },
  { codePoint: 0x1f37a, char: '🍺' },
  { codePoint: 0x1f37b, char: '🍻' },
  { codePoint: 0x1f389, char: '🎉' },
  { codePoint: 0x1f3ea, char: '🏪' },
  { codePoint: 0x1f40e, char: '🐎' },
  { codePoint: 0x1f414, char: '🐔' },
  { codePoint: 0x1f41b, char: '🐛' },
  { codePoint: 0x1f42e, char: '🐮' },
  { codePoint: 0x1f433, char: '🐳' },
  { codePoint: 0x1f435, char: '🐵' },
  { codePoint: 0x1f436, char: '🐶' },
  { codePoint: 0x1f437, char: '🐷' },
  { codePoint: 0x1f438, char: '🐸' },
  { codePoint: 0x1f440, char: '👀' },
  { codePoint: 0x1f446, char: '👆' },
  { codePoint: 0x1f44a, char: '👊' },
  { codePoint: 0x1f44c, char: '👌' },
  { codePoint: 0x1f44d, char: '👍' },
  { codePoint: 0x1f44e, char: '👎' },
  { codePoint: 0x1f44f, char: '👏' },
  { codePoint: 0x1f462, char: '👢' },
  { codePoint: 0x1f466, char: '👦' },
  { codePoint: 0x1f467, char: '👧' },
  { codePoint: 0x1f47b, char: '👻' },
  { codePoint: 0x1f489, char: '💉' },
  { codePoint: 0x1f493, char: '💓' },
  { codePoint: 0x1f49d, char: '💝' },
  { codePoint: 0x1f4a3, char: '💣' },
  { codePoint: 0x1f4a4, char: '💤' },
  { codePoint: 0x1f4a6, char: '💦' },
  { codePoint: 0x1f4a8, char: '💨' },
  { codePoint: 0x1f4a9, char: '💩' },
  { codePoint: 0x1f4aa, char: '💪' },
  { codePoint: 0x1f4eb, char: '📫' },
  { codePoint: 0x1f525, char: '🔥' },
  { codePoint: 0x1f52b, char: '🔫' },
  { codePoint: 0x1f601, char: '😁' },
  { codePoint: 0x1f602, char: '😂' },
  { codePoint: 0x1f604, char: '😄' },
  { codePoint: 0x1f60a, char: '😊' },
  { codePoint: 0x1f60c, char: '😌' },
  { codePoint: 0x1f60d, char: '😍' },
  { codePoint: 0x1f60f, char: '😏' },
  { codePoint: 0x1f612, char: '😒' },
  { codePoint: 0x1f613, char: '😓' },
  { codePoint: 0x1f614, char: '😔' },
  { codePoint: 0x1f618, char: '😘' },
  { codePoint: 0x1f61a, char: '😚' },
  { codePoint: 0x1f61c, char: '😜' },
  { codePoint: 0x1f61d, char: '😝' },
  { codePoint: 0x1f62d, char: '😭' },
  { codePoint: 0x1f630, char: '😰' },
  { codePoint: 0x1f631, char: '😱' },
  { codePoint: 0x1f633, char: '😳' },
  { codePoint: 0x1f64f, char: '🙏' },
  { codePoint: 0x1f6ac, char: '🚬' },
]

/** Common QQ system face labels for tooltips and alt text. */
export const QQ_FACE_NAMES: Readonly<Record<number, string>> = {
  0: '惊讶', 1: '撇嘴', 2: '色', 3: '发呆', 4: '得意', 5: '流泪', 6: '害羞', 7: '闭嘴',
  8: '睡', 9: '大哭', 10: '尴尬', 11: '发怒', 12: '调皮', 13: '呲牙', 14: '微笑', 15: '难过',
  16: '酷', 18: '抓狂', 19: '吐', 20: '偷笑', 21: '可爱', 22: '白眼', 23: '傲慢', 24: '饥饿',
  25: '困', 26: '惊恐', 27: '流汗', 28: '憨笑', 29: '悠闲', 30: '奋斗', 31: '咒骂', 32: '疑问',
  33: '嘘', 34: '晕', 35: '折磨', 36: '衰', 37: '骷髅', 38: '敲打', 39: '再见', 41: '发抖',
  42: '爱情', 43: '跳跳', 46: '猪头', 49: '拥抱', 53: '蛋糕', 56: '刀', 59: '便便', 60: '咖啡',
  63: '玫瑰', 64: '凋谢', 66: '爱心', 67: '心碎', 74: '太阳', 75: '月亮', 76: '赞', 77: '踩',
  78: '握手', 79: '胜利', 85: '飞吻', 86: '怄火', 89: '西瓜', 96: '冷汗', 97: '擦汗', 98: '抠鼻',
  99: '鼓掌', 100: '糗大了', 101: '坏笑', 102: '左哼哼', 103: '右哼哼', 104: '哈欠', 105: '鄙视',
  106: '委屈', 107: '快哭了', 108: '阴险', 109: '亲亲', 110: '吓', 111: '可怜', 112: '菜刀',
  114: '篮球', 116: '示爱', 118: '抱拳', 119: '勾引', 120: '拳头', 121: '差劲', 123: 'NO',
  124: 'OK', 125: '转圈', 129: '挥手', 137: '鞭炮', 144: '喝彩', 146: '爆筋', 147: '棒棒糖',
  169: '手枪', 171: '茶', 172: '眨眼睛', 173: '泪奔', 174: '无奈', 175: '卖萌', 176: '小纠结',
  177: '喷血', 178: '斜眼笑', 179: 'doge', 181: '骚扰', 182: '笑哭', 183: '我最美', 185: '羊驼',
  187: '幽灵', 201: '点赞', 212: '托腮', 262: '脑阔疼', 263: '沧桑', 264: '捂脸', 265: '辣眼睛',
  266: '哦哟', 267: '头秃', 268: '问号脸', 269: '暗中观察', 270: 'emm', 271: '吃瓜', 272: '呵呵哒',
  273: '我酸了', 277: '汪汪', 281: '无眼笑', 282: '敬礼', 283: '狂笑', 284: '面无表情', 285: '摸鱼',
  286: '魔鬼笑', 287: '哦', 289: '睁眼', 293: '摸锦鲤', 294: '期待', 295: '拿到红包', 297: '拜谢',
  298: '元宝', 299: '牛啊', 300: '胖三斤', 302: '滑雪', 303: '右拜年', 305: '右亲亲', 306: '牛气冲天',
  307: '喵喵', 311: '打call', 312: '变形', 314: '仔细分析', 317: '菜汪', 318: '崇拜', 319: '比心',
  320: '庆祝', 323: '嫌弃', 324: '吃糖', 325: '惊吓', 326: '生气', 332: '举牌牌', 333: '烟花',
  334: '虎虎生威', 336: '豹富', 337: '花朵脸', 338: '我想开了', 339: '舔屏', 341: '打招呼',
  342: '酸Q', 343: '我方了', 344: '大怨种', 345: '红包多多', 346: '你真棒棒', 347: '大展宏兔',
  349: '坚强', 350: '贴贴', 351: '敲敲', 352: '咦', 353: '拜托', 354: '尊嘟假嘟', 355: '耶',
  356: '666', 357: '裂开',
}

export function hasBundledFace(faceId: number | string): boolean {
  const num = typeof faceId === 'number' ? faceId : Number(faceId)
  return Number.isInteger(num) && QQ_FACE_ID_SET.has(num)
}

export function getFaceName(faceId: number | string): string {
  const num = typeof faceId === 'number' ? faceId : Number(faceId)
  if (Number.isInteger(num) && QQ_FACE_NAMES[num]) return QQ_FACE_NAMES[num]
  return `表情${faceId}`
}

export function getFaceImageUrl(faceId: number | string): string {
  return faceUrl(`${faceId}.png`)
}

export function getUnicodeEmojiImageUrl(codePoint: number): string {
  return faceUrl(`emoji-${codePoint.toString(16)}.png`)
}

/** Resolves an emoji reaction icon URL (emojiType 1 = QQ face, 2 = Unicode codePoint). */
export function getReactionEmojiUrl(emojiId: string, emojiType?: number | string): string {
  const num = Number.parseInt(emojiId, 10)
  const isUnicode = String(emojiType) === '2' || (emojiType === undefined && Number.isFinite(num) && num > 1000)
  if (isUnicode && Number.isFinite(num) && num > 0) {
    return getUnicodeEmojiImageUrl(num)
  }
  return getFaceImageUrl(emojiId)
}

/** Converts a Unicode reaction emojiId (decimal code point) back to its glyph when possible. */
export function reactionEmojiChar(emojiId: string, emojiType?: number | string): string | null {
  const num = Number.parseInt(emojiId, 10)
  const isUnicode = String(emojiType) === '2' || (emojiType === undefined && Number.isFinite(num) && num > 1000)
  if (!isUnicode || !Number.isFinite(num) || num <= 0 || num > 0x10ffff) return null
  try {
    return String.fromCodePoint(num)
  } catch {
    return null
  }
}
