'use client'

// 猫猫fund · 全局搜索命令面板（NAV-01 · V2 精简版）
// - 仅保留「快捷模块」分组 + 研究草稿（「最近研究」分组已按用户要求移除，研究记录入口走侧边栏）
// - 快捷模块：9 个专业工具直达（写死清单，label/desc 走 i18n）
// - 研究草稿：输入新问题后仅填入首页草稿（sessionStorage mm.pending-query + 焦点事件），
//   绝不在面板内意外启动真实研究（不触发付费流水线）
// - 必备交互：↑↓ 选择 · Enter 打开 · Esc 关闭（cmdk 内建）；无匹配时给「填入首页草稿」引导

import { useState } from 'react'
import {
  FileCheck2,
  Gavel,
  Globe,
  LineChart,
  Newspaper,
  PieChart,
  Pipette,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command'
import type { OpenSessionFn } from '@/lib/client-utils'
import { useI18n } from '@/lib/i18n/provider'
import type { AllKey } from '@/lib/i18n/strings'

export type ModuleKey = 'filings' | 'forecast' | 'evidence' | 'portfolio' | 'slang' | 'pipeline' | 'market' | 'watchlist' | 'news'

interface GlobalSearchDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 研究草稿动作：只预填首页草稿，不启动研究（语义见 search.draftAction） */
  onDraftResearch: (query: string) => void
  onOpenSession: OpenSessionFn
  openModule: (key: ModuleKey) => void
}

const MODULES: { key: ModuleKey; labelKey: AllKey; descKey: AllKey; icon: typeof Search; shortcut: string }[] = [
  { key: 'filings', labelKey: 'nav.tools.filings', descKey: 'search.mod.filingsDesc', icon: FileCheck2, shortcut: 'F' },
  { key: 'forecast', labelKey: 'nav.tools.forecast', descKey: 'search.mod.forecastDesc', icon: LineChart, shortcut: 'P' },
  { key: 'evidence', labelKey: 'nav.tools.evidence', descKey: 'search.mod.evidenceDesc', icon: ShieldCheck, shortcut: 'E' },
  { key: 'market', labelKey: 'nav.tools.market', descKey: 'search.mod.marketDesc', icon: Globe, shortcut: 'G' },
  { key: 'news', labelKey: 'nav.tools.news', descKey: 'search.mod.newsDesc', icon: Newspaper, shortcut: 'N' },
  { key: 'watchlist', labelKey: 'nav.tools.watchlist', descKey: 'search.mod.watchlistDesc', icon: Star, shortcut: 'W' },
  { key: 'portfolio', labelKey: 'nav.tools.portfolio', descKey: 'search.mod.portfolioDesc', icon: PieChart, shortcut: 'C' },
  { key: 'slang', labelKey: 'search.mod.slang', descKey: 'search.mod.slangDesc', icon: Pipette, shortcut: 'S' },
  { key: 'pipeline', labelKey: 'search.mod.pipeline', descKey: 'search.mod.pipelineDesc', icon: Gavel, shortcut: 'M' },
]

export function GlobalSearchDialog({ open, onOpenChange, onDraftResearch, openModule }: GlobalSearchDialogProps) {
  const { t } = useI18n()
  const [value, setValue] = useState('')
  const query = value.trim()

  const run = (fn: () => void) => {
    onOpenChange(false)
    fn()
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('search.dialogTitle')}
      description={t('search.dialogDesc')}
      className="max-w-xl [&_[cmdk-group-heading]]:micro-label [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5"
    >
      <CommandInput
        placeholder={t('search.placeholder')}
        value={value}
        onValueChange={setValue}
      />
      <CommandList className="nice-scroll max-h-[60vh]">
        <CommandEmpty>
          <span className="text-sm text-muted-foreground">{t('search.noResults')}</span>
        </CommandEmpty>

        {/* 快捷模块 */}
        <CommandGroup heading={t('search.groupModules')}>
          {MODULES.map((m) => (
            <CommandItem
              key={m.key}
              value={`module-${m.key}-${t(m.labelKey)}-${t(m.descKey)}`}
              onSelect={() => run(() => openModule(m.key))}
              className="gap-2.5"
            >
              <m.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate">
                {t(m.labelKey)}
                <span className="text-muted-foreground"> · {t(m.descKey)}</span>
              </span>
              <CommandShortcut>{m.shortcut}</CommandShortcut>
            </CommandItem>
          ))}
        </CommandGroup>

        {/* 研究草稿：只预填首页草稿，不启动真实研究 */}
        {query.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading={t('search.groupDraft')}>
              <CommandItem
                value={`draft-${query}`}
                onSelect={() => run(() => onDraftResearch(query))}
                className="gap-2.5 text-primary data-[selected=true]:text-primary"
              >
                <Sparkles className="size-4 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{t('search.draftAction', { query })}</span>
                <CommandShortcut>Enter</CommandShortcut>
              </CommandItem>
            </CommandGroup>
          </>
        )}
      </CommandList>
    </CommandDialog>
  )
}
