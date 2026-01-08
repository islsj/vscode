/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ============================================================================
 * chatContext.ts - 聊天上下文贡献模块
 * ============================================================================
 *
 * 【文件用途】
 * 本文件定义了聊天的"原生"上下文选择器项。
 * 这些是用户在聊天输入时可以附加的上下文类型。
 *
 * 【核心功能】
 * 1. ChatContextContributions - 注册所有原生上下文选择器
 * 2. ToolsContextPickerPick - 工具选择器（选择可用的 AI 工具）
 * 3. OpenEditorContextValuePick - 打开的编辑器作为上下文
 * 4. RelatedFilesContextPickerPick - 相关文件选择器
 * 5. ClipboardImageContextValuePick - 剪贴板图片作为上下文
 * 6. ScreenshotContextValuePick - 截图作为上下文
 * 7. TerminalContext - 终端命令和输出作为上下文
 *
 * 【上下文类型】
 * - valuePick: 直接产生值的选择项（如截图、剪贴板图片）
 * - pickerPick: 打开子选择器的选择项（如工具、相关文件）
 *
 * 【学习要点】
 * 1. 如何使用 IChatContextPickService 注册上下文项
 * 2. 如何区分 valuePick 和 pickerPick
 * 3. 如何处理不同类型的附件（文件、图片、工具等）
 */

// ============================================================================
// 导入依赖 - Import Dependencies
// ============================================================================

// CancellationToken: 取消令牌
import { CancellationToken } from '../../../../../base/common/cancellation.js';
// Codicon: VS Code 图标库
import { Codicon } from '../../../../../base/common/codicons.js';
// Disposable/DisposableStore: 资源管理
import { Disposable, DisposableStore } from '../../../../../base/common/lifecycle.js';
// isElectron: 判断是否在 Electron 环境（桌面版）
import { isElectron } from '../../../../../base/common/platform.js';
// dirname: 获取目录路径
import { dirname } from '../../../../../base/common/resources.js';
// ThemeIcon: 主题图标
import { ThemeIcon } from '../../../../../base/common/themables.js';
// localize: 国际化函数
import { localize } from '../../../../../nls.js';
// IClipboardService: 剪贴板服务
import { IClipboardService } from '../../../../../platform/clipboard/common/clipboardService.js';
// IInstantiationService: 实例化服务
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
// ILabelService: 标签服务（格式化路径显示）
import { ILabelService } from '../../../../../platform/label/common/label.js';
// IQuickPickSeparator: 快速选择器分隔符
import { IQuickPickSeparator } from '../../../../../platform/quickinput/common/quickInput.js';
// IWorkbenchContribution: 工作台贡献点接口
import { IWorkbenchContribution } from '../../../../common/contributions.js';
// EditorResourceAccessor: 编辑器资源访问器
import { EditorResourceAccessor, SideBySideEditor } from '../../../../common/editor.js';
// DiffEditorInput: 差异编辑器输入
import { DiffEditorInput } from '../../../../common/editor/diffEditorInput.js';
// IEditorService: 编辑器服务
import { IEditorService } from '../../../../services/editor/common/editorService.js';
// IHostService: 主机服务（截图等）
import { IHostService } from '../../../../services/host/browser/host.js';
// UntitledTextEditorInput: 未命名文本编辑器输入
import { UntitledTextEditorInput } from '../../../../services/untitled/common/untitledTextEditorInput.js';
// FileEditorInput: 文件编辑器输入
import { FileEditorInput } from '../../../files/browser/editors/fileEditorInput.js';
// NotebookEditorInput: 笔记本编辑器输入
import { NotebookEditorInput } from '../../../notebook/common/notebookEditorInput.js';
// 上下文选择器服务和接口
import { IChatContextPickService, IChatContextValueItem, IChatContextPickerItem, IChatContextPickerPickItem, IChatContextPicker } from '../attachments/chatContextPickService.js';
// 聊天编辑服务
import { IChatEditingService } from '../../common/editing/chatEditingService.js';
// 聊天变量条目相关类型
import { IChatRequestToolEntry, IChatRequestToolSetEntry, IChatRequestVariableEntry, IImageVariableEntry, OmittedState, toToolSetVariableEntry, toToolVariableEntry } from '../../common/attachments/chatVariableEntries.js';
// 工具数据源和工具集
import { ToolDataSource, ToolSet } from '../../common/tools/languageModelToolsService.js';
// 聊天小部件接口
import { IChatWidget } from '../chat.js';
// 图片处理工具
import { imageToHash, isImage } from '../widget/input/editor/chatPasteProviders.js';
// 截图转换工具
import { convertBufferToScreenshotVariable } from '../attachments/chatScreenshotContext.js';
// 指令选择器
import { ChatInstructionsPickerPick } from '../promptSyntax/attachInstructionsAction.js';
// 终端服务
import { ITerminalService } from '../../../terminal/browser/terminal.js';
// URI 类
import { URI } from '../../../../../base/common/uri.js';
// 终端命令和能力
import { ITerminalCommand, TerminalCapability } from '../../../../../platform/terminal/common/capabilities/capabilities.js';


