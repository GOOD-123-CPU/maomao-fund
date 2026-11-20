# Qoder 开发与部署交接

## 最短部署流程

前置条件：GitHub 仓库访问权限、Git、运行中的 Docker Engine（或 Docker Desktop Linux 容器模式）与 Docker Compose v2，能够联网下载镜像和 npm 依赖。建议至少 4 GB 可用内存、10 GB 磁盘。模型调用另需自己的服务账户与有效密钥。

```sh
git clone https://github.com/GOOD-123-CPU/maomao-fund.git
cd maomao-fund
```

Windows PowerShell：`Copy-Item .env.example .env`。macOS/Linux：`cp .env.example .env`。

编辑 `.env`，填写 `DEEPSEEK_API_KEY`。官方接口默认 `DEEPSEEK_BASE_URL=https://api.deepseek.com`、`DEEPSEEK_MODEL=deepseek-flash`；使用其他兼容服务时同时修改地址和模型名，以该账户可用模型为准。不要把密钥发到聊天、提交到 Git 或写进 Dockerfile。

```sh
docker compose up -d --build --wait
docker compose exec app npm run smoke
```

打开 http://localhost:3000 。查看管理员凭据：

```sh
docker compose exec app node -e "console.log(require('fs').readFileSync('.local/admin-credentials.json','utf8'))"
```

凭据只在首次创建，重启不重置；请保密。无模型密钥也能启动、登录和查看目录，但不能验证 AI 研究生成。健康状态不代表外部模型接口可用。

## 公网部署

使用带持久磁盘的 Linux 主机，运行同样的 Compose 命令。默认只发布到主机 127.0.0.1:3000；用反向代理和 HTTPS 域名转发。把 `.env` 的 `APP_ORIGIN` 改成实际完整网址（例如 https://research.example.com），修改后执行 `docker compose up -d --force-recreate`。代理必须支持长连接、关闭 SSE 缓冲；研究请求可能持续数分钟。根目录 Caddyfile 可供主机上的 Caddy 使用：设置 APP_DOMAIN 为实际域名后加载该配置，自动代理到本机 3000 端口。

仅在需要直接在局域网访问时，在 `.env` 加 `PUBLISH_HOST=0.0.0.0`，同时配置主机防火墙和正确 APP_ORIGIN。容器内部监听地址已由 Compose 设置，不用修改。不是静态网站，不适合直接放 GitHub Pages，也不能使用不持久化 SQLite 的临时实例运行正式数据。

## 数据与更新

Compose 的 database 卷保存 SQLite、财报文档，private 卷保存本机管理员凭据和初始化备份。不要运行 `docker compose down -v`，该命令会删除数据。备份时先 `docker compose stop app`，分别将两个卷内容导出，再启动；恢复应同时恢复对应数据库与私人目录。正式升级前先备份，初始化不会强制接受破坏性表结构更新。

```sh
git pull --ff-only
docker compose up -d --build --wait
docker compose logs --tail=100 app
```

第一次启动会建表、创建管理员、导入股票目录；重启会幂等执行初始化，保留用户和研究数据。SQLite 版本仅支持单个应用实例，不要横向扩容或让多个容器并发初始化同一个卷。

## 在 Qoder 中继续开发

队友接受 GitHub 邀请后克隆仓库，在 Qoder 打开根目录。安装 Node.js 24，然后运行：

```sh
npm ci
npm run setup
npm run dev
```

本地也要复制并编辑 `.env`。开发默认 http://localhost:3000 。生产验证：`npm run typecheck:app`、`npm test`、`npm run build`、`npm start`，另开终端运行 `npm run smoke`。依赖由 package-lock.json 固定，变更依赖时一起提交锁文件。

不要提交 `.env`、`.local`、数据库、上传文件或 node_modules。基于真实新增工作保留 Qoder 开发记录、Git 提交和演示，原代码来源与比赛合规性按实际情况说明。

## 外部能力边界

- AI 研究、问答、财报核验：需要有效的兼容模型服务，模型可用性、额度、网络由部署方提供。
- 行情与公司新闻：依赖公开上游，可能限流或不可达。
- 预测页面：仓库自带历史快照与导出模型，属于实验展示。
- 语音、图片理解、旧网络检索、ZAI 备援：依赖原沙盒 SDK，默认 ENABLE_ZAI=false，普通服务器不承诺可用。启用前必须自行提供 SDK 所需环境并实测。
- 模型菜单保留了历史可选模型；默认使用 deepseek-flash。其他模型必须由所配置的供应商实际提供，不保证填写一个主通道密钥就能使用全部模型。

## 验收

`/api/health` 检查进程；`/api/ready` 检查账户表与股票目录，并显示模型密钥是否已配置（不验证额度或模型响应）。`npm run smoke` 检查页面、就绪、管理员登录及会话。GitHub Actions 的 Deployment check 在空 Linux 环境执行类型检查、回归测试、容器构建、初始化和重启后的登录检查。

交付前还应由持有真实服务密钥的人完成一次研究生成、财报 PDF 核验、报告导出和重启后历史记录检查；未执行的外部验收不能视为通过。

模型接口参考：[DeepSeek 官方文档](https://api-docs.deepseek.com/)。模型与接口会变化，应以服务账户可用清单为准。
