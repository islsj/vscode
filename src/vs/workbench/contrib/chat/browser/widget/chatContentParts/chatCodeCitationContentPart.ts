/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ============================================================================
 * chatCodeCitationContentPart.ts - 代码引用内容部件
 * ============================================================================
 *
 * 【文件用途】
 * 本文件定义了显示代码引用（Code Citations）的 UI 组件。
 * 当 AI 生成的代码与公开代码库中的代码匹配时，
 * 会显示这个组件告知用户代码的来源和许可证信息。
 *
 * 【核心功能】
 * 1. 显示代码引用提示消息
 * 2. 提供"查看匹配"按钮，点击后显示详细引用信息
 * 3. 记录遥测事件追踪用户查看引用的行为
 *
 * 【使用场景】
 * 当 Copilot 生成的代码与公开代码库（如 GitHub）中的代码
 * 存在显著相似性时，会显示此组件以确保合规性
 *
 * 【代码引用信息包含】
 * - 许可证类型（MIT、Apache 等）
 * - 源代码位置
 * - 匹配的代码片段
 *
 * 【学习要点】
 * 1. 如何处理 AI 生成代码的版权合规
 * 2. 如何使用 dom.h 创建嵌套 DOM 结构
 * 3. 如何记录遥测事件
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
// ITelemetryService: 遥测服务
import { ITelemetryService } from '../../../../../../platform/telemetry/common/telemetry.js';
// ChatTreeItem: 聊天树项类型
import { ChatTreeItem } from '../../chat.js';
// 聊天内容部件相关接口
import { IChatContentPart, IChatContentPartRenderContext } from './chatContentParts.js';
// getCodeCitationsMessage: 获取代码引用消息
import { getCodeCitationsMessage } from '../../../common/model/chatModel.js';
// 代码引用相关类型
import { IChatCodeCitations, IChatRendererContent } from '../../../common/model/chatViewModel.js';
// IEditorService: 编辑器服务
import { IEditorService } from '../../../../../services/editor/common/editorService.js';

// ============================================================================
// 遥测类型定义 - Telemetry Type Definition
// ============================================================================

/**
 * 代码引用打开事件的遥测分类
 * 用于追踪用户查看代码引用的行为
 */
type ChatCodeCitationOpenedClassification = {
	owner: 'roblourens';
	comment: 'Indicates when a user opens chat code citations';
};

// ============================================================================
// 内容部件类 - Content Part Class
// ============================================================================

/**
 * ChatCodeCitationContentPart - 代码引用内容部件
 *
 * 【功能说明】
 * 在聊天响应中显示代码引用信息。
 * 当 AI 生成的代码匹配公开代码时，提示用户查看来源和许可证。
 *
 * 【UI 结构】
 * ┌─────────────────────────────────────────┐
 * │ 匹配 N 个公开代码库 - [查看匹配]        │
 * └─────────────────────────────────────────┘
 */
export class ChatCodeCitationContentPart extends Disposable implements IChatContentPart {
	// DOM 节点
	public readonly domNode: HTMLElement;

	/**
	 * 构造函数
	 *
	 * @param citations - 代码引用数据
	 * @param context - 渲染上下文
	 * @param editorService - 编辑器服务（依赖注入）
	 * @param telemetryService - 遥测服务（依赖注入）
	 */
	constructor(
		citations: IChatCodeCitations,
		context: IChatContentPartRenderContext,
		@IEditorService private readonly editorService: IEditorService,
		@ITelemetryService private readonly telemetryService: ITelemetryService
	) {
		super();

		// ---------- 创建 UI 结构 ----------
		// 使用 dom.h 辅助函数创建嵌套 DOM 结构
		const label = getCodeCitationsMessage(citations.citations);
		const elements = dom.h('.chat-code-citation-message@root', [
			dom.h('span.chat-code-citation-label@label'),
			dom.h('.chat-code-citation-button-container@button'),
		]);

		// 设置标签文本
		elements.label.textContent = label + ' - ';

		// ---------- 创建"查看匹配"按钮 ----------
		// 使用透明样式的按钮
		const button = this._register(new Button(elements.button, {
			buttonBackground: undefined,
			buttonBorder: undefined,
			buttonForeground: undefined,
			buttonHoverBackground: undefined,
			buttonSecondaryBackground: undefined,
			buttonSecondaryForeground: undefined,
			buttonSecondaryHoverBackground: undefined,
			buttonSeparator: undefined
		}));
		button.label = localize('viewMatches', "View matches");

		// ---------- 绑定点击事件 ----------
		this._register(button.onDidClick(() => {
			// 构建引用详情的 Markdown 文本
			const citationText = `# Code Citations\n\n` + citations.citations.map(c => `## License: ${c.license}\n${c.value.toString()}\n\n\`\`\`\n${c.snippet}\n\`\`\`\n\n`).join('\n');

			// 在编辑器中打开引用详情
			this.editorService.openEditor({ resource: undefined, contents: citationText, languageId: 'markdown' });

			// 记录遥测事件
			this.telemetryService.publicLog2<{}, ChatCodeCitationOpenedClassification>('openedChatCodeCitations');
		}));

		this.domNode = elements.root;
	}

	/**
	 * hasSameContent() - 检查内容是否相同
	 *
	 * 只要类型是 'codeCitations' 就认为相同
	 */
	hasSameContent(other: IChatRendererContent, followingContent: IChatRendererContent[], element: ChatTreeItem): boolean {
		return other.kind === 'codeCitations';
	}
}