// ============================================================================
// 工作台贡献类 - Workbench Contribution Class
// ============================================================================

/**
 * ChatContextContributions - 聊天上下文贡献
 *
 * 【功能说明】
 * 这是一个工作台贡献，在 VS Code 启动时注册所有原生上下文选择器项。
 * 这些项会出现在用户点击附加上下文按钮时显示的选择器中。
 *
 * 【注意】
 * 这里只注册"原生"的上下文项。
 * 特定功能区域的上下文（如笔记本、问题等）应由各自的功能区域贡献。
 */
export class ChatContextContributions extends Disposable implements IWorkbenchContribution {

	// 贡献的唯一标识符
	static readonly ID = 'chat.contextContributions';

	/**
	 * 构造函数 - 注册所有原生上下文选择器项
	 */
	constructor(
		@IInstantiationService instantiationService: IInstantiationService,
		@IChatContextPickService contextPickService: IChatContextPickService,
	) {
		super();

		// ###############################################################################################
		// 注册原生上下文选择器项
		// 这些是聊天功能的"原生"上下文，不是完整列表
		// 特定功能区域的上下文（如笔记本、问题等）应由各自的功能区域贡献
		// ###############################################################################################

		// 工具选择器 - 选择要使用的 AI 工具
		this._store.add(contextPickService.registerChatContextItem(instantiationService.createInstance(ToolsContextPickerPick)));
		// 指令选择器 - 选择提示文件/指令
		this._store.add(contextPickService.registerChatContextItem(instantiationService.createInstance(ChatInstructionsPickerPick)));
		// 打开的编辑器 - 将所有打开的编辑器作为上下文
		this._store.add(contextPickService.registerChatContextItem(instantiationService.createInstance(OpenEditorContextValuePick)));
		// 相关文件选择器 - 智能推荐相关文件
		this._store.add(contextPickService.registerChatContextItem(instantiationService.createInstance(RelatedFilesContextPickerPick)));
		// 剪贴板图片 - 从剪贴板粘贴图片
		this._store.add(contextPickService.registerChatContextItem(instantiationService.createInstance(ClipboardImageContextValuePick)));
		// 截图 - 截取屏幕作为上下文
		this._store.add(contextPickService.registerChatContextItem(instantiationService.createInstance(ScreenshotContextValuePick)));
	}
}

class ToolsContextPickerPick implements IChatContextPickerItem {

	readonly type = 'pickerPick';
	readonly label: string = localize('chatContext.tools', 'Tools...');
	readonly icon: ThemeIcon = Codicon.tools;
	readonly ordinal = -500;

	isEnabled(widget: IChatWidget): boolean {
		return !!widget.attachmentCapabilities.supportsToolAttachments;
	}

