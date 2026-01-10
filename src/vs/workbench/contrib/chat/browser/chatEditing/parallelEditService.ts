/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 并发编辑服务 - ParallelEditService
 *
 * 实现秒级代码修改：
 * 1. 将文件拆分成多个代码块（按函数、类等）
 * 2. 为每个代码块创建独立的 AI 请求
 * 3. 并发发送所有请求
 * 4. 收到响应后按顺序合并结果
 *
 * 时间对比：
 * - 串行：700 行文件 → 3-4 分钟
 * - 并发：700 行文件拆成 10 个块 → 每块 70 行 → 并发执行 → 10-20 秒
 */

import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { URI } from '../../../../../base/common/uri.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { ExtensionIdentifier } from '../../../../../platform/extensions/common/extensions.js';
import { ChatMessageRole, IChatMessage, ILanguageModelsService } from '../../common/languageModels.js';
import { ChatModel, ChatRequestModel } from '../../common/model/chatModel.js';

/**
 * 代码块信息
 */
interface CodeChunk {
	index: number;
	startLine: number;
	endLine: number;
	content: string;
	type: 'function' | 'class' | 'block' | 'other';
	name?: string;
}

/**
 * 编辑任务
 */
interface EditTask {
	chunk: CodeChunk;
	prompt: string;
	status: 'pending' | 'running' | 'completed' | 'failed';
	result?: string;
	error?: string;
}

/**
 * 并发编辑配置
 */
interface ParallelEditConfig {
	maxConcurrency: number;      // 最大并发数
	chunkSize: number;           // 每个块的最大行数
	timeout: number;             // 单个请求超时时间（毫秒）
}

const DEFAULT_CONFIG: ParallelEditConfig = {
	maxConcurrency: 5,
	chunkSize: 50,
	timeout: 30000
};

/**
 * 并发编辑服务
 */
export class ParallelEditService {

	constructor(
		private readonly fileService: IFileService,
		private readonly languageModelsService: ILanguageModelsService,
		private readonly logService: ILogService,
		private readonly config: ParallelEditConfig = DEFAULT_CONFIG
	) { }

	/**
	 * 并发执行文件编辑
	 */
	async editFileInParallel(
		fileUri: URI,
		userPrompt: string,
		modelId: string,
		model: ChatModel,
		request: ChatRequestModel,
		onProgress: (completedChunks: number, totalChunks: number, chunk: CodeChunk) => void,
		token: CancellationToken
	): Promise<string> {
		this.logService.info(`[ParallelEdit] Starting parallel edit for: ${fileUri.fsPath}`);

		// 1. 读取文件内容
		const fileContent = await this.fileService.readFile(fileUri);
		const content = fileContent.value.toString();
		const lines = content.split('\n');

		this.logService.info(`[ParallelEdit] File has ${lines.length} lines`);

		// 2. 拆分文件为代码块
		const chunks = this.splitIntoChunks(content, lines);
		this.logService.info(`[ParallelEdit] Split into ${chunks.length} chunks`);

		if (chunks.length === 0) {
			return content;
		}

		// 如果只有一个块，直接处理
		if (chunks.length === 1) {
			return this.processSingleChunk(chunks[0], userPrompt, modelId, token);
		}

		// 3. 创建编辑任务
		const tasks: EditTask[] = chunks.map(chunk => ({
			chunk,
			prompt: this.buildChunkPrompt(chunk, userPrompt),
			status: 'pending' as const
		}));

		// 4. 并发执行任务
		const results = await this.executeTasksInParallel(tasks, modelId, onProgress, token);

		// 5. 合并结果
		const mergedContent = this.mergeResults(chunks, results);

		this.logService.info(`[ParallelEdit] Completed parallel edit, merged ${results.size} chunks`);

		return mergedContent;
	}

	/**
	 * 将文件拆分成代码块
	 */
	private splitIntoChunks(content: string, lines: string[]): CodeChunk[] {
		const chunks: CodeChunk[] = [];

		// 使用正则表达式识别函数、类等代码结构
		const functionPattern = /^(\s*)(export\s+)?(async\s+)?function\s+(\w+)/;
		const classPattern = /^(\s*)(export\s+)?class\s+(\w+)/;
		const methodPattern = /^(\s*)(public|private|protected|async|static|\s)*(\w+)\s*\([^)]*\)\s*[:{]/;
		const arrowFunctionPattern = /^(\s*)(export\s+)?(const|let|var)\s+(\w+)\s*=\s*(async\s+)?\([^)]*\)\s*=>/;

