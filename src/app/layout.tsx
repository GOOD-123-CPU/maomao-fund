import { AuthProvider } from "@/components/auth/auth-provider";
import type { Metadata, Viewport } from "next";
// V3.2：UI 正文使用系统字体栈（globals.css @theme --font-sans），不再加载 Geist Sans；
// Geist Mono 仅保留给数据/代码（.num/.tabular），符合规范「等宽仅用于数据与代码」。
import { Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { ThemeProvider } from "@/components/theme-provider";
import { I18nProvider } from "@/lib/i18n/provider";

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Catlas - 猫眼知微，智绘全局",
  description:
    "核对已登记财报来源与财务口径，生成同行比较和复核报告；模型分析、辩论与风控为研究提供辅助，资料不足时暂停投资决策。",
  keywords: ["Catlas", "AI 投资研究", "多智能体", "投资研究", "财报核验", "证据链"],
  icons: {
    icon: [
      { url: "/icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-64.png", sizes: "64x64", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/logo.svg", type: "image/svg+xml" },
    ],
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    title: "Catlas - 猫眼知微，智绘全局",
    description: "多智能体投研流水线 + 财报证据工程：可解释、可追溯的研究结论",
    siteName: "Catlas",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#24221f" },
    { media: "(prefers-color-scheme: light)", color: "#faf9f6" },
  ],
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body
        className={`${geistMono.variable} antialiased bg-background text-foreground`}
      >
        {/* 涨跌配色偏好：HTML 解析阶段同步执行，首帧前生效（默认 cn=红涨绿跌 / intl=绿涨红跌），零闪烁 */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var m=localStorage.getItem('mm.updown');document.documentElement.dataset.updown=m==='intl'?'intl':'cn'}catch(e){document.documentElement.dataset.updown='cn'}",
          }}
        />
        {/* 表格密度偏好（V3.2 设置面板）：舒适（默认）/ 紧凑，首帧前同步写入避免闪烁 */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('mm.density')==='compact')document.documentElement.dataset.density='compact'}catch(e){}",
          }}
        />
        {/* 配色方案偏好（V8 外观体系）：claude（默认，不设属性）/ chatgpt / deepseek / custom（DIY），
            首帧前同步写入避免闪烁；custom 需同步应用激活方案的三个 CSS 变量 */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var s=localStorage.getItem('mm.skin');if(s==='chatgpt'||s==='deepseek'){document.documentElement.dataset.skin=s}else if(s==='custom'){var l=[];try{l=JSON.parse(localStorage.getItem('mm.custom-skins')||'[]')}catch(e){}var a=localStorage.getItem('mm.custom-active');var f=l.find(function(x){return x&&x.id===a})||null;document.documentElement.dataset.skin='custom';if(f){var st=document.documentElement.style;st.setProperty('--custom-primary',f.primary);st.setProperty('--custom-bg-light',f.bgLight);st.setProperty('--custom-bg-dark',f.bgDark)}}}catch(e){}",
          }}
        />
        {/* 界面语言 / 书写方向（规格 §8.1/§8.5）：首帧前同步写入 <html lang dir>，避免闪烁。
            无 mm.lang 时不改写（SSR 默认 zh-Hans/LTR）；运行时由 I18nProvider 解析浏览器语言 */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var t=localStorage.getItem('mm.lang-tag'),d=localStorage.getItem('mm.dir');if(t)document.documentElement.lang=t;if(d==='rtl')document.documentElement.dir='rtl';if(t)document.documentElement.dataset.lang=localStorage.getItem('mm.lang')||''}catch(e){}",
          }}
        />
        {/* V3.2：enableSystem 开启「跟随系统」，默认仍为 dark（存量用户零变化） */}
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange>
          <I18nProvider>
            <AuthProvider>{children}</AuthProvider>
            <Toaster />
          </I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
