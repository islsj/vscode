/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ============================================================================
 * chatAgentCommandContentPart.ts - 聊天代理命令内容部件
 * ============================================================================
 *
 * 【文件用途】
 * 本文件定义了聊天代理命令的 UI 内容部件。
 * 当用户使用斜杠命令（如 /explain、/fix）时，
 * 这个部件会在聊天消息中显示命令标签，并提供"重新运行"按钮。
 *
 * 【核心功能】
 * 1. 显示代理命令名称（带斜杠前缀）
 * 2. 悬停显示命令描述
 * 3. 提供关闭按钮，允许用户不带该命令重新运行
 *
 * 【使用场景】
 * 当 AI 响应显示"已使用 /explain 命令"时，
 * 用户可以看到这个命令标签，并可以点击 X 按钮不带命令重新提问
 *
 * 【学习要点】
 * 1. 如何创建聊天内容部件（IChatContentPart）
 * 2. 如何使用悬停服务（IHoverService）
 * 3. 如何创建可交互的 UI 元素
 */

// ============================================================================
// 导入依赖 - Import Dependencies
// ============================================================================

// Disposable: 资源释放基类
import { Disposable } from '../../../../../../base/common/lifecycle.js';
// IHoverService: 悬停提示服务
import { IHoverService } from '../../../../../../platform/hover/browser/hover.js';
// IChatAgentCommand: 聊天代理命令接口
import { IChatAgentCommand } from '../../../common/participants/chatAgents.js';
// chatSubcommandLeader: 子命令前导符（通常是 "/"）
import { chatSubcommandLeader } from '../../../common/requestParser/chatParserTypes.js';
// IChatRendererContent: 聊天渲染内容接口
import { IChatRendererContent } from '../../../common/model/chatViewModel.js';
// ChatTreeItem: 聊天树项类型
import { ChatTreeItem } from '../../chat.js';
// IChatContentPart: 聊天内容部件接口
import { IChatContentPart } from './chatContentParts.js';
// Codicon: VS Code 图标库
import { Codicon } from '../../../../../../base/common/codicons.js';
// localize: 国际化函数
import { localize } from '../../../../../../nls.js';
// Button: 按钮 UI 组件
import { Button } from '../../../../../../base/browser/ui/button/button.js';
// generateUuid: UUID 生成器
import { generateUuid } from '../../../../../../base/common/uuid.js';
// HoverStyle: 悬停样式枚举
import { HoverStyle } from '../../../../../../base/browser/ui/hover/hover.js';

// ============================================================================
// 内容部件类 - Content Part Class
// ============================================================================

/**
 * ChatAgentCommandContentPart - 聊天代理命令内容部件
 *
 * 【功能说明】
 * 在聊天消息中显示代理命令（斜杠命令）的 UI 组件。
 * 包含命令名称标签和一个"移除并重新运行"按钮。
 *
 * 【UI 结构】
 * ┌─────────────────────────────┐
 * │ /commandName  [X]          │
 * └─────────────────────────────┘
 *   ↑ 命令名称     ↑ 关闭按钮
 */
export class ChatAgentCommandContentPart extends Disposable implements IChatContentPart {

	// DOM 节点 - 部件的根元素
	readonly domNode: HTMLElement = document.createElement('span');

	/**
	 * 构造函数
	 *
	 * @param cmd - 代理命令对象，包含名称和描述
	 * @param onClick - 点击关闭按钮时的回调（通常是重新运行不带命令的查询）
	 * @param _hoverService - 悬停服务（依赖注入）
	 */
	constructor(
		cmd: IChatAgentCommand,
		onClick: () => void,
		@IHoverService private readonly _hoverService: IHoverService,
	) {
		super();

		// ---------- 设置根元素属性 ----------
		// 添加 CSS 类名用于样式
		this.domNode.classList.add('chat-agent-command');
		// 设置无障碍标签
		this.domNode.setAttribute('aria-label', cmd.name);
		// 设置角色为按钮（无障碍）
		this.domNode.setAttribute('role', 'button');

		// 生成悬停组 ID，确保同一组的悬停提示协调显示
		const groupId = generateUuid();

		// ---------- 创建命令名称标签 ----------
		const commandSpan = document.createElement('span');
		this.domNode.appendChild(commandSpan);
		// 显示格式："/commandName"
		commandSpan.innerText = chatSubcommandLeader + cmd.name;
		// 添加悬停提示，显示命令描述
		this._store.add(this._hoverService.setupDelayedHover(commandSpan, {
			content: cmd.description,    // 悬停内容为命令描述
			style: HoverStyle.Pointer,   // 指针样式
		}, { groupId }));

		// ---------- 创建关闭（重新运行）按钮 ----------
		// 按钮提示文字："不带 /commandName 重新运行"
		const rerun = localize('rerun', "Rerun without {0}{1}", chatSubcommandLeader, cmd.name);
		const btn = new Button(this.domNode, { ariaLabel: rerun });
		// 使用关闭图标
		btn.icon = Codicon.close;
		// 点击时触发回调
		this._store.add(btn.onDidClick(() => onClick()));
		this._store.add(btn);
		// 为按钮添加悬停提示
		this._store.add(this._hoverService.setupDelayedHover(btn.element, {
			content: rerun,
			style: HoverStyle.Pointer,
		}, { groupId }));
	}

	/**
	 * hasSameContent() - 检查内容是否相同
	 *
	 * 用于确定是否需要重新渲染。
	 * 命令部件始终返回 false，因为命令一旦设置就不会改变。
	 */
	hasSameContent(other: IChatRendererContent, followingContent: IChatRendererContent[], element: ChatTreeItem): boolean {
		return false;
	}
}
