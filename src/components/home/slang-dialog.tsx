'use client'

// 股票黑话大词典 · 终端词典浏览器 + 短线黑话翻译器（HOME-01：区块标题 / 按钮 / 状态标签 i18n 化）
// 数据源：src/lib/data/slang-dictionary.ts（28 大类全量词条，纯前端检索/翻译，零 API）
// 词条释义 / 分类名 / 示例草稿为词典数据内容，保持原文（数据内容保护）

import { useDeferredValue, useMemo, useState } from 'react'
import { BookOpenText, ChevronDown, Languages, Search, ShieldAlert, Sparkles, X } from 'lucide-react'
import {
  SLANG_CATEGORIES,
  SLANG_TERMS,
  SLANG_TERMS_COUNT,
  searchSlang,
  segmentBySlang,
  type SlangEntry,
} from '@/lib/data/slang-dictionary'
import { CHIP_CLS } from '@/lib/terminal-ui'
import { cn } from '@/lib/utils'
import { useI18n } from '@/lib/i18n/provider'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

const CAT_NAME: Record<string, string> = Object.fromEntries(SLANG_CATEGORIES.map((c) => [c.id, c.name]))

export function SlangDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { t } = useI18n()
  const [tab, setTab] = useState<'dict' | 'translator'>('dict')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<string | null>(null)

  // 翻译器状态（示例草稿为词典数据内容，保持原文）
  const [draft, setDraft] = useState('今天主线分歧，高标核按钮，中军承接还行，下午板块回流，龙头炸板后弱转强回封，明天看一进二和高低切。')
  // 展开的术语释义（key = cat:term；原 title 提示触屏不可达，改为点按展开）
  const [openTermKey, setOpenTermKey] = useState<string | null>(null)
  const deferredDraft = useDeferredValue(draft)
  const segs = useMemo(() => segmentBySlang(deferredDraft), [deferredDraft])
  const hits = useMemo(() => segs.filter((s) => s.hit).map((s) => s.hit!), [segs])

  const results = useMemo(() => searchSlang(q, cat), [q, cat])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="panel-flat max-h-[88vh] gap-0 overflow-hidden p-0 sm:max-w-3xl"
        aria-describedby={undefined}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{t('slang.title')}</DialogTitle>
          <DialogDescription>{t('slang.subtitle')}</DialogDescription>
        </DialogHeader>

        {/* 头部（sticky 毛玻璃） */}
        <div className="sticky top-0 z-10 border-b border-border/70 bg-background/85 backdrop-blur-md">
          <div className="flex items-center gap-3 px-5 pb-3 pt-4">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-sm border border-primary/40 bg-primary/10 text-primary">
              <BookOpenText className="size-4.5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="flex items-baseline gap-2 text-base font-bold tracking-tight">
                {t('slang.title')}
                <span className={cn(CHIP_CLS, 'border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-primary')}>
                  {t('slang.termsCount', { count: SLANG_TERMS_COUNT })}
                </span>
              </h2>
              <p className="num mt-0.5 text-xs uppercase tracking-[0.14em] text-muted-foreground">
                Market Slang Dictionary · A股 / 港股 / 美股 / 打板圈 / ETF圈
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="relative size-9 shrink-0 after:absolute after:-inset-1.5 after:rounded-md after:content-['']"
              onClick={() => onOpenChange(false)}
              aria-label={t('slang.closeAria')}
            >
              <X className="size-4" aria-hidden />
            </Button>
          </div>

          {/* 双 Tab：词典 / 翻译器 */}
          <div role="tablist" aria-label={t('slang.tablistAria')} className="flex items-center gap-1 px-5">
            {(
              [
                { key: 'dict', label: t('slang.dictTab'), Icon: BookOpenText },
                { key: 'translator', label: t('slang.translatorTab'), Icon: Languages },
              ] as const
            ).map(({ key, label, Icon }) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={cn(
                  '-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors duration-150',
                  tab === key
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-3.5" aria-hidden />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="nice-scroll max-h-[calc(88vh-7.5rem)] overflow-y-auto">
          {tab === 'dict' ? (
            <div className="p-5 pt-4">
              {/* 搜索 + 分类筛选 */}
              <div className="relative">
                <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={t('slang.searchPlaceholder')}
                  className="h-9 ps-9 text-sm"
                  aria-label={t('slang.searchAria')}
                />
              </div>
              <div className="nice-scroll mt-3 flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label={t('slang.filterAria')}>
                <button
                  type="button"
                  aria-pressed={cat === null}
                  onClick={() => setCat(null)}
                  className={cn(
                    'num shrink-0 rounded-sm border px-2 py-1 text-xs font-semibold uppercase tracking-[0.12em] transition-colors duration-150',
                    cat === null ? 'border-primary/50 bg-primary/15 text-primary' : 'border-border bg-muted/30 text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t('slang.allCategories', { count: SLANG_TERMS_COUNT })}
                </button>
                {SLANG_CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={cat === c.id}
                    title={c.desc}
                    onClick={() => setCat(cat === c.id ? null : c.id)}
                    className={cn(
                      'shrink-0 rounded-sm border px-2 py-1 text-xs font-medium transition-colors duration-150',
                      cat === c.id ? 'border-primary/50 bg-primary/15 text-primary' : 'border-border bg-muted/30 text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {c.name}
                  </button>
                ))}
              </div>

              {/* 词条列表 */}
              {results.length === 0 ? (
                <div className="flex flex-col items-center gap-2 border border-dashed border-border/70 px-6 py-12 text-center">
                  <Search className="size-6 text-muted-foreground/60" aria-hidden />
                  <p className="text-sm text-muted-foreground">{t('slang.noMatch')}</p>
                </div>
              ) : (
                <div className="mt-4 grid gap-px overflow-hidden rounded-sm border border-border/60 bg-border/50 sm:grid-cols-2">
                  {results.map((entry) => (
                    <TermCell key={`${entry.cat}-${entry.term}`} entry={entry} />
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4 p-5 pt-4">
              <div>
                <p className="micro-label mb-2">{t('slang.inputLabel')}</p>
                <Textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={4}
                  className="resize-none bg-muted/20 text-sm leading-relaxed"
                  placeholder={t('slang.inputPlaceholder')}
                  aria-label={t('slang.inputAria')}
                />
              </div>

              {/* 高亮回显：黑话词金色下划线，点按展开/收起释义（原 title 触屏不可达，已改为可点击展开） */}
              <div>
                <p className="micro-label mb-2">{t('slang.detected', { count: hits.length })}</p>
                <div className="min-h-[3rem] rounded-sm border border-border/70 bg-muted/10 p-3 text-sm leading-loose">
                  {segs.length === 1 && !segs[0].hit ? (
                    <span className="text-muted-foreground">{t('slang.noHit')}</span>
                  ) : (
                    segs.map((s, i) => {
                      if (!s.hit) return <span key={i}>{s.text}</span>
                      const key = `${s.hit.cat}:${s.hit.term}`
                      const termOpen = openTermKey === key
                      return (
                        <button
                          key={i}
                          type="button"
                          aria-expanded={termOpen}
                          onClick={() => setOpenTermKey(termOpen ? null : key)}
                          className="inline-flex cursor-pointer items-baseline gap-0.5 rounded-sm border-b-2 border-primary/70 bg-primary/10 px-0.5 font-medium text-primary outline-none transition-colors duration-150 hover:bg-primary/20 focus-visible:ring-2 focus-visible:ring-primary/50"
                        >
                          {s.text}
                          <ChevronDown
                            aria-hidden
                            className={cn('size-3 shrink-0 self-center transition-transform duration-200', termOpen && 'rotate-180')}
                          />
                        </button>
                      )
                    })
                  )}
                </div>
                {/* 点按展开的释义面板：text-xs text-muted-foreground，与「人话翻译」同源口径 */}
                {(() => {
                  const openHit = hits.find((h) => `${h.cat}:${h.term}` === openTermKey) ?? null
                  if (!openHit) return null
                  return (
                    <p className="mt-2 rounded-sm border border-border/50 bg-muted/15 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                      <span className="font-semibold text-primary">【{CAT_NAME[openHit.cat] ?? openHit.cat}】{openHit.term}</span>
                      ：{openHit.meaning}
                      {openHit.note && <span className="mt-0.5 block text-xs text-hold">⚠ {openHit.note}</span>}
                    </p>
                  )
                })()}
              </div>

              {/* 人话翻译 */}
              {hits.length > 0 && (
                <div>
                  <p className="micro-label mb-2">{t('slang.plainTitle')}</p>
                  <div className="grid gap-px overflow-hidden rounded-sm border border-border/60 bg-border/50 sm:grid-cols-2">
                    {hits.map((h) => (
                      <div key={h.term} className="bg-background p-3">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold text-primary">{h.term}</span>
                          <span className={cn(CHIP_CLS, 'border border-border/70 bg-muted/30 text-muted-foreground')}>
                            {CAT_NAME[h.cat] ?? h.cat}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-foreground/85">{h.meaning}</p>
                        {h.note && <p className="mt-1 text-xs text-hold">⚠ {h.note}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-start gap-2 rounded-sm border border-hold/30 bg-hold/5 p-3">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-hold" aria-hidden />
                <p className="text-xs leading-relaxed text-foreground/80">{t('slang.disclaimer')}</p>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function TermCell({ entry }: { entry: SlangEntry }) {
  return (
    <div className="group bg-background p-3 transition-colors duration-150 hover:bg-muted/40">
      <div className="flex items-center gap-1.5">
        <span className="text-sm font-semibold text-foreground group-hover:text-primary">{entry.term}</span>
        <span className={cn(CHIP_CLS, 'border border-border/70 bg-muted/30 text-muted-foreground')}>
          {CAT_NAME[entry.cat] ?? entry.cat}
        </span>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-foreground/80">{entry.meaning}</p>
      {entry.note && <p className="mt-1 text-xs text-hold">⚠ {entry.note}</p>}
    </div>
  )
}

/** 词条总数徽标（hero 入口按钮内使用） */
export function SlangEntryLabel() {
  const { t } = useI18n()
  return (
    <>
      <Sparkles className="size-3" aria-hidden />
      {t('slang.entryLabel')}
    </>
  )
}
