/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 流式代码解析器 - StreamingCodeParser
 *
 * 实现 Windsurf/Cursor 风格的实时代码编辑：
 * - 支持增量编辑（SEARCH/REPLACE 格式）- 只输出修改部分
 * - 支持全量编辑（代码块格式）- 输出完整文件
 * - 边解析边应用编辑，实现"改一行看一行"的效果
 *
 * 增量编辑格式（推荐，减少 token 消耗）：
 * <<<<<<< SEARCH
 * 要查找的原始代码
 * =======
 * 替换后的新代码
 * >>>>>>> REPLACE
 *
 * 全量编辑格式：
 * ```path/to/file.ts
 * 完整的新代码
 * ```
 */

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { TextEdit } from '../../../../../editor/common/languages.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { ChatModel, ChatRequestModel } from '../../common/model/chatModel.js';

/**
 * 编辑模式
 */
enum EditMode {
	None,
	FullFile,      // 全量编辑（代码块格式）
	SearchReplace  // 增量编辑（SEARCH/REPLACE 格式）
}

/**
 * 增量编辑状态
 */
interface SearchReplaceState {
	fileUri: URI;
	searchContent: string;
	replaceContent: string;
	phase: 'search' | 'replace';
	isComplete: boolean;
}

/**
 * 代码块状态
 */
interface CodeBlockState {
	filePath: string;
	uri: URI;
	content: string;
	startLine: number;
	isComplete: boolean;
	originalContent?: string;
	lastPushedLine: number;
}

/**
 * 文件接收事件
 */
export interface IFileReceiveEvent {
	readonly fileName: string;
	readonly filePath: string;
	readonly status: 'start' | 'progress' | 'complete';
	readonly tokens?: number;
	readonly isNew?: boolean;
}

/**
 * 流式代码解析器
 */
export class StreamingCodeParser extends Disposable {
	private currentBlock: CodeBlockState | null = null;
	private currentSearchReplace: SearchReplaceState | null = null;
	private editMode: EditMode = EditMode.None;
	private buffer: string = '';
	private totalTokens: number = 0;

	private readonly _onFileReceive = this._register(new Emitter<IFileReceiveEvent>());
	readonly onFileReceive: Event<IFileReceiveEvent> = this._onFileReceive.event;

	// 正则表达式
	private readonly CODE_BLOCK_START = /```(\S+)?\s*\n?/;
	private readonly CODE_BLOCK_END = /\n?```/;
	private readonly FILE_PATH_PATTERN = /^(?:file:\/\/)?(.+\.\w+)$/;
	private readonly SEARCH_START = /<<<<<<< SEARCH\s*\n/;
	private readonly SEPARATOR = /\n=======\s*\n/;
	private readonly REPLACE_END = /\n>>>>>>> REPLACE/;

	// 当前编辑的文件（从附件获取）
	private targetFileUri: URI | undefined;
	private targetFileContent: string | undefined;

	constructor(
		private readonly model: ChatModel,
		private readonly request: ChatRequestModel,
		private readonly workspaceRoot: URI | undefined,
		@IFileService private readonly fileService: IFileService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this.initializeTargetFile();
	}

	/**
	 * 初始化目标文件（从附件获取）
	 */
	private async initializeTargetFile(): Promise<void> {
		const uri = this.getFileFromContext();
		if (uri) {
			this.targetFileUri = uri;
			try {
				const content = await this.fileService.readFile(uri);
				this.targetFileContent = content.value.toString();
				this.logService.info(`[StreamingCodeParser] Target file initialized: ${uri.fsPath}`);
			} catch {
				this.logService.warn(`[StreamingCodeParser] Could not read target file: ${uri.fsPath}`);
			}
		}
	}

	/**
	 * 检查是否正在解析编辑内容
	 * 如果返回 true，调用方应该不要将内容显示到聊天窗口
	 */
	isParsingEditContent(): boolean {
		return this.editMode !== EditMode.None ||
			this.buffer.includes('<<<<<<< SEARCH') ||
			this.buffer.includes('```');
	}

	/**
	 * 处理流式文本输入
	 * @returns true 如果内容被解析为编辑操作，false 如果应该显示到聊天窗口
	 */
	async processStreamingText(text: string): Promise<boolean> {
		this.buffer += text;

		const wasEditing = this.editMode !== EditMode.None;

		// 根据当前模式处理
		switch (this.editMode) {
			case EditMode.SearchReplace:
				await this.processSearchReplaceContent();
				return true; // 正在编辑，不要显示到聊天窗口
			case EditMode.FullFile:
				await this.processCodeBlockContent();
				return true;
			default:
				// 检测编辑模式
				await this.detectEditMode();
				// 如果检测到编辑模式，返回 true
				return this.editMode !== EditMode.None || wasEditing;
		}
	}