	asPicker(widget: IChatWidget): IChatContextPicker {

		type Pick = IChatContextPickerPickItem & { toolInfo: { ordinal: number; label: string } };
		const items: Pick[] = [];

		for (const [entry, enabled] of widget.input.selectedToolsModel.entriesMap.get()) {
			if (enabled) {
				if (entry instanceof ToolSet) {
					items.push({
						toolInfo: ToolDataSource.classify(entry.source),
						label: entry.referenceName,
						description: entry.description,
						asAttachment: (): IChatRequestToolSetEntry => toToolSetVariableEntry(entry)
					});
				} else {
					items.push({
						toolInfo: ToolDataSource.classify(entry.source),
						label: entry.toolReferenceName ?? entry.displayName,
						description: entry.userDescription ?? entry.modelDescription,
						asAttachment: (): IChatRequestToolEntry => toToolVariableEntry(entry)
					});
				}
			}
		}

		items.sort((a, b) => {
			let res = a.toolInfo.ordinal - b.toolInfo.ordinal;
			if (res === 0) {
				res = a.toolInfo.label.localeCompare(b.toolInfo.label);
			}
			if (res === 0) {
				res = a.label.localeCompare(b.label);
			}
			return res;
		});

		let lastGroupLabel: string | undefined;
		const picks: (IQuickPickSeparator | Pick)[] = [];

		for (const item of items) {
			if (lastGroupLabel !== item.toolInfo.label) {
				picks.push({ type: 'separator', label: item.toolInfo.label });
				lastGroupLabel = item.toolInfo.label;
			}
			picks.push(item);
		}

		return {
			placeholder: localize('chatContext.tools.placeholder', 'Select a tool'),
			picks: Promise.resolve(picks)
		};
	}


}



class OpenEditorContextValuePick implements IChatContextValueItem {

	readonly type = 'valuePick';
	readonly label: string = localize('chatContext.editors', 'Open Editors');
	readonly icon: ThemeIcon = Codicon.file;
	readonly ordinal = 800;

	constructor(
		@IEditorService private _editorService: IEditorService,
		@ILabelService private _labelService: ILabelService,
	) { }

	isEnabled(): Promise<boolean> | boolean {
		return this._editorService.editors.filter(e => e instanceof FileEditorInput || e instanceof DiffEditorInput || e instanceof UntitledTextEditorInput).length > 0;
	}

	async asAttachment(): Promise<IChatRequestVariableEntry[]> {
		const result: IChatRequestVariableEntry[] = [];
		for (const editor of this._editorService.editors) {
			if (!(editor instanceof FileEditorInput || editor instanceof DiffEditorInput || editor instanceof UntitledTextEditorInput || editor instanceof NotebookEditorInput)) {
				continue;
			}
			const uri = EditorResourceAccessor.getOriginalUri(editor, { supportSideBySide: SideBySideEditor.PRIMARY });
			if (!uri) {
				continue;
			}
			result.push({
				kind: 'file',
				id: uri.toString(),
				value: uri,
				name: this._labelService.getUriBasenameLabel(uri),
			});
		}
		return result;
	}

}

class RelatedFilesContextPickerPick implements IChatContextPickerItem {

	readonly type = 'pickerPick';

	readonly label: string = localize('chatContext.relatedFiles', 'Related Files');
	readonly icon: ThemeIcon = Codicon.sparkle;
	readonly ordinal = 300;

	constructor(
		@IChatEditingService private readonly _chatEditingService: IChatEditingService,
		@ILabelService private readonly _labelService: ILabelService,
	) { }

	isEnabled(widget: IChatWidget): boolean {
		return this._chatEditingService.hasRelatedFilesProviders() && (Boolean(widget.getInput()) || widget.attachmentModel.fileAttachments.length > 0);
	}

	asPicker(widget: IChatWidget): IChatContextPicker {

		const picks = (async () => {
			const chatSessionResource = widget.viewModel?.sessionResource;
			if (!chatSessionResource) {
				return [];
			}
			const relatedFiles = await this._chatEditingService.getRelatedFiles(chatSessionResource, widget.getInput(), widget.attachmentModel.fileAttachments, CancellationToken.None);
			if (!relatedFiles) {
				return [];
			}
			const attachments = widget.attachmentModel.getAttachmentIDs();
			return this._chatEditingService.getRelatedFiles(chatSessionResource, widget.getInput(), widget.attachmentModel.fileAttachments, CancellationToken.None)
				.then((files) => (files ?? []).reduce<(IChatContextPickerPickItem | IQuickPickSeparator)[]>((acc, cur) => {
					acc.push({ type: 'separator', label: cur.group });
					for (const file of cur.files) {
						const label = this._labelService.getUriBasenameLabel(file.uri);
						acc.push({
							label: label,
							description: this._labelService.getUriLabel(dirname(file.uri), { relative: true }),
							disabled: attachments.has(file.uri.toString()),
							asAttachment: () => {
								return {
									kind: 'file',
									id: file.uri.toString(),
									value: file.uri,
									name: label,
									omittedState: OmittedState.NotOmitted
								};
							}
						});
					}
					return acc;
				}, []));
		})();

		return {
			placeholder: localize('relatedFiles', 'Add related files to your working set'),
			picks,
		};
	}
}


