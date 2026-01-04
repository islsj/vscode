/*---------------------------------------------------------------------------------------------
 *  AI Code Editor - AI Panel View
 *  AI面板视图
 *
 *  本文件实现AI助手的主界面视图：
 *  1. 继承ViewPane基类，创建可停靠的面板视图
 *  2. 使用Webview渲染React构建的AI聊天界面
 *  3. 处理Webview与VS Code主进程之间的消息通信
 *
 *  界面结构：
 *  - 头部：显示AI Assistant标题和图标
 *  - 消息区：显示对话历史（目前显示空状态）
 *  - 输入区：文本框用于输入问题，支持Cmd+Enter发送
 *--------------------------------------------------------------------------------------------*/

import { IViewPaneOptions, ViewPane } from '../../../browser/parts/views/viewPane.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { IContextMenuService } from '../../../../platform/contextview/browser/contextView.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IViewDescriptorService } from '../../../common/views.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IWebviewService, IWebviewElement, WebviewMessageReceivedEvent } from '../../webview/browser/webview.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { mainWindow } from '../../../../base/browser/window.js';

/**
 * AI面板视图类
 * 继承自ViewPane，实现AI助手的可视化界面
 * 使用Webview技术嵌入React应用来渲染聊天界面
 */
export class AIPanelViewPane extends ViewPane {
	/** 视图的唯一标识符 */
	static readonly ID = 'workbench.view.aiPanel';
	/** 视图显示标题 */
	static readonly TITLE = 'AI Assistant';

	/** Webview元素实例，用于渲染聊天界面 */
	private webview: IWebviewElement | undefined;

	/**
	 * 构造函数
	 * @param options 视图面板配置选项
	 * @param keybindingService 快捷键服务 - 处理键盘快捷键
	 * @param contextMenuService 上下文菜单服务 - 处理右键菜单
	 * @param configurationService 配置服务 - 读取用户设置
	 * @param contextKeyService 上下文键服务 - 管理上下文状态
	 * @param viewDescriptorService 视图描述符服务 - 管理视图元数据
	 * @param instantiationService 实例化服务 - 依赖注入容器
	 * @param openerService 打开器服务 - 处理URL和文件打开
	 * @param themeService 主题服务 - 获取当前主题信息
	 * @param hoverService 悬停服务 - 处理悬停提示
	 * @param webviewService Webview服务 - 创建和管理Webview
	 */
	constructor(
		options: IViewPaneOptions,
		@IKeybindingService keybindingService: IKeybindingService,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IConfigurationService configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IViewDescriptorService viewDescriptorService: IViewDescriptorService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IOpenerService openerService: IOpenerService,
		@IThemeService themeService: IThemeService,
		@IHoverService hoverService: IHoverService,
		@IWebviewService private readonly webviewService: IWebviewService,
	) {
		super(options, keybindingService, contextMenuService, configurationService, contextKeyService, viewDescriptorService, instantiationService, openerService, themeService, hoverService);
	}

	/**
	 * 渲染视图主体内容
	 * 创建Webview并设置聊天界面HTML
	 * @param container 视图容器DOM元素
	 */
	protected override renderBody(container: HTMLElement): void {
		super.renderBody(container);

		container.style.display = 'flex';
		container.style.flexDirection = 'column';
		container.style.height = '100%';

		// 创建Webview元素用于渲染React AI面板
		this.webview = this.webviewService.createWebviewElement({
			title: 'AI Assistant',           // Webview标题
			options: {},                      // Webview选项
			contentOptions: {
				allowScripts: true,           // 允许执行JavaScript脚本
			},
			extension: undefined,             // 不关联任何扩展
		});

		// 设置Webview的HTML内容
		this.webview.setHtml(this.getWebviewContent());

		// 监听来自Webview的消息
		// 当用户在聊天界面中发送消息时，会触发此回调
		this._register(this.webview.onMessage((e: WebviewMessageReceivedEvent) => {
			this.handleWebviewMessage(e.message);
		}));

		// 将Webview挂载到容器DOM元素
		this.webview.mountTo(container, mainWindow);
	}

	/**
	 * 获取Webview的HTML内容
	 * 返回聊天界面的完整HTML，包括样式和交互脚本
	 * 在生产环境中，这里会加载编译后的React应用
	 * @returns HTML字符串
	 */
	private getWebviewContent(): string {
		// 生产环境中会加载编译好的AI Panel React应用
		return `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>AI Assistant</title>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }
        body {
            font-family: var(--vscode-font-family);
            background: var(--vscode-editor-background);
            color: var(--vscode-editor-foreground);
            height: 100vh;
            display: flex;
            flex-direction: column;
        }
        .container {
            flex: 1;
            display: flex;
            flex-direction: column;
            padding: 16px;
        }
        .header {
            padding-bottom: 12px;
            border-bottom: 1px solid var(--vscode-widget-border);
            margin-bottom: 12px;
        }
        .header h2 {
            font-size: 14px;
            font-weight: 600;
            display: flex;
            align-items: center;
            gap: 8px;
        }
        .messages {
            flex: 1;
            overflow-y: auto;
            padding: 8px 0;
        }
        .empty-state {
            display: flex;
            align-items: center;
            justify-content: center;
            height: 100%;
            text-align: center;
            color: var(--vscode-descriptionForeground);
        }
        .input-area {
            padding-top: 12px;
            border-top: 1px solid var(--vscode-widget-border);
        }
        textarea {
            width: 100%;
            min-height: 80px;
            padding: 8px 12px;
            border: 1px solid var(--vscode-input-border);
            background: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border-radius: 4px;
            resize: none;
            font-family: inherit;
            font-size: 13px;
        }
        textarea:focus {
            outline: none;
            border-color: var(--vscode-focusBorder);
        }
        .hint {
            font-size: 11px;
            color: var(--vscode-descriptionForeground);
            margin-top: 8px;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h2>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M8 1l1.5 3.5L13 6l-3.5 1.5L8 11l-1.5-3.5L3 6l3.5-1.5L8 1z"/>
                </svg>
                AI Assistant
            </h2>
        </div>
        <div class="messages">
            <div class="empty-state">
                <div>
                    <p style="font-size: 16px; margin-bottom: 8px;">Start a new conversation</p>
                    <p>Ask questions or let AI help you write code</p>
                </div>
            </div>
        </div>
        <div class="input-area">
            <textarea placeholder="Ask anything... (Cmd+Enter to send)" id="input"></textarea>
            <p class="hint">Use @ to reference files, folders, code, and more</p>
        </div>
    </div>
    <script>
        const vscode = acquireVsCodeApi();
        const input = document.getElementById('input');

        input.addEventListener('keydown', (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                const message = input.value.trim();
                if (message) {
                    vscode.postMessage({ type: 'chat', message });
                    input.value = '';
                }
            }
        });
    </script>
</body>
</html>
        `;
	}

	/**
	 * 处理来自Webview的消息
	 * 根据消息类型执行相应的操作
	 * @param message 从Webview接收到的消息对象
	 */
	private handleWebviewMessage(message: unknown): void {
		const msg = message as { type?: string; message?: string };
		switch (msg.type) {
			case 'chat':
				// 收到聊天消息，转发给AI服务处理
				console.log('Chat message received:', msg.message);
				// 转发给AI服务
				break;
		}
	}

	/**
	 * 释放资源
	 * 在视图被销毁时调用，清理Webview实例
	 */
	override dispose(): void {
		this.webview?.dispose();
		super.dispose();
	}
}