	/**
	 * 检测编辑模式
	 */
	private async detectEditMode(): Promise<void> {
		// 优先检测 SEARCH/REPLACE 格式
		if (this.buffer.includes('<<<<<<< SEARCH')) {
			const match = this.buffer.match(this.SEARCH_START);
			if (match && match.index !== undefined) {
				this.editMode = EditMode.SearchReplace;
				this.buffer = this.buffer.substring(match.index + match[0].length);

				if (!this.targetFileUri) {
					this.logService.warn('[StreamingCodeParser] No target file for SEARCH/REPLACE');
					return;
				}

				this.currentSearchReplace = {
					fileUri: this.targetFileUri,
					searchContent: '',
					replaceContent: '',
					phase: 'search',
					isComplete: false
				};

				// 发送编辑开始信号
				this.signalEditStart(this.targetFileUri);
				this.logService.info(`[StreamingCodeParser] Started SEARCH/REPLACE for: ${this.targetFileUri.fsPath}`);

				await this.processSearchReplaceContent();
				return;
			}
		}

		// 检测代码块格式
		await this.checkForCodeBlockStart();
	}

	/**
	 * 检查是否开始新的代码块
	 */
	private async checkForCodeBlockStart(): Promise<void> {
		const match = this.buffer.match(this.CODE_BLOCK_START);
		if (!match) {
			// 清理不包含 ``` 的缓冲区部分
			const lastBacktickIndex = this.buffer.lastIndexOf('`');
			if (lastBacktickIndex > 0 && lastBacktickIndex < this.buffer.length - 3) {
				this.buffer = this.buffer.substring(lastBacktickIndex);
			}
			return;
		}

		const matchIndex = match.index!;
		const language = match[1] || '';

		// 检查是否是文件路径
		const isFilePath = this.FILE_PATH_PATTERN.test(language);
		if (!isFilePath && !this.isKnownLanguage(language)) {
			// 不是文件路径也不是已知语言，跳过
			this.buffer = this.buffer.substring(matchIndex + match[0].length);
			return;
		}

		let filePath = language;
		let uri: URI;

		if (isFilePath) {
			// 直接使用文件路径
			if (filePath.startsWith('/') || filePath.startsWith('C:')) {
				uri = URI.file(filePath);
			} else if (this.workspaceRoot) {
				uri = URI.joinPath(this.workspaceRoot, filePath);
			} else {
				uri = URI.file(filePath);
			}
		} else {
			// 尝试从上下文获取文件路径
			const contextUri = this.getFileFromContext();
			if (!contextUri) {
				this.buffer = this.buffer.substring(matchIndex + match[0].length);
				return;
			}
			uri = contextUri;
			filePath = uri.fsPath;
		}

		// 读取原始文件内容
		let originalContent = '';
		try {
			const content = await this.fileService.readFile(uri);
			originalContent = content.value.toString();
		} catch {
			// 文件不存在，将创建新文件
		}

		this.currentBlock = {
			filePath,
			uri,
			content: '',
			startLine: 1,
			isComplete: false,
			originalContent,
			lastPushedLine: 0
		};

		// 移除已解析的部分
		this.buffer = this.buffer.substring(matchIndex + match[0].length);

		// 发送编辑开始信号
		this.signalEditStart();

		this.logService.info(`[StreamingCodeParser] Started code block for: ${filePath}`);

		// 处理剩余的缓冲区
		await this.processCodeBlockContent();
	}

