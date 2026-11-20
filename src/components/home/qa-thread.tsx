'use client'

// 普通问答模式 · 对话线程（ChatGPT 式）
// - 用户气泡右对齐，助手回答左对齐（Markdown 渲染）
// - 每条回答显示模型元信息（模型名 / 思考模式 / 强度），可一键「就此问题发起研究」
// - 仅客户端内存态：刷新即清（研究模式才有档案归档），新对话按钮清空重开

import { useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Brain, Check, Copy, Loader2, RefreshCcw, ScrollText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/lib/i18n/provider'
import { cn } from '@/lib/utils'

export interface QaTurn {
  role: 'user' | 'assistant'
  content: string
  /** 助手回答的模型元信息 */
  modelLabel?: string
  thinking?: boolean
  intensity?: string
}

const mdComponents: Components = {
  a: (props) => <a {...props} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2" />,
  table: (props) => (
    <div className="nice-scroll my-2 max-w-full overflow-x-auto">
      <table {...props} className="w-full border-collapse text-xs" />
    </div>
  ),
  th: (props) => <th {...props} className="border border-border/60 bg-muted/50 px-2 py-1.5 text-start font-semibold" />,
  td: (props) => <td {...props} className="border border-border/60 px-2 py-1.5 align-top" />,
}

function AssistantBubble({ turn }: { turn: QaTurn }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(turn.content)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      /* 剪贴板不可用忽略 */
    }
  }
  return (
    <div className="group flex flex-col gap-1">
      <div className="prose-sm max-w-none text-sm leading-7 text-foreground [&_ol]:ps-5 [&_ol]:list-decimal [&_p]:my-1.5 [&_pre]:nice-scroll [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted/60 [&_pre]:p-3 [&_ul]:ps-5 [&_ul]:list-disc [&_h1,&_h2,&_h3]:mt-3 [&_h1,&_h2,&_h3]:text-sm [&_h1,&_h2,&_h3]:font-semibold [&_blockquote]:border-s-2 [&_blockquote]:border-border [&_blockquote]:ps-3 [&_blockquote]:text-muted-foreground">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
          {turn.content}
        </ReactMarkdown>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {turn.modelLabel && (
          <span className="micro-label">{t('qa.answerBy', { model: turn.modelLabel })}</span>
        )}
        {turn.thinking && (
          <span className="inline-flex items-center gap-1 rounded-sm border border-primary/40 px-1.5 py-0.5 text-primary">
            <Brain className="size-3" aria-hidden />
            {t('qa.thinkingBadge')}
          </span>
        )}
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 transition-colors hover:bg-accent/60 hover:text-foreground"
        >
          {copied ? <Check className="size-3" aria-hidden /> : <Copy className="size-3" aria-hidden />}
          {copied ? t('qa.copied') : t('qa.copy')}
        </button>
      </div>
    </div>
  )
}

interface QaThreadProps {
  turns: QaTurn[]
  loading: boolean
  onClear: () => void
  /** 「就此问题发起研究」：把指定问题交给研究模式（默认深度） */
  onResearch: (query: string) => void
}

export function QaThread({ turns, loading, onClear, onResearch }: QaThreadProps) {
  const { t } = useI18n()
  if (turns.length === 0 && !loading) return null
  return (
    <div
      id="qa-thread"
      role="log"
      aria-label={t('qa.aria')}
      aria-live="polite"
      className="mx-auto mt-8 flex w-full max-w-[720px] flex-col gap-5 px-1"
    >
      <div className="flex items-center justify-between">
        <span className="micro-label">{t('qa.aria')}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 gap-1.5 text-xs text-muted-foreground"
          onClick={onClear}
        >
          <RefreshCcw className="size-3.5" aria-hidden />
          {t('qa.newChat')}
        </Button>
      </div>

      {turns.map((turn, i) => (
        <div key={i} className={cn('flex', turn.role === 'user' ? 'justify-end' : 'justify-start')}>
          {turn.role === 'user' ? (
            <div className="max-w-[85%] rounded-2xl rounded-ee-sm bg-primary/10 px-4 py-2.5 text-sm leading-6 text-foreground">
              {turn.content}
            </div>
          ) : (
            <div className="w-full min-w-0">
              <AssistantBubble turn={turn} />
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => onResearch(turns[i - 1]?.content ?? '')}
                >
                  <ScrollText className="size-3.5" aria-hidden />
                  {t('qa.toResearch')}
                </Button>
              </div>
            </div>
          )}
        </div>
      ))}

      {loading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
          {t('qa.thinking')}
        </div>
      )}

      <p className="text-center text-xs text-muted-foreground/70">{t('qa.disclaimer')}</p>
    </div>
  )
}
