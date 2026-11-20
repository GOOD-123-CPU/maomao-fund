import { cn } from "@/lib/utils"

/**
 * 统一骨架屏（全站加载占位唯一规范）：
 * 终端 shimmer 扫描（.shimmer 内建 relative + overflow-hidden + 扫光）+ muted 底色。
 * 宽高、圆角、间距由调用处 className 决定；如需分层可覆盖 bg-*。
 * 注意：状态指示类动效（TerminalWait 发丝线 / Stepper 当前步扫描 / 运行中细进度线）
 * 属于「进行中」状态而非加载占位，继续直接使用 .shimmer 类，不套 Skeleton。
 */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("shimmer rounded-md bg-muted/70", className)}
      {...props}
    />
  )
}

export { Skeleton }