	/**
	 * 处理 SEARCH/REPLACE 增量编辑内容
	 */
	private async processSearchReplaceContent(): Promise<void> {
		if (!this.currentSearchReplace) {
			return;
		}

		// 检查是否到达分隔符 =======
		if (this.currentSearchReplace.phase === 'search') {
			const sepMatch = this.buffer.match(this.SEPARATOR);
			if (sepMatch && sepMatch.index !== undefined) {
				// 提取 search 内容
				this.currentSearchReplace.searchContent = this.buffer.substring(0, sepMatch.index);
				this.buffer = this.buffer.substring(sepMatch.index + sepMatch[0].length);
				this.currentSearchReplace.phase = 'replace';
				this.logService.info(`[StreamingCodeParser] SEARCH content captured: ${this.currentSearchReplace.searchContent.length} chars`);
			} else {
				// 继续累积 search 内容
				return;
			}
		}

		// 检查是否到达结束标记 >>>>>>> REPLACE
		if (this.currentSearchReplace.phase === 'replace') {
			const endMatch = this.buffer.match(this.REPLACE_END);
			if (endMatch && endMatch.index !== undefined) {
				// 提取 replace 内容
				this.currentSearchReplace.replaceContent = this.buffer.substring(0, endMatch.index);
				this.currentSearchReplace.isComplete = true;

				this.logService.info(`[StreamingCodeParser] REPLACE content captured: ${this.currentSearchReplace.replaceContent.length} chars`);

				// 应用编辑
				await this.applySearchReplace();

				// 清理
				this.buffer = this.buffer.substring(endMatch.index + endMatch[0].length);

				// 检查是否还有更多的 SEARCH/REPLACE 块
				this.currentSearchReplace = null;
				this.editMode = EditMode.None;

				// 继续检测下一个编辑块
				await this.detectEditMode();
			}
		}
	}

	/**
	 * 应用 SEARCH/REPLACE 编辑
	 */
	private async applySearchReplace(): Promise<void> {
		if (!this.currentSearchReplace || !this.targetFileContent) {
			return;
		}

		const { searchContent, replaceContent, fileUri } = this.currentSearchReplace;

		// 在文件内容中查找 search 内容
		const searchIndex = this.targetFileContent.indexOf(searchContent);
		if (searchIndex === -1) {
			this.logService.warn(`[StreamingCodeParser] Search content not found in file`);
			// 尝试去除首尾空白后再查找
			const trimmedSearch = searchContent.trim();
			const trimmedIndex = this.targetFileContent.indexOf(trimmedSearch);
			if (trimmedIndex === -1) {
				this.logService.error(`[StreamingCodeParser] Could not find search content even after trimming`);
				return;
			}
		}

		// 计算行号范围
		const beforeSearch = this.targetFileContent.substring(0, searchIndex);
		const startLine = beforeSearch.split('\n').length;
		const searchLines = searchContent.split('\n').length;
		const endLine = startLine + searchLines - 1;

		// 创建编辑操作
		const edit: TextEdit = {
			range: new Range(startLine, 1, endLine, searchContent.split('\n')[searchLines - 1].length + 1),
			text: replaceContent
		};

		// 推送编辑
		this.model.acceptResponseProgress(this.request, {
			kind: 'textEdit',
			uri: fileUri,
			edits: [edit]
		});

		// 更新文件内容缓存（用于后续的 SEARCH/REPLACE）
		this.targetFileContent = this.targetFileContent.substring(0, searchIndex) +
			replaceContent +
			this.targetFileContent.substring(searchIndex + searchContent.length);

		// 发送编辑结束信号
		this.signalEditEnd(fileUri);

		this.logService.info(`[StreamingCodeParser] Applied SEARCH/REPLACE edit at lines ${startLine}-${endLine}`);
	}

	/**
	 * 处理代码块内容
	 */
	private async processCodeBlockContent(): Promise<void> {
		if (!this.currentBlock) {
			return;
		}

		// 检查是否结束
		const endMatch = this.buffer.match(this.CODE_BLOCK_END);

		if (endMatch) {
			// 代码块结束
			const content = this.buffer.substring(0, endMatch.index!);
			this.currentBlock.content += content;
			this.currentBlock.isComplete = true;

			// 推送剩余的编辑
			await this.pushRemainingEdits();

			// 发送编辑结束信号
			this.signalEditEnd();

			this.logService.info(`[StreamingCodeParser] Completed code block for: ${this.currentBlock.filePath}`);

			// 清理
			this.buffer = this.buffer.substring(endMatch.index! + endMatch[0].length);
			this.currentBlock = null;
		} else {
			// 继续累积内容，并实时推送已完成的行
			this.currentBlock.content += this.buffer;
			this.buffer = '';

			// 实时推送已完成的行
			await this.pushCompletedLines();
		}
	}