		let currentChunk: CodeChunk | null = null;
		let braceCount = 0;
		let inChunk = false;

		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			const lineNum = i + 1;

			// 计算大括号
			const openBraces = (line.match(/{/g) || []).length;
			const closeBraces = (line.match(/}/g) || []).length;

			// 检测新的代码块开始
			let match: RegExpMatchArray | null = null;
			let type: CodeChunk['type'] = 'other';
			let name: string | undefined;

			if ((match = line.match(functionPattern))) {
				type = 'function';
				name = match[4];
			} else if ((match = line.match(classPattern))) {
				type = 'class';
				name = match[3];
			} else if ((match = line.match(arrowFunctionPattern))) {
				type = 'function';
				name = match[4];
			} else if ((match = line.match(methodPattern)) && braceCount > 0) {
				type = 'function';
				name = match[3];
			}

			if (match && !inChunk) {
				// 保存之前的块
				if (currentChunk && currentChunk.content.trim()) {
					chunks.push(currentChunk);
				}

				// 开始新块
				currentChunk = {
					index: chunks.length,
					startLine: lineNum,
					endLine: lineNum,
					content: line,
					type,
					name
				};
				inChunk = true;
				braceCount = openBraces - closeBraces;
			} else if (inChunk && currentChunk) {
				// 继续当前块
				currentChunk.content += '\n' + line;
				currentChunk.endLine = lineNum;
				braceCount += openBraces - closeBraces;

				// 检查块是否结束
				if (braceCount <= 0) {
					inChunk = false;
					chunks.push(currentChunk);
					currentChunk = null;
					braceCount = 0;
				}
			} else {
				// 不在任何已识别的块中
				if (!currentChunk) {
					currentChunk = {
						index: chunks.length,
						startLine: lineNum,
						endLine: lineNum,
						content: line,
						type: 'other'
					};
				} else {
					currentChunk.content += '\n' + line;
					currentChunk.endLine = lineNum;
				}
			}
		}

		// 处理最后一个块
		if (currentChunk && currentChunk.content.trim()) {
			chunks.push(currentChunk);
		}

		// 如果块太大，进一步拆分
		return this.splitLargeChunks(chunks);
	}

	/**
	 * 拆分过大的代码块
	 */
	private splitLargeChunks(chunks: CodeChunk[]): CodeChunk[] {
		const result: CodeChunk[] = [];

		for (const chunk of chunks) {
			const lines = chunk.content.split('\n');
			if (lines.length <= this.config.chunkSize) {
				chunk.index = result.length;
				result.push(chunk);
			} else {
				// 拆分大块
				for (let i = 0; i < lines.length; i += this.config.chunkSize) {
					const subLines = lines.slice(i, Math.min(i + this.config.chunkSize, lines.length));
					result.push({
						index: result.length,
						startLine: chunk.startLine + i,
						endLine: chunk.startLine + i + subLines.length - 1,
						content: subLines.join('\n'),
						type: 'block',
						name: chunk.name ? `${chunk.name}_part${Math.floor(i / this.config.chunkSize) + 1}` : undefined
					});
				}
			}
		}

		return result;
	}

	/**
	 * 构建单个代码块的提示词
	 */
	private buildChunkPrompt(chunk: CodeChunk, userPrompt: string): string {
		return `请对以下代码执行操作：${userPrompt}

代码块信息：
- 类型: ${chunk.type}
- 名称: ${chunk.name || '未命名'}
- 行号: ${chunk.startLine}-${chunk.endLine}

代码：
\`\`\`
${chunk.content}
\`\`\`

要求：
1. 直接输出修改后的完整代码
2. 不要输出解释，只输出代码
3. 保持原有的缩进和格式
4. 用 \`\`\` 包裹代码`;
	}

	/**
	 * 处理单个代码块
	 */
	private async processSingleChunk(
		chunk: CodeChunk,
		userPrompt: string,
		modelId: string,
		token: CancellationToken
	): Promise<string> {
		const prompt = this.buildChunkPrompt(chunk, userPrompt);
		const result = await this.sendRequest(prompt, modelId, token);
		return this.extractCodeFromResponse(result) || chunk.content;
	}

	/**
	 * 并发执行任务
	 */
	private async executeTasksInParallel(
		tasks: EditTask[],
		modelId: string,
		onProgress: (completed: number, total: number, chunk: CodeChunk) => void,
		token: CancellationToken
	): Promise<Map<number, string>> {
		const results = new Map<number, string>();
		let completedCount = 0;

		this.logService.info(`[ParallelEdit] Starting parallel execution of ${tasks.length} tasks with max concurrency ${this.config.maxConcurrency}`);

		// 使用信号量控制并发
		const semaphore = new Semaphore(this.config.maxConcurrency);

		const promises = tasks.map(async (task) => {
			await semaphore.acquire();
			try {
				if (token.isCancellationRequested) {
					return;
				}

				task.status = 'running';
				this.logService.info(`[ParallelEdit] Processing chunk ${task.chunk.index}: ${task.chunk.name || 'unnamed'}`);

				const response = await this.sendRequest(task.prompt, modelId, token);
				const code = this.extractCodeFromResponse(response);

				if (code) {
					task.result = code;
					task.status = 'completed';
					results.set(task.chunk.index, code);
				} else {
					task.status = 'failed';
					task.error = 'Failed to extract code from response';
					results.set(task.chunk.index, task.chunk.content); // 使用原始内容
				}

				completedCount++;
				onProgress(completedCount, tasks.length, task.chunk);

			} catch (error) {
				task.status = 'failed';
				task.error = String(error);
				results.set(task.chunk.index, task.chunk.content); // 使用原始内容
				completedCount++;
				onProgress(completedCount, tasks.length, task.chunk);
			} finally {
				semaphore.release();
			}
		});

		await Promise.all(promises);

		return results;
	}

	/**
	 * 发送 AI 请求
	 */
	private async sendRequest(prompt: string, modelId: string, token: CancellationToken): Promise<string> {
		const messages: IChatMessage[] = [
			{
				role: ChatMessageRole.User,
				content: [{ type: 'text', value: prompt }]
			}
		];

		const response = await this.languageModelsService.sendChatRequest(
			modelId,
			new ExtensionIdentifier('parallel-edit'),
			messages,
			{},
			token
		);

		let result = '';
		for await (const part of response.stream) {
			const parts = Array.isArray(part) ? part : [part];
			for (const p of parts) {
				if (p.type === 'text') {
					result += p.value;
				}
			}
		}

		return result;
	}

	/**
	 * 从响应中提取代码
	 */
	private extractCodeFromResponse(response: string): string | null {
		// 匹配代码块
		const codeBlockMatch = response.match(/```(?:\w+)?\s*\n([\s\S]*?)\n```/);
		if (codeBlockMatch) {
			return codeBlockMatch[1];
		}

		// 如果没有代码块，尝试提取整个响应（去除解释性文字）
		const lines = response.split('\n');
		const codeLines = lines.filter(line =>
			!line.startsWith('#') &&
			!line.startsWith('//') &&
			line.trim() !== ''
		);

		if (codeLines.length > 0) {
			return codeLines.join('\n');
		}

		return null;
	}

	/**
	 * 合并所有代码块的结果
	 */
	private mergeResults(chunks: CodeChunk[], results: Map<number, string>): string {
		const sortedChunks = [...chunks].sort((a, b) => a.index - b.index);
		const mergedParts: string[] = [];

		for (const chunk of sortedChunks) {
			const result = results.get(chunk.index);
			if (result) {
				mergedParts.push(result);
			} else {
				mergedParts.push(chunk.content);
			}
		}

		return mergedParts.join('\n');
	}
}

/**
 * 简单的信号量实现，用于控制并发
 */
class Semaphore {
	private permits: number;
	private waiting: Array<() => void> = [];

	constructor(permits: number) {
		this.permits = permits;
	}

	async acquire(): Promise<void> {
		if (this.permits > 0) {
			this.permits--;
			return;
		}

		return new Promise<void>(resolve => {
			this.waiting.push(resolve);
		});
	}

	release(): void {
		this.permits++;
		if (this.waiting.length > 0 && this.permits > 0) {
			this.permits--;
			const next = this.waiting.shift();
			if (next) {
				next();
			}
		}
	}
}
