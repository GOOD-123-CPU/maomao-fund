'use client'

// 视图级错误边界：任一子树抛错时展示终端风格的降级卡片，
// 而不是整页白屏（lightweight-charts / fetch 等第三方异常兜底）。

import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface ErrorBoundaryProps {
  /** 降级卡片顶部的区块标识（终端风格小写 slug） */
  section: string
  children: ReactNode
}

interface ErrorBoundaryState {
  error: Error | null
}

export class ViewErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // 仅记录到控制台；UI 上只暴露可读信息
    console.error(`[view-error-boundary:${this.props.section}]`, error, info.componentStack)
  }

  private reset = () => {
    this.setState({ error: null })
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="panel mx-auto flex w-full max-w-xl flex-col items-center gap-3 p-8 text-center" role="alert">
        <span className="flex size-10 items-center justify-center rounded-full border border-danger/40 bg-danger/10" aria-hidden>
          <AlertTriangle className="size-5 text-danger" />
        </span>
        <p className="micro-label text-danger">RENDER FAULT · {this.props.section}</p>
        <h2 className="text-lg font-bold">该区块渲染中断</h2>
        <p className="text-sm leading-6 text-muted-foreground">
          其余区块不受影响。可尝试重新载入此区块；若持续出现，请回到首页重新发起研究。
        </p>
        <div className="mt-1 flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={this.reset}>
            重新载入区块
          </Button>
          <Button size="sm" variant="ghost" onClick={() => window.location.reload()}>
            刷新整页
          </Button>
        </div>
      </div>
    )
  }
}
