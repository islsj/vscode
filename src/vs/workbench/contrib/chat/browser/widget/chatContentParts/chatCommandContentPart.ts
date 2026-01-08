/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ============================================================================
 * chatCommandContentPart.ts - 聊天命令按钮内容部件
 * ============================================================================
 *
 * 【文件用途】
 * 本文件定义了聊天响应中命令按钮的 UI 组件。
 * AI 可以在响应中包含可点击的按钮，用户点击后执行特定命令。
 *
 * 【核心功能】
 * 1. 渲染命令按钮 UI
 * 2. 处理按钮点击事件，执行关联的命令
 * 3. 处理恢复的聊天中按钮禁用状态
 *
 * 【使用场景】
 * AI 响应中可能包含如下按钮：
 * - "打开文件" - 点击后打开指定文件
 * - "安装扩展" - 点击后安装推荐的扩展
 * - "应用修复" - 点击后应用代码修复
 *
 * 【学习要点】
 * 1. 如何在聊天响应中嵌入可交互按钮
 * 2. 如何处理命令执行
 * 3. 如何处理历史聊天中的状态
 */

// ============================================================================
// 导入依赖 - Import Dependencies
// ============================================================================

// dom: DOM 操作工具
import * as dom from '../../../../../../base/browser/dom.js';
// Button: 按钮 UI 组件
import { Button } from '../../../../../../base/browser/ui/button/button.js';
// Disposable: 资源释放基类
import { Disposable } from '../../../../../../base/common/lifecycle.js';
// localize: 国际化函数
import { localize } from '../../../../../../nls.js';
// ICommandService: 命令服务
import { ICommandService } from '../../../../../../platform/commands/common/commands.js';
// defaultButtonStyles: 默认按钮样式
import { defaultButtonStyles } from '../../../../../../platform/theme/browser/defaultStyles.js';
// 聊天内容部件相关接口
import { IChatContentPart, IChatContentPartRenderContext } from './chatContentParts.js';
// 聊天模型相关类型
import { IChatProgressRenderableResponseContent } from '../../../common/model/chatModel.js';
// IChatCommandButton: 命令按钮接口
import { IChatCommandButton } from '../../../common/chatService/chatService.js';
// isResponseVM: 类型检查函数
import { isResponseVM } from '../../../common/model/chatViewModel.js';

// DOM 辅助函数
const $ = dom.$;

// ============================================================================
// 内容部件类 - Content Part Class
// ============================================================================

/**
 * ChatCommandButtonContentPart - 聊天命令按钮内容部件
 *
 * 【功能说明】
 * 在聊天响应中渲染一个可点击的命令按钮。
 * 点击按钮会执行预定义的 VS Code 命令。
 *
 * 【UI 结构】
 * ┌─────────────────┐
 * │  [按钮标题]      │
 * └─────────────────┘
 */
export class ChatCommandButtonContentPart extends Disposable implements IChatContentPart {
	// DOM 节点
	public readonly domNode: HTMLElement;

	/**
	 * 构造函数
	 *
	 * @param commandButton - 命令按钮配置，包含命令 ID、标题、参数等
	 * @param context - 渲染上下文
	 * @param commandService - 命令服务（依赖注入）
	 */
	constructor(
		commandButton: IChatCommandButton,
		context: IChatContentPartRenderContext,
		@ICommandService private readonly commandService: ICommandService
	) {
		super();

		// 创建按钮容器
		this.domNode = $('.chat-command-button');

		// ---------- 确定按钮状态 ----------
		// 在恢复的聊天（isStale）中，按钮应该被禁用
		// 因为历史聊天的上下文可能已经不再有效
		const enabled = !isResponseVM(context.element) || !context.element.isStale;

		// 根据状态设置工具提示
		const tooltip = enabled ?
			commandButton.command.tooltip :
			localize('commandButtonDisabled', "Button not available in restored chat");

		// ---------- 创建按钮 ----------
		const button = this._register(new Button(this.domNode, { ...defaultButtonStyles, supportIcons: true, title: tooltip }));
		button.label = commandButton.command.title;
		button.enabled = enabled;

		// ---------- 绑定点击事件 ----------
		// TODO: 还需要添加命令按钮的遥测
		this._register(button.onDidClick(() => this.commandService.executeCommand(commandButton.command.id, ...(commandButton.command.arguments ?? []))));
	}

	/**
	 * hasSameContent() - 检查内容是否相同
	 *
	 * 命令按钮不允许其他内容变化，
	 * 只要类型是 'command' 就认为相同
	 */
	hasSameContent(other: IChatProgressRenderableResponseContent): boolean {
		// 此内容类型不允许其他变化
		return other.kind === 'command';
	}
}
