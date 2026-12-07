# Open Product Scout

AI 选品系统：本地 Electron 桌面应用 + 浏览器扩展采集数据。

## 当前状态

仓库已初始化为 pnpm + Vite+ monorepo，目前只有根级骨架，`apps/` 下的应用尚未创建。

## 技术栈

- **pnpm workspaces**：依赖与工作区管理
- **Vite+**：统一的开发、构建、测试、lint、格式化与任务编排工具链
  - Vite / Rolldown：开发服务器与构建
  - Vitest：测试
  - Oxlint / Oxfmt：lint 与格式化
  - Vite Task：带缓存的 monorepo 任务编排
- **Node.js >= 22.18.0**（推荐使用 `.nvmrc` 中的版本）

## 目录结构

```text
.
├── apps/          # 应用（Electron 桌面端、浏览器扩展，待创建）
├── packages/      # 共享包（类型、协议、核心逻辑，待创建）
├── tools/         # 仓库工具与代码生成器（待创建）
├── docs/          # 设计文档
├── vite.config.ts # Vite+ 统一配置（lint / fmt / task runner）
├── pnpm-workspace.yaml
└── package.json
```

## 环境要求

- Node.js >= 22.18.0（见 `package.json` 的 `engines`）
- pnpm 12（见 `packageManager` 字段）

## 常用命令

| 命令             | 作用                                 |
| ---------------- | ------------------------------------ |
| `pnpm install`   | 安装依赖                             |
| `pnpm check`     | 格式检查 + lint + 类型检查           |
| `pnpm check:fix` | 自动格式化并修复可修复的 lint 问题   |
| `pnpm test`      | 在所有工作区包中运行测试             |
| `pnpm build`     | 在所有工作区包中执行构建             |
| `pnpm dev`       | 启动应用开发服务器（添加应用后生效） |
| `pnpm ready`     | 依次执行检查、测试与构建             |

## 添加应用

后续在 `apps/` 下创建应用后，pnpm workspace 与 Vite+ 会自动识别。添加后可直接使用：

```bash
pnpm --filter <package-name> dev
pnpm exec vp -C apps/<app-dir> dev
```

## 设计文档

- [Monorepo 初始化设计](docs/superpowers/specs/2026-12-07-monorepo-init-design.md)