	/**
	 * 实时推送已完成的行
	 */
	private async pushCompletedLines(): Promise<void> {
		if (!this.currentBlock) {
			return;
		}

		const lines = this.currentBlock.content.split('\n');
		const completedLines = lines.slice(0, -1); // 最后一行可能不完整

		if (completedLines.length > this.currentBlock.lastPushedLine) {
			const newLines = completedLines.slice(this.currentBlock.lastPushedLine);
			const startLine = this.currentBlock.lastPushedLine + 1;

			// 创建编辑操作
			const text = newLines.join('\n') + '\n';
			const edit: TextEdit = {
				range: new Range(startLine, 1, startLine, 1),
				text
			};

			// 推送编辑
			this.model.acceptResponseProgress(this.request, {
				kind: 'textEdit',
				uri: this.currentBlock.uri,
				edits: [edit]
			});

			this.currentBlock.lastPushedLine = completedLines.length;
		}
	}

	/**
	 * 推送剩余的编辑
	 */
	private async pushRemainingEdits(): Promise<void> {
		if (!this.currentBlock) {
			return;
		}

		const lines = this.currentBlock.content.split('\n');
		if (lines.length > this.currentBlock.lastPushedLine) {
			const remainingLines = lines.slice(this.currentBlock.lastPushedLine);
			const startLine = this.currentBlock.lastPushedLine + 1;

			const text = remainingLines.join('\n');
			const edit: TextEdit = {
				range: new Range(startLine, 1, startLine, 1),
				text
			};

			this.model.acceptResponseProgress(this.request, {
				kind: 'textEdit',
				uri: this.currentBlock.uri,
				edits: [edit]
			});
		}
	}

	/**
	 * 发送编辑开始信号
	 */
	private signalEditStart(uri?: URI): void {
		const targetUri = uri || this.currentBlock?.uri;
		if (!targetUri) {
			return;
		}

		// 确保编辑会话已启动
		if (!this.model.editingSession) {
			this.model.startEditingSession(true);
		}

		// 发送开始信号
		this.model.acceptResponseProgress(this.request, {
			kind: 'textEdit',
			uri: targetUri,
			edits: []
		});

		// 发射文件接收开始事件
		const fileName = targetUri.path.split('/').pop() || targetUri.fsPath;
		const isNew = !this.currentBlock?.originalContent;
		this._onFileReceive.fire({
			fileName,
			filePath: targetUri.fsPath,
			status: 'start',
			isNew
		});
	}

	/**
	 * 发送编辑结束信号
	 */
	private signalEditEnd(uri?: URI): void {
		const targetUri = uri || this.currentBlock?.uri;
		if (!targetUri) {
			return;
		}

		this.model.acceptResponseProgress(this.request, {
			kind: 'textEdit',
			uri: targetUri,
			edits: [],
			done: true
		});

		// 发射文件接收完成事件
		const fileName = targetUri.path.split('/').pop() || targetUri.fsPath;
		const contentLength = this.currentBlock?.content.length || 0;
		const tokens = Math.ceil(contentLength / 4); // 粗略估算 token 数
		this.totalTokens += tokens;

		this._onFileReceive.fire({
			fileName,
			filePath: targetUri.fsPath,
			status: 'complete',
			tokens
		});
	}

	/**
	 * 获取总 token 数
	 */
	getTotalTokens(): number {
		return this.totalTokens;
	}

	/**
	 * 从上下文获取文件
	 */
	private getFileFromContext(): URI | undefined {
		// 从请求的附件中获取文件
		const attachments = this.request.attachedContext;
		if (attachments) {
			for (const attachment of attachments) {
				// Check if attachment has a value that is a URI or has a uri property
				const value = attachment.value;
				if (value && typeof value === 'object') {
					if ('uri' in value && value.uri instanceof URI) {
						return value.uri;
					}
					if (value instanceof URI) {
						return value;
					}
				}
			}
		}
		return undefined;
	}

	/**
	 * 检查是否是已知语言
	 */
	private isKnownLanguage(lang: string): boolean {
		const knownLanguages = [
			'typescript', 'javascript', 'python', 'java', 'c', 'cpp', 'csharp',
			'go', 'rust', 'ruby', 'php', 'swift', 'kotlin', 'scala', 'html',
			'css', 'scss', 'less', 'json', 'yaml', 'xml', 'markdown', 'sql',
			'shell', 'bash', 'powershell', 'dockerfile', 'ts', 'js', 'py'
		];
		return knownLanguages.includes(lang.toLowerCase());
	}

	/**
	 * 完成解析
	 */
	finalize(): void {
		if (this.currentBlock && !this.currentBlock.isComplete) {
			this.currentBlock.isComplete = true;
			this.signalEditEnd();
		}
		this.buffer = '';
		this.currentBlock = null;
	}
}
