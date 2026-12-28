export { DEFAULT_SYSTEM_PROMPT } from '../src/config/prompts.js'
import { DEFAULT_SYSTEM_PROMPT } from '../src/config/prompts.js'

let systemLocaleFallback = ''

// macOS/Windows 通常不设置 LANG 等环境变量，由主进程在 app ready 后传入系统语言兜底
export function setSystemLocaleFallback(locale) {
  systemLocaleFallback = typeof locale === 'string' ? locale : ''
}

// 依据系统语言环境（LANG / LC_*）决定默认界面语言：
// 中文环境保持 zh-CN，其余环境回退英文 en-US
export function resolveSystemLanguage(env = process.env) {
  const raw = env.LC_ALL || env.LC_MESSAGES || env.LANG || env.LANGUAGE || systemLocaleFallback || ''
  return /^zh(?:$|[-_.@])/i.test(String(raw).trim()) ? 'zh-CN' : 'en-US'
}

export function defaultConfig() {
  return {
    language: resolveSystemLanguage(),
    theme: 'light',
    // 主进程运行日志：默认开启，兼容已有版本的行为
    runtimeLogsEnabled: true,
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    noteFimCompletion: true,
    // 侧边栏可选功能模块：默认全部开启，兼容旧配置时缺失字段也视为开启
    sidebarModules: {
      drawing: true,
      schedule: true,
      automation: true
    },
    backup: {
      enabled: false,
      interval: 'daily',
      lastBackupAt: null,
      autoDir: null,
      maxKeep: 7
    },
    // 日程到期提醒：有时间的日程提前 N 分钟提醒；全天日程在到期日指定时间提醒
    reminderLeadMinutes: 60,
    reminderAllDayTime: '09:30',
    // 对话历史自动清理：默认关闭，开启后按阈值清理超过指定时间未活动的会话
    history: {
      autoClean: false,
      cleanBefore: '3months', // '1month' | '3months' | '6months' | '1year'
      lastCleanAt: null
    },
    rag: {},
    python: {
      path: null
    }
  }
}
