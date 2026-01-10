/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { URI } from '../../../../../base/common/uri.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { IErrorDetectorService } from './errorDetector.js';
import { IFixGeneratorService } from './fixGenerator.js';
import {
	IErrorFixService as IErrorFixServiceType,
	IErrorDetectorService as IErrorDetectorServiceType,
	IFixGeneratorService as IFixGeneratorServiceType,
	IDetectedError,
	IErrorAnalysis,
	IFixProposal,
	IFixResult,
	IFixAllResult,
	ErrorCategory,
} from './types.js';

export const IErrorFixService = createDecorator<IErrorFixServiceType>('errorFixService');

/**
 * 错误修复服务实现（统一入口）
 */
export class ErrorFixService extends Disposable implements IErrorFixServiceType {
	declare readonly _serviceBrand: undefined;

	private readonly _onFixApplied = this._register(new Emitter<IFixResult>());
	readonly onFixApplied: Event<IFixResult> = this._onFixApplied.event;

	private readonly errorCache = new Map<string, IDetectedError>();

	constructor(
		@IErrorDetectorService private readonly errorDetector: IErrorDetectorServiceType,
		@IFixGeneratorService private readonly fixGenerator: IFixGeneratorServiceType,
		@IFileService private readonly fileService: IFileService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	/**
	 * 检测所有错误
	 */
	async detectErrors(): Promise<IDetectedError[]> {
		const errors = await this.errorDetector.detectErrors();

		// 缓存错误
		this.errorCache.clear();
		for (const error of errors) {
			this.errorCache.set(error.id, error);
		}

		return errors;
	}

	/**
	 * 分析错误原因
	 */
	async analyzeError(error: IDetectedError): Promise<IErrorAnalysis> {
		this.logService.info(`[ErrorFix] Analyzing error: ${error.code} - ${error.message}`);

		const category = this.categorizeError(error);
		const rootCause = this.determineRootCause(error, category);
		const possibleFixes = this.getPossibleFixes(category);
		const relatedFiles = await this.findRelatedFiles(error);

		return {
			error,
			rootCause,
			category,
			possibleFixes,
			relatedFiles,
			confidence: this.calculateConfidence(error, category),
		};
	}

	/**
	 * 生成修复方案
	 */
	async generateFixes(error: IDetectedError): Promise<IFixProposal[]> {
		return this.fixGenerator.generateFixes(error);
	}

	/**
	 * 应用修复方案
	 */
	async applyFix(proposal: IFixProposal): Promise<IFixResult> {
		this.logService.info(`[ErrorFix] Applying fix: ${proposal.description}`);

		try {
			// 应用文件编辑
			for (const edit of proposal.edits) {
				await this.applyEdit(edit.uri, edit.range, edit.newText);
			}

			// 执行命令
			if (proposal.commands && proposal.commands.length > 0) {
				this.logService.info(`[ErrorFix] Commands to execute: ${proposal.commands.join(', ')}`);
				// 命令执行由调用方处理
			}

			const result: IFixResult = {
				success: true,
				proposal,
				appliedEdits: proposal.edits,
			};

			this._onFixApplied.fire(result);
			return result;

		} catch (error) {
			this.logService.error(`[ErrorFix] Failed to apply fix:`, error);

			return {
				success: false,
				proposal,
				appliedEdits: [],
				error: String(error),
			};
		}
	}

	/**
	 * 验证修复是否成功
	 */
	async verifyFix(result: IFixResult): Promise<boolean> {
		if (!result.success) {
			return false;
		}

		// 重新检测错误
		const errors = await this.detectErrors();
		const originalError = this.errorCache.get(result.proposal.errorId);

		if (!originalError) {
			return true;
		}

		// 检查原始错误是否仍然存在
		const stillExists = errors.some(e =>
			e.uri.toString() === originalError.uri.toString() &&
			e.code === originalError.code &&
			e.range.startLineNumber === originalError.range.startLineNumber
		);

		return !stillExists;
	}

	/**
	 * 修复所有错误
	 */
	async fixAll(): Promise<IFixAllResult> {
		this.logService.info('[ErrorFix] Fixing all errors');

		const errors = await this.detectErrors();
		const results: IFixResult[] = [];
		let fixedCount = 0;
		let failedCount = 0;

		for (const error of errors) {
			// 只处理可自动修复的错误
			if (!this.fixGenerator.canAutoFix(error)) {
				continue;
			}

			const fixes = await this.generateFixes(error);
			const autoFix = fixes.find(f => f.autoApplicable && f.confidence >= 0.7);

			if (autoFix) {
				const result = await this.applyFix(autoFix);
				results.push(result);

				if (result.success) {
					const verified = await this.verifyFix(result);
					if (verified) {
						fixedCount++;
					} else {
						failedCount++;
					}
				} else {
					failedCount++;
				}
			}
		}

		this.logService.info(`[ErrorFix] Fixed ${fixedCount}/${errors.length} errors`);

		return {
			totalErrors: errors.length,
			fixedErrors: fixedCount,
			failedErrors: failedCount,
			results,
		};
	}

	/**
	 * 修复指定错误
	 */
	async fixError(errorId: string): Promise<IFixResult | undefined> {
		const error = this.errorCache.get(errorId);
		if (!error) {
			await this.detectErrors();
		}

		const cachedError = this.errorCache.get(errorId);
		if (!cachedError) {
			return undefined;
		}

		const fixes = await this.generateFixes(cachedError);
		if (fixes.length === 0) {
			return undefined;
		}

		// 选择最佳修复方案
		const bestFix = fixes[0]; // 已按置信度排序
		return this.applyFix(bestFix);
	}

	// ============== 私有方法 ==============

	private categorizeError(error: IDetectedError): ErrorCategory {
		const code = error.code || '';
		const message = error.message.toLowerCase();

		// TypeScript 错误分类
		if (code === 'TS2307' || message.includes('cannot find module')) {
			return ErrorCategory.MissingImport;
		}
		if (code === 'TS2304' || message.includes('cannot find name')) {
			return ErrorCategory.UndefinedVariable;
		}
		if (code === 'TS2339' || message.includes('does not exist on type')) {
			return ErrorCategory.MissingProperty;
		}
		if (code === 'TS2345' || code === 'TS2322' || message.includes('not assignable')) {
			return ErrorCategory.TypeMismatch;
		}
		if (code === 'TS6133' || message.includes('never read') || message.includes('unused')) {
			return ErrorCategory.UnusedCode;
		}
		if (code === 'TS2531' || code === 'TS2532' || message.includes('possibly')) {
			return ErrorCategory.NullReference;
		}
		if (message.includes('syntax')) {
			return ErrorCategory.SyntaxError;
		}

		return ErrorCategory.Other;
	}

	private determineRootCause(error: IDetectedError, category: ErrorCategory): string {
		switch (category) {
			case ErrorCategory.MissingImport:
				return '缺少必要的模块导入或模块未安装';
			case ErrorCategory.TypeMismatch:
				return '类型不匹配，实际类型与期望类型不一致';
			case ErrorCategory.UndefinedVariable:
				return '使用了未定义的变量或标识符';
			case ErrorCategory.UnusedCode:
				return '声明了但从未使用的代码';
			case ErrorCategory.MissingProperty:
				return '访问了类型中不存在的属性';
			case ErrorCategory.NullReference:
				return '可能访问了 null 或 undefined 值';
			case ErrorCategory.SyntaxError:
				return '代码语法错误';
			default:
				return error.message;
		}
	}

	private getPossibleFixes(category: ErrorCategory): string[] {
		switch (category) {
			case ErrorCategory.MissingImport:
				return ['添加 import 语句', '安装缺失的 npm 包', '检查模块路径'];
			case ErrorCategory.TypeMismatch:
				return ['修改变量类型', '使用类型断言', '添加类型转换'];
			case ErrorCategory.UndefinedVariable:
				return ['声明变量', '添加导入', '检查拼写'];
			case ErrorCategory.UnusedCode:
				return ['删除未使用的代码', '添加 _ 前缀', '禁用 lint 规则'];
			case ErrorCategory.MissingProperty:
				return ['扩展类型定义', '使用可选链', '使用类型断言'];
			case ErrorCategory.NullReference:
				return ['添加空值检查', '使用可选链 ?.', '使用非空断言 !'];
			case ErrorCategory.SyntaxError:
				return ['检查括号配对', '检查语法格式'];
			default:
				return ['检查错误信息并修复'];
		}
	}

	private async findRelatedFiles(error: IDetectedError): Promise<URI[]> {
		const files: URI[] = [error.uri];

		if (error.relatedInformation) {
			for (const info of error.relatedInformation) {
				if (!files.find(f => f.toString() === info.uri.toString())) {
					files.push(info.uri);
				}
			}
		}

		return files;
	}

	private calculateConfidence(error: IDetectedError, category: ErrorCategory): number {
		// 基础置信度
		let confidence = 0.5;

		// 已知错误类型提高置信度
		if (category !== ErrorCategory.Other) {
			confidence += 0.2;
		}

		// 有错误代码提高置信度
		if (error.code) {
			confidence += 0.1;
		}

		// 有相关信息提高置信度
		if (error.relatedInformation && error.relatedInformation.length > 0) {
			confidence += 0.1;
		}

		return Math.min(confidence, 1.0);
	}

	private async applyEdit(uri: URI, range: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number }, newText: string): Promise<void> {
		// 读取文件内容
		const content = await this.fileService.readFile(uri);
		const text = content.value.toString();
		const lines = text.split('\n');

		// 应用编辑
		const startLine = range.startLineNumber - 1;
		const endLine = range.endLineNumber - 1;
		const startCol = range.startColumn - 1;
		const endCol = range.endColumn - 1;

		if (startLine >= 0 && startLine < lines.length) {
			const beforeText = lines[startLine].substring(0, startCol);
			const afterText = endLine < lines.length ? lines[endLine].substring(endCol) : '';

			const newLines = newText.split('\n');
			newLines[0] = beforeText + newLines[0];
			newLines[newLines.length - 1] = newLines[newLines.length - 1] + afterText;

			lines.splice(startLine, endLine - startLine + 1, ...newLines);
		}

		const newContent = lines.join('\n');
		await this.fileService.writeFile(uri, VSBuffer.fromString(newContent));
	}
}
