/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ============================================================================
 * chatConfirmationContentPart.ts - 聊天确认内容部件
 * ============================================================================
 *
 * 【文件用途】
 * 本文件定义了聊天确认对话框的内容部件。
 * 当 AI 需要用户确认某个操作时（如执行危险命令），
 * 会显示这个确认对话框。
 *
 * 【核心功能】
 * 1. 渲染确认对话框 UI（标题、消息、按钮）
 * 2. 处理用户的确认/拒绝操作
 * 3. 将用户的选择作为新消息发送回聊天
 *
 * 【使用场景】
 * - AI 建议执行可能有风险的操作
 * - AI 需要用户授权才能继续
 * - 多步骤工作流中的确认点
 *
 * 【学习要点】
 * 1. 如何实现用户确认流程
 * 2. 如何将确认结果反馈给聊天服务
 * 3. 如何处理按钮的一次性使用状态
 */

// ============================================================================
// 导入依赖 - Import Dependencies
// ============================================================================

// Emitter: 事件发射器
import { Emitter } from '../../../../../../base/common/event.js';
// Disposable: 资源释放基类
import { Disposable, IDisposable } from '../../../../../../base/common/lifecycle.js';
// localize: 国际化函数
import { localize } from '../../../../../../nls.js';
// IInstantiationService: 实例化服务
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
// 聊天模型相关类型
import { IChatProgressRenderableResponseContent } from '../../../common/model/chatModel.js';
// 聊天服务相关类型
import { IChatConfirmation, IChatSendRequestOptions, IChatService } from '../../../common/chatService/chatService.js';
// isResponseVM: 类型检查函数
import { isResponseVM } from '../../../common/model/chatViewModel.js';
// IChatWidgetService: 聊天小部件服务
import { IChatWidgetService } from '../../chat.js';
// SimpleChatConfirmationWidget: 简单确认小部件
import { SimpleChatConfirmationWidget } from './chatConfirmationWidget.js';
// 聊天内容部件相关接口
import { IChatContentPart, IChatContentPartRenderContext } from './chatContentParts.js';

export class ChatConfirmationContentPart extends Disposable implements IChatContentPart {
	public readonly domNode: HTMLElement;

	private readonly _onDidChangeHeight = this._register(new Emitter<void>());
	public readonly onDidChangeHeight = this._onDidChangeHeight.event;

	constructor(
		confirmation: IChatConfirmation,
		context: IChatContentPartRenderContext,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IChatService private readonly chatService: IChatService,
		@IChatWidgetService chatWidgetService: IChatWidgetService,
	) {
		super();

		const element = context.element;
		const buttons = confirmation.buttons
			? confirmation.buttons.map(button => ({
				label: button,
				data: confirmation.data,
				isSecondary: button !== confirmation.buttons?.[0],
			}))
			: [
				{ label: localize('accept', "Accept"), data: confirmation.data },
				{ label: localize('dismiss', "Dismiss"), data: confirmation.data, isSecondary: true },
			];
		const confirmationWidget = this._register(this.instantiationService.createInstance(SimpleChatConfirmationWidget, context, { title: confirmation.title, buttons, message: confirmation.message }));
		confirmationWidget.setShowButtons(!confirmation.isUsed);

		this._register(confirmationWidget.onDidChangeHeight(() => this._onDidChangeHeight.fire()));

		this._register(confirmationWidget.onDidClick(async e => {
			if (isResponseVM(element)) {
				const prompt = `${e.label}: "${confirmation.title}"`;
				const options: IChatSendRequestOptions = e.isSecondary ?
					{ rejectedConfirmationData: [e.data] } :
					{ acceptedConfirmationData: [e.data] };
				options.agentId = element.agent?.id;
				options.slashCommand = element.slashCommand?.name;
				options.confirmation = e.label;
				const widget = chatWidgetService.getWidgetBySessionResource(element.sessionResource);
				options.userSelectedModelId = widget?.input.currentLanguageModel;
				options.modeInfo = widget?.input.currentModeInfo;
				options.location = widget?.location;
				Object.assign(options, widget?.getModeRequestOptions());

				if (await this.chatService.sendRequest(element.sessionResource, prompt, options)) {
					confirmation.isUsed = true;
					confirmationWidget.setShowButtons(false);
					this._onDidChangeHeight.fire();
				}
			}
		}));

		this.domNode = confirmationWidget.domNode;
	}

	hasSameContent(other: IChatProgressRenderableResponseContent): boolean {
		// No other change allowed for this content type
		return other.kind === 'confirmation';
	}

	addDisposable(disposable: IDisposable): void {
		this._register(disposable);
	}
}
