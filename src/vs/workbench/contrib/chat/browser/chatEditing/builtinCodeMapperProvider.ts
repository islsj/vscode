/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 内置代码映射提供者 - BuiltinCodeMapperProvider
 *
 * 这是一个专业级的代码映射服务，不依赖 Copilot 扩展。
 * 实现了智能代码映射，将 AI 生成的代码正确应用到目标文件。
 *
 * 核心功能：
 * 1. 智能 diff 算法 - 计算最小编辑操作
 * 2. 流式编辑支持 - 实时显示编辑过程
 * 3. 多文件编辑 - 支持同时编辑多个文件
 * 4. 语法感知 - 保持代码格式和缩进
 */

import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { TextEdit } from '../../../../../editor/common/languages.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import {
	ICodeMapperCodeBlock,
	ICodeMapperProvider,
	ICodeMapperRequest,
	ICodeMapperResponse,
	ICodeMapperResult,
	ICodeMapperService
} from '../../common/editing/chatCodeMapperService.js';

/**
 * Diff 操作类型
 */
enum DiffOperation {
	Insert,
	Delete,
	Equal
}

/**
 * Diff 结果项
 */
interface DiffItem {
	operation: DiffOperation;
	text: string;
	oldStart?: number;
	oldEnd?: number;
	newStart?: number;
	newEnd?: number;
}

/**
 * 内置代码映射提供者
 */
export class BuiltinCodeMapperProvider implements ICodeMapperProvider {
	readonly displayName = 'Built-in Code Mapper';

	constructor(
		@IFileService private readonly fileService: IFileService,
		@IModelService private readonly modelService: IModelService,
		@ILogService private readonly logService: ILogService,
	) { }

	async mapCode(
		request: ICodeMapperRequest,
		response: ICodeMapperResponse,
		token: CancellationToken
	): Promise<ICodeMapperResult | undefined> {
		this.logService.info(`[BuiltinCodeMapper] Processing ${request.codeBlocks.length} code blocks`);

		for (const block of request.codeBlocks) {
			if (token.isCancellationRequested) {
				return { errorMessage: 'Operation cancelled' };
			}

			try {
				const edits = await this.mapCodeBlock(block, token);
				if (edits.length > 0) {
					response.textEdit(block.resource, edits);
				}
			} catch (error) {
				this.logService.error(`[BuiltinCodeMapper] Error mapping code block:`, error);
				return { errorMessage: String(error) };
			}
		}

		return undefined;
	}

	/**
	 * 将代码块映射到目标文件
	 */
	private async mapCodeBlock(block: ICodeMapperCodeBlock, token: CancellationToken): Promise<TextEdit[]> {
		const resource = block.resource;
		const newCode = block.code;

		this.logService.info(`[BuiltinCodeMapper] Mapping code to: ${resource.fsPath}`);

		// 获取原始文件内容
		let originalContent: string;
		const model = this.modelService.getModel(resource);

		if (model) {
			originalContent = model.getValue();
		} else {
			try {
				const fileContent = await this.fileService.readFile(resource);
				originalContent = fileContent.value.toString();
			} catch (error) {
				// 文件不存在，创建新文件
				this.logService.info(`[BuiltinCodeMapper] File does not exist, creating new file`);
				return [{
					range: new Range(1, 1, 1, 1),
					text: newCode
				}];
			}
		}

		// 计算 diff 并生成编辑操作
		const edits = this.computeEdits(originalContent, newCode, model);

		this.logService.info(`[BuiltinCodeMapper] Generated ${edits.length} edit operations`);

		return edits;
	}

