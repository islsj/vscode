/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ============================================================================
 * chatAnonymousRateLimitedPart.ts - 匿名用户速率限制提示部件
 * ============================================================================
 *
 * 【文件用途】
 * 本文件定义了当匿名用户（未登录）达到 API 速率限制时显示的 UI 组件。
 * 提示用户登录以获得更多的 AI 功能和请求配额。
 *
 * 【核心功能】
 * 1. 显示速率限制提示信息
 * 2. 提供"启用更多 AI 功能"按钮引导用户登录
 * 3. 记录遥测事件以追踪用户行为
 *
 * 【使用场景】
 * 当匿名用户的免费请求配额用尽时，
 * 这个组件会出现在聊天响应中，引导用户注册/登录
 *
 * 【学习要点】
 * 1. 如何处理错误状态的 UI 显示
 * 2. 如何使用遥测服务记录用户行为
 * 3. 如何创建引导用户操作的 UI
 */

// ============================================================================
// 导入依赖 - Import Dependencies
// ============================================================================

// $, append: DOM 操作辅助函数
import { $, append } from '../../../../../../base/browser/dom.js';
// Button: 按钮 UI 组件
import { Button } from '../../../../../../base/browser/ui/button/button.js';
// 遥测事件类型定义
import { WorkbenchActionExecutedClassification, WorkbenchActionExecutedEvent } from '../../../../../../base/common/actions.js';
// Codicon: VS Code 图标库
import { Codicon } from '../../../../../../base/common/codicons.js';
// Disposable: 资源释放基类
import { Disposable, IDisposable } from '../../../../../../base/common/lifecycle.js';
// ThemeIcon: 主题图标
import { ThemeIcon } from '../../../../../../base/common/themables.js';
// localize: 国际化函数
import { localize } from '../../../../../../nls.js';
// ICommandService: 命令服务
import { ICommandService } from '../../../../../../platform/commands/common/commands.js';
// ITelemetryService: 遥测服务
import { ITelemetryService } from '../../../../../../platform/telemetry/common/telemetry.js';
// defaultButtonStyles: 默认按钮样式
import { defaultButtonStyles } from '../../../../../../platform/theme/browser/defaultStyles.js';
// IChatEntitlementService: 聊天权限服务
import { IChatEntitlementService } from '../../../../../services/chat/common/chatEntitlementService.js';
// 聊天视图模型相关类型
import { IChatErrorDetailsPart, IChatRendererContent } from '../../../common/model/chatViewModel.js';
// IChatContentPart: 聊天内容部件接口
import { IChatContentPart } from './chatContentParts.js';

// ============================================================================
// 内容部件类 - Content Part Class
// ============================================================================

/**
 * ChatAnonymousRateLimitedPart - 匿名用户速率限制提示部件
 *
 * 【功能说明】
 * 当匿名用户达到 API 调用限制时显示的提示组件。
 * 引导用户登录以获取更多配额。
 *
 * 【UI 结构】
 * ┌─────────────────────────────────────────────┐
 * │ ℹ️ 通过登录继续对话。您的免费账户每月可获得   │
 * │    50 次高级请求，以及更多模型和 AI 功能。    │
 * │                                             │
 * │    [启用更多 AI 功能]                        │
 * └─────────────────────────────────────────────┘
 */
export class ChatAnonymousRateLimitedPart extends Disposable implements IChatContentPart {

	// DOM 节点
	readonly domNode: HTMLElement;

	/**
	 * 构造函数
	 *
	 * @param content - 错误详情内容
	 * @param commandService - 命令服务（依赖注入）
	 * @param telemetryService - 遥测服务（依赖注入）
	 * @param chatEntitlementService - 聊天权限服务（依赖注入）
	 */
	constructor(
		private readonly content: IChatErrorDetailsPart,
		@ICommandService commandService: ICommandService,
		@ITelemetryService telemetryService: ITelemetryService,
		@IChatEntitlementService chatEntitlementService: IChatEntitlementService
	) {
		super();

		// 创建根容器
		this.domNode = $('.chat-rate-limited-widget');

		// ---------- 创建信息图标 ----------
		const icon = append(this.domNode, $('span'));
		icon.classList.add(...ThemeIcon.asClassNameArray(Codicon.info));

		// ---------- 创建消息容器 ----------
		const messageContainer = append(this.domNode, $('.chat-rate-limited-message'));

		// 添加提示消息
		const message = append(messageContainer, $('div'));
		message.textContent = localize('anonymousRateLimited', "Continue the conversation by signing in. Your free account gets 50 premium requests a month plus access to more models and AI features.");

		// ---------- 创建登录按钮 ----------
		const signInButton = this._register(new Button(messageContainer, { ...defaultButtonStyles, supportIcons: true }));
		signInButton.label = localize('enableMoreAIFeatures', "Enable more AI features");
		signInButton.element.classList.add('chat-rate-limited-button');

		// 点击按钮时触发设置流程
		this._register(signInButton.onDidClick(async () => {
			const commandId = 'workbench.action.chat.triggerSetup';
			// 记录遥测事件
			telemetryService.publicLog2<WorkbenchActionExecutedEvent, WorkbenchActionExecutedClassification>('workbenchActionExecuted', { id: commandId, from: 'chat-response' });
			// 执行设置命令
			await commandService.executeCommand(commandId);
		}));
	}

	/**
	 * hasSameContent() - 检查内容是否相同
	 *
	 * 用于确定是否需要重新渲染。
	 * 只要都是速率限制错误，就认为内容相同。
	 */
	hasSameContent(other: IChatRendererContent): boolean {
		return other.kind === this.content.kind && !!other.errorDetails.isRateLimited;
	}

	/**
	 * addDisposable() - 添加可释放资源
	 *
	 * 允许外部代码向此部件添加需要一起释放的资源
	 */
	addDisposable(disposable: IDisposable): void {
		this._register(disposable);
	}
}