class ClipboardImageContextValuePick implements IChatContextValueItem {
	readonly type = 'valuePick';
	readonly label = localize('imageFromClipboard', 'Image from Clipboard');
	readonly icon = Codicon.fileMedia;

	constructor(
		@IClipboardService private readonly _clipboardService: IClipboardService,
	) { }

	async isEnabled(widget: IChatWidget) {
		if (!widget.attachmentCapabilities.supportsImageAttachments) {
			return false;
		}
		if (!widget.input.selectedLanguageModel?.metadata.capabilities?.vision) {
			return false;
		}
		const imageData = await this._clipboardService.readImage();
		return isImage(imageData);
	}

	async asAttachment(): Promise<IImageVariableEntry> {
		const fileBuffer = await this._clipboardService.readImage();
		return {
			id: await imageToHash(fileBuffer),
			name: localize('pastedImage', 'Pasted Image'),
			fullName: localize('pastedImage', 'Pasted Image'),
			value: fileBuffer,
			kind: 'image',
		};
	}
}

export class TerminalContext implements IChatContextValueItem {

	readonly type = 'valuePick';
	readonly icon = Codicon.terminal;
	readonly label = localize('terminal', 'Terminal');
	constructor(private readonly _resource: URI, @ITerminalService private readonly _terminalService: ITerminalService) {

	}
	isEnabled(widget: IChatWidget) {
		const terminal = this._terminalService.getInstanceFromResource(this._resource);
		return !!widget.attachmentCapabilities.supportsTerminalAttachments && terminal?.isDisposed === false;
	}
	async asAttachment(widget: IChatWidget): Promise<IChatRequestVariableEntry | undefined> {
		const terminal = this._terminalService.getInstanceFromResource(this._resource);
		if (!terminal) {
			return;
		}
		const params = new URLSearchParams(this._resource.query);
		const command = terminal.capabilities.get(TerminalCapability.CommandDetection)?.commands.find(cmd => cmd.id === params.get('command'));
		if (!command) {
			return;
		}
		const attachment: IChatRequestVariableEntry = {
			kind: 'terminalCommand',
			id: `terminalCommand:${Date.now()}}`,
			value: this.asValue(command),
			name: command.command,
			command: command.command,
			output: command.getOutput(),
			exitCode: command.exitCode,
			resource: this._resource
		};
		const cleanup = new DisposableStore();
		let disposed = false;
		const disposeCleanup = () => {
			if (disposed) {
				return;
			}
			disposed = true;
			cleanup.dispose();
		};
		cleanup.add(widget.attachmentModel.onDidChange(e => {
			if (e.deleted.includes(attachment.id)) {
				disposeCleanup();
			}
		}));
		cleanup.add(terminal.onDisposed(() => {
			widget.attachmentModel.delete(attachment.id);
			widget.refreshParsedInput();
			disposeCleanup();
		}));
		return attachment;
	}

	private asValue(command: ITerminalCommand): string {
		let value = `Command: ${command.command}`;
		const output = command.getOutput();
		if (output) {
			value += `\nOutput:\n${output}`;
		}
		if (typeof command.exitCode === 'number') {
			value += `\nExit Code: ${command.exitCode}`;
		}
		return value;
	}
}

class ScreenshotContextValuePick implements IChatContextValueItem {

	readonly type = 'valuePick';
	readonly icon = Codicon.deviceCamera;
	readonly label = (isElectron
		? localize('chatContext.attachScreenshot.labelElectron.Window', 'Screenshot Window')
		: localize('chatContext.attachScreenshot.labelWeb', 'Screenshot'));

	constructor(
		@IHostService private readonly _hostService: IHostService,
	) { }

	async isEnabled(widget: IChatWidget) {
		return !!widget.attachmentCapabilities.supportsImageAttachments && !!widget.input.selectedLanguageModel?.metadata.capabilities?.vision;
	}

	async asAttachment(): Promise<IChatRequestVariableEntry | undefined> {
		const blob = await this._hostService.getScreenshot();
		return blob && convertBufferToScreenshotVariable(blob);
	}
}