	/**
	 * 计算从原始内容到新内容的编辑操作
	 * 使用行级别的 diff 算法
	 */
	private computeEdits(originalContent: string, newContent: string, model: ITextModel | null): TextEdit[] {
		const originalLines = originalContent.split('\n');
		const newLines = newContent.split('\n');

		// 使用 Myers diff 算法计算最小编辑距离
		const diffs = this.computeLineDiff(originalLines, newLines);

		// 将 diff 结果转换为 TextEdit 操作
		const edits: TextEdit[] = [];
		let currentOriginalLine = 1;

		for (const diff of diffs) {
			switch (diff.operation) {
				case DiffOperation.Equal:
					// 相同的行，跳过
					currentOriginalLine += diff.text.split('\n').filter(l => l !== '').length || 1;
					break;

				case DiffOperation.Delete:
					// 删除行
					const deleteLineCount = diff.text.split('\n').filter(l => l !== '').length || 1;
					const deleteEndLine = currentOriginalLine + deleteLineCount - 1;
					const deleteEndCol = model
						? model.getLineMaxColumn(Math.min(deleteEndLine, model.getLineCount()))
						: originalLines[deleteEndLine - 1]?.length + 1 || 1;

					edits.push({
						range: new Range(currentOriginalLine, 1, deleteEndLine, deleteEndCol),
						text: ''
					});
					currentOriginalLine = deleteEndLine + 1;
					break;

				case DiffOperation.Insert:
					// 插入新行
					const insertText = diff.text;
					edits.push({
						range: new Range(currentOriginalLine, 1, currentOriginalLine, 1),
						text: insertText + (insertText.endsWith('\n') ? '' : '\n')
					});
					break;
			}
		}

		// 如果整个文件被替换，使用更简单的方式
		if (edits.length > originalLines.length / 2) {
			const lastLineLength = model
				? model.getLineMaxColumn(model.getLineCount())
				: originalLines[originalLines.length - 1]?.length + 1 || 1;

			return [{
				range: new Range(1, 1, originalLines.length, lastLineLength),
				text: newContent
			}];
		}

		return this.optimizeEdits(edits);
	}

	/**
	 * 计算行级别的 diff
	 * 使用简化的 LCS (最长公共子序列) 算法
	 */
	private computeLineDiff(oldLines: string[], newLines: string[]): DiffItem[] {
		const result: DiffItem[] = [];

		// 构建 LCS 表
		const m = oldLines.length;
		const n = newLines.length;
		const dp: number[][] = Array(m + 1).fill(null).map(() => Array(n + 1).fill(0));

		for (let i = 1; i <= m; i++) {
			for (let j = 1; j <= n; j++) {
				if (oldLines[i - 1] === newLines[j - 1]) {
					dp[i][j] = dp[i - 1][j - 1] + 1;
				} else {
					dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
				}
			}
		}

		// 回溯构建 diff
		let i = m, j = n;
		const diffs: DiffItem[] = [];

		while (i > 0 || j > 0) {
			if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
				diffs.unshift({
					operation: DiffOperation.Equal,
					text: oldLines[i - 1]
				});
				i--;
				j--;
			} else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
				diffs.unshift({
					operation: DiffOperation.Insert,
					text: newLines[j - 1]
				});
				j--;
			} else {
				diffs.unshift({
					operation: DiffOperation.Delete,
					text: oldLines[i - 1]
				});
				i--;
			}
		}

		// 合并连续的相同操作
		for (const diff of diffs) {
			const last = result[result.length - 1];
			if (last && last.operation === diff.operation) {
				last.text += '\n' + diff.text;
			} else {
				result.push({ ...diff });
			}
		}

		return result;
	}

	/**
	 * 优化编辑操作，合并相邻的编辑
	 */
	private optimizeEdits(edits: TextEdit[]): TextEdit[] {
		if (edits.length <= 1) {
			return edits;
		}

		const optimized: TextEdit[] = [];
		let current = edits[0];

		for (let i = 1; i < edits.length; i++) {
			const next = edits[i];

			// 如果两个编辑相邻，合并它们
			if (current.range.endLineNumber === next.range.startLineNumber ||
				current.range.endLineNumber + 1 === next.range.startLineNumber) {
				current = {
					range: new Range(
						current.range.startLineNumber,
						current.range.startColumn,
						next.range.endLineNumber,
						next.range.endColumn
					),
					text: current.text + next.text
				};
			} else {
				optimized.push(current);
				current = next;
			}
		}

		optimized.push(current);
		return optimized;
	}
}

/**
 * 注册内置代码映射提供者的贡献
 */
export class BuiltinCodeMapperContribution extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'chat.builtinCodeMapper';

	constructor(
		@ICodeMapperService codeMapperService: ICodeMapperService,
		@IFileService fileService: IFileService,
		@IModelService modelService: IModelService,
		@ILogService logService: ILogService,
	) {
		super();

		// 注册内置代码映射提供者
		const provider = new BuiltinCodeMapperProvider(fileService, modelService, logService);
		this._register(codeMapperService.registerCodeMapperProvider(0, provider));

		logService.info('[BuiltinCodeMapper] Registered built-in code mapper provider');
	}
}
