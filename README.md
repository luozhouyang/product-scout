# Open Product Scout

本地优先的 AI 选品工作台：Electron 桌面应用 + 浏览器扩展采集 + SQLite 证据库 + 可验证的分析/利润/报告引擎 + Agent（MCP + Skills）。

## 当前状态

核心链路已实现：Etsy/Temu 采集、数据清洗与观测、六大分析引擎、机会评分、利润计算、报告导出、Agent 流式对话、MCP 工具、Skills 与 Prompt Injection 防护；设置页覆盖平台、数据源、扩展、AI Provider、Skills 与数据库。

当前限制：

- Etsy/Temu 页面结构会变化；选择器集中在 Adapter，失败时返回 `EXTRACTION_FAILED`，不猜测数据。
- 评论/趋势等缺少来源时显示“数据不足/不可用”，不补 0。
- 市场分析基于本地已持久化的 Listing；不代表平台全量市场。
- 供应商连接器需要调用方配置的授权 JSON 端点，不做抓取、自动下单或议价。
- Agent E2E 在缺少 Electron 二进制或构建产物时会自动跳过，不下载浏览器。

## 技术栈

- **pnpm workspaces** + **Vite+**（开发、构建、测试、lint、格式化、任务编排）
- **Electron** + React 19 + TanStack Router/Query
- **SQLite + Drizzle**（本地优先、FTS5）
- **AI SDK 7**：`ToolLoopAgent`、`useChat`、自定义 IPC `ChatTransport`（不启动本地 HTTP 端口）
- **MCP**：进程内工具注册表 + stdio Server，同一份 27 个工具定义
- **Playwright**：Electron 与扩展 E2E（缺少构建/浏览器时跳过）
- **Node.js >= 22.18.0**、**pnpm 12**

## 目录结构

```text
.
├── apps/
│   ├── desktop/        # Electron main / preload / React renderer
│   └── extension/      # WXT Chrome MV3 扩展与页面适配器
├── packages/
│   ├── contracts/      # IPC、领域 Schema、事件
│   ├── shared/         # 错误、ID、时间、脱敏等基础工具
│   ├── database/       # SQLite Schema、迁移、Repository
│   ├── core/           # 应用服务与组合根
│   ├── task-engine/    # 持久化任务调度/执行
│   ├── connector-sdk/  # Connector 契约与 Registry
│   ├── connectors/     # Etsy/Temu/趋势/评论/供应商连接器
│   ├── data-engine/    # 归一化、去重、质量评估、管线
│   ├── intelligence/   # 发现、市场、客户、竞争、评分、进入策略
│   ├── profit-engine/  # 成本、费用规则、利润与模拟
│   ├── report-engine/  # Markdown/HTML/CSV/XLSX 报告
│   ├── agent-runtime/  # AI SDK 7 Agent、Planner、Executor、Skills、Safety
│   ├── mcp-server/     # MCP 工具、资源、进程内客户端、stdio Server
│   └── ui/             # shadcn/Base UI + Tailwind 组件
├── skills/             # 六大研究 Skill + 平台 Skill
├── resources/native-host/ # Native Messaging Host（pkg 单文件）
├── tools/              # 边界检查等仓库工具
├── tests/              # 集成、fixture、Playwright E2E
└── docs/               # 本地设计/验收文档（gitignored）
```

## 常用命令

| 命令                                                | 作用                                              |
| --------------------------------------------------- | ------------------------------------------------- |
| `pnpm install`                                      | 安装依赖                                          |
| `pnpm dev`                                          | 启动桌面开发环境                                  |
| `pnpm check`                                        | 格式检查 + lint + 类型检查                        |
| `pnpm check:fix`                                    | 自动格式化并修复可修复的 lint 问题                |
| `pnpm check:boundaries`                             | 校验 workspace 依赖边界                           |
| `pnpm test`                                         | 运行全部单元/集成测试                             |
| `pnpm build`                                        | 构建全部 workspace（native-host 使用本机 target） |
| `pnpm ready`                                        | check + boundaries + test + build                 |
| `pnpm --filter @product-intelligence/desktop build` | 只构建桌面应用                                    |
| `pnpm exec playwright test`                         | 运行 E2E（不可用时自动跳过）                      |

## 开发与验证

```bash
pnpm install
pnpm check
pnpm check:boundaries
pnpm test
pnpm build
```

测试不访问外网。E2E 需要先构建桌面应用并安装 Electron；缺失时 `test.skip` 而不是伪造通过。Native Host 发布构建使用 `pnpm --filter @product-intelligence/native-host build:release`（多平台 target）；本机 `build` 只打包 host target，避免跨架构 base binary 在本地失败。

## 扩展加载

1. 构建扩展：`pnpm --filter @product-intelligence/extension build`。
2. Chrome/Edge 打开 `chrome://extensions`，启用开发者模式。
3. “加载已解压的扩展程序”，选择 `apps/extension/.output/chrome-mv3`。
4. 开发模式还需构建本机 Native Host：`pnpm --filter @product-intelligence/native-host build`。
5. 在桌面设置 → Extension 中填写扩展 ID 并 **Save ID**，再点 **Install for Chrome**。

扩展 ID 由加载目录的绝对路径决定。重新构建后请覆盖同一目录再点“重新加载”，不要换目录加载，否则 ID 会变化，需要重新保存 ID 并安装 Native Host。

桌面与扩展通过本地 Socket + Native Messaging 通信；采集失败、验证码、403/429 会显式停止并提示，不实现绕过。

## 安全与数据

- API Key 只存在 Electron main，使用 `safeStorage` 加密；渲染进程永不回读，日志/错误脱敏。
- 外部页面、评论、工具结果进入模型上下文前会加 `<untrusted-data>` 围栏并限长。
- 高风险工具需要应用/用户确认；模型输入不能自行确认。
- 无数据时显示缺失/不可用，不生成虚构供应商、销量或证据。
- 仅采集正常页面，不绕过平台限制，不存储无关个人信息。

## 已知限制

- Etsy/Temu DOM 变化需要更新 Adapter 与 Fixture。
- 市场客户分析依赖评论数据；当前未接评论 Repository 时明确显示不可用。
- 趋势页在无关键词观测时显示空状态。
- 供应商连接器（Alibaba/1688）已注册到 `ConnectorRegistry`，但默认未配置授权 JSON endpoint，采集返回不可用；不抓取页面，也不生成虚构供应商。
- 跨平台市场分析需要先校准商品口径、市场覆盖、统计周期与销量估算方法，首期不做直接对比。

## 设计文档

`docs/` 为本地设计/实施文档目录，按仓库策略不提交到版本库。
