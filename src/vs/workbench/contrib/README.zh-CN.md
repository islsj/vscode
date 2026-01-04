# VS Code Workbench Contrib 目录说明

此目录包含 VS Code 工作台的各种功能贡献模块。每个子目录代表一个独立的功能模块。

## 目录结构

### 核心功能

| 目录 | 说明 |
|------|------|
| `chat/` | **聊天功能** - AI 聊天界面、Claude 集成、对话管理 |
| `inlineChat/` | **内联聊天** - 编辑器内的 AI 对话功能 |
| `aiAssistant/` | **AI 助手** - 自定义 AI 助手面板和服务 |
| `mcp/` | **MCP 协议** - Model Context Protocol 工具集成 |

### 编辑器功能

| 目录 | 说明 |
|------|------|
| `codeEditor/` | **代码编辑器** - 编辑器核心功能扩展 |
| `codeActions/` | **代码操作** - 快速修复、重构等操作 |
| `inlineCompletions/` | **内联补全** - 代码自动补全 |
| `snippets/` | **代码片段** - 代码模板管理 |
| `format/` | **格式化** - 代码格式化功能 |
| `folding/` | **代码折叠** - 代码块折叠功能 |
| `inlayHints/` | **内联提示** - 参数名、类型等内联显示 |

### 文件和项目管理

| 目录 | 说明 |
|------|------|
| `files/` | **文件** - 文件浏览器、文件操作 |
| `search/` | **搜索** - 全局搜索功能 |
| `searchEditor/` | **搜索编辑器** - 搜索结果编辑器 |
| `scm/` | **源代码管理** - Git 等版本控制集成 |
| `bulkEdit/` | **批量编辑** - 重命名等批量操作预览 |
| `workspace/` | **工作区** - 工作区管理 |
| `workspaces/` | **工作区集合** - 多工作区支持 |

### 调试和测试

| 目录 | 说明 |
|------|------|
| `debug/` | **调试** - 调试器集成和调试界面 |
| `testing/` | **测试** - 测试运行器和测试结果显示 |
| `processExplorer/` | **进程浏览器** - 进程监控工具 |

### 终端

| 目录 | 说明 |
|------|------|
| `terminal/` | **终端** - 集成终端核心功能 |
| `terminalContrib/` | **终端贡献** - 终端附加功能 |
| `externalTerminal/` | **外部终端** - 外部终端集成 |

### 笔记本

| 目录 | 说明 |
|------|------|
| `notebook/` | **笔记本** - Jupyter 笔记本支持 |
| `replNotebook/` | **REPL 笔记本** - 交互式编程环境 |
| `interactive/` | **交互式** - 交互式窗口 |

### 视图和面板

| 目录 | 说明 |
|------|------|
| `outline/` | **大纲** - 文档大纲视图 |
| `timeline/` | **时间线** - 文件历史时间线 |
| `output/` | **输出** - 输出面板 |
| `markers/` | **问题** - 错误和警告面板 |
| `comments/` | **注释** - 代码注释功能 |

### 扩展和设置

| 目录 | 说明 |
|------|------|
| `extensions/` | **扩展** - 扩展管理和市场 |
| `preferences/` | **首选项** - 设置编辑器 |
| `keybindings/` | **键绑定** - 快捷键配置 |
| `themes/` | **主题** - 颜色主题管理 |
| `userDataProfile/` | **用户配置文件** - 配置文件管理 |
| `userDataSync/` | **设置同步** - 跨设备同步设置 |

### 远程和协作

| 目录 | 说明 |
|------|------|
| `remote/` | **远程** - 远程开发支持 |
| `remoteTunnel/` | **远程隧道** - 远程隧道连接 |
| `remoteCodingAgents/` | **远程编码代理** - 远程 AI 代理 |
| `editSessions/` | **编辑会话** - 云端编辑会话 |
| `share/` | **分享** - 代码分享功能 |

### Web 视图

| 目录 | 说明 |
|------|------|
| `webview/` | **Web 视图** - 嵌入式 Web 内容 |
| `webviewPanel/` | **Web 视图面板** - Web 视图面板管理 |
| `webviewView/` | **Web 视图视图** - 侧边栏 Web 视图 |
| `customEditor/` | **自定义编辑器** - 自定义文件编辑器 |

### 辅助功能

| 目录 | 说明 |
|------|------|
| `accessibility/` | **辅助功能** - 无障碍支持 |
| `accessibilitySignals/` | **辅助信号** - 音频/视觉辅助信号 |
| `speech/` | **语音** - 语音识别和合成 |

### 认证和安全

| 目录 | 说明 |
|------|------|
| `authentication/` | **认证** - 账户认证管理 |
| `encryption/` | **加密** - 数据加密服务 |

### 其他功能

| 目录 | 说明 |
|------|------|
| `update/` | **更新** - 应用程序更新 |
| `issue/` | **问题反馈** - Bug 报告和功能请求 |
| `logs/` | **日志** - 日志查看器 |
| `telemetry/` | **遥测** - 使用数据收集 |
| `performance/` | **性能** - 性能监控工具 |
| `localHistory/` | **本地历史** - 文件本地历史记录 |
| `localization/` | **本地化** - 多语言支持 |
| `emmet/` | **Emmet** - HTML/CSS 快速编写 |
| `markdown/` | **Markdown** - Markdown 预览和编辑 |
| `tasks/` | **任务** - 任务运行器 |
| `url/` | **URL** - URL 处理 |
| `opener/` | **打开器** - 外部链接打开 |
| `externalUriOpener/` | **外部 URI 打开器** - 自定义 URI 处理 |
| `splash/` | **启动画面** - 应用启动界面 |
| `surveys/` | **调查** - 用户调查 |
| `tags/` | **标签** - 工作区标签 |
| `welcomeBanner/` | **欢迎横幅** - 欢迎信息 |
| `welcomeGettingStarted/` | **入门指南** - 新手引导 |
| `welcomeViews/` | **欢迎视图** - 空状态欢迎页 |
| `welcomeWalkthrough/` | **欢迎演练** - 功能演示 |

### 编辑器增强

| 目录 | 说明 |
|------|------|
| `mergeEditor/` | **合并编辑器** - Git 冲突解决 |
| `multiDiffEditor/` | **多差异编辑器** - 多文件差异查看 |
| `dropOrPasteInto/` | **拖放粘贴** - 拖放和粘贴处理 |
| `list/` | **列表** - 列表视图功能 |
| `sash/` | **分隔条** - 面板分隔条 |
| `scrollLocking/` | **滚动锁定** - 同步滚动 |
| `limitIndicator/` | **限制指示器** - 资源限制提示 |
| `quickaccess/` | **快速访问** - 命令面板增强 |
| `relauncher/` | **重启器** - 应用重启管理 |
| `emergencyAlert/` | **紧急警报** - 紧急通知 |

### 代码导航

| 目录 | 说明 |
|------|------|
| `callHierarchy/` | **调用层次** - 函数调用关系 |
| `typeHierarchy/` | **类型层次** - 类型继承关系 |
| `languageStatus/` | **语言状态** - 语言服务状态 |
| `languageDetection/` | **语言检测** - 自动语言识别 |

---

## 主要修改记录

### Claude 集成 (2026-01-01)

- `chat/electron-browser/claudeLanguageModel.ts` - Claude API 提供者
- `chat/common/ragService.ts` - RAG 检索增强生成服务
- `chat/common/memoryStore.ts` - 记忆存储服务
- `chat/browser/widget/media/chatWindsurfStyle.css` - Windsurf 风格 UI
