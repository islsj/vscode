/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { ICommandExecutorService } from './commandExecutor.js';
import { IRiskAssessorService } from './riskAssessor.js';
import { ITerminalErrorAnalyzerService } from './terminalErrorAnalyzer.js';
import {
	ITerminalIntegrationService as ITerminalIntegrationServiceType,
	ICommandExecutorService as ICommandExecutorServiceType,
	IRiskAssessorService as IRiskAssessorServiceType,
	ITerminalErrorAnalyzerService as ITerminalErrorAnalyzerServiceType,
	IExecuteOptions,
	ICommandResult,
	IErrorAnalysis,
	IFixSuggestion,
	IFixResult,
	CommandRiskLevel,
} from './types.js';

export const ITerminalIntegrationService = createDecorator<ITerminalIntegrationServiceType>('terminalIntegrationService');

/**
 * 终端集成服务实现
 * 提供统一的终端操作入口
 */
export class TerminalIntegrationService extends Disposable implements ITerminalIntegrationServiceType {
	declare readonly _serviceBrand: undefined;

	private lastCommandResult: ICommandResult | undefined;
	private lastErrorAnalysis: IErrorAnalysis | undefined;

	constructor(
		@ICommandExecutorService private readonly commandExecutor: ICommandExecutorServiceType,
		@IRiskAssessorService private readonly riskAssessor: IRiskAssessorServiceType,
		@ITerminalErrorAnalyzerService private readonly errorAnalyzer: ITerminalErrorAnalyzerServiceType,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	/**
	 * 执行命令
	 */
	async executeCommand(command: string, options?: IExecuteOptions): Promise<ICommandResult> {
		this.logService.info(`[TerminalIntegration] Executing: ${command}`);

		// 风险评估
		const assessment = this.riskAssessor.assessRisk(command);

		if (assessment.riskLevel === CommandRiskLevel.Blocked) {
			this.logService.warn(`[TerminalIntegration] Command blocked: ${command}`);
			return {
				command,
				exitCode: -1,
				stdout: '',
				stderr: `命令被阻止: ${assessment.blockedReason}`,
				duration: 0,
				success: false,
				errors: [],
			};
		}

		// 执行命令
		const result = await this.commandExecutor.execute(command, options);
		this.lastCommandResult = result;

		// 如果有错误，自动分析
		if (!result.success && result.errors.length > 0) {
			this.lastErrorAnalysis = await this.errorAnalyzer.analyzeError(result.errors[0]);
		} else {
			this.lastErrorAnalysis = undefined;
		}

		return result;
	}

	/**
	 * 执行命令并自动修复错误
	 */
	async executeAndFix(command: string, options?: IExecuteOptions): Promise<ICommandResult> {
		let result = await this.executeCommand(command, options);
		let retryCount = 0;
		const maxRetries = 3;

		while (!result.success && retryCount < maxRetries) {
			this.logService.info(`[TerminalIntegration] Command failed, attempting auto-fix (attempt ${retryCount + 1}/${maxRetries})`);

			// 分析错误
			if (result.errors.length === 0) {
				break;
			}

			const analysis = await this.errorAnalyzer.analyzeError(result.errors[0]);
			const suggestions = await this.errorAnalyzer.suggestFixes(analysis);

			// 找到可自动应用的修复
			const autoFix = suggestions.find((s: IFixSuggestion) => s.autoApplicable && s.confidence >= 0.7);
			if (!autoFix) {
				this.logService.info(`[TerminalIntegration] No auto-applicable fix found`);
				break;
			}

			// 应用修复
			const fixResult = await this.applyFix(autoFix);
			if (!fixResult.success) {
				this.logService.warn(`[TerminalIntegration] Fix application failed`);
				break;
			}

			// 重新执行命令
			result = await this.executeCommand(command, options);
			retryCount++;
		}

		return result;
	}

	/**
	 * 分析上一个错误
	 */
	async analyzeLastError(): Promise<IErrorAnalysis | undefined> {
		if (this.lastErrorAnalysis) {
			return this.lastErrorAnalysis;
		}

		if (this.lastCommandResult?.errors && this.lastCommandResult.errors.length > 0) {
			this.lastErrorAnalysis = await this.errorAnalyzer.analyzeError(this.lastCommandResult.errors[0]);
			return this.lastErrorAnalysis;
		}

		return undefined;
	}

	/**
	 * 获取修复建议
	 */
	async suggestFixes(): Promise<IFixSuggestion[]> {
		const analysis = await this.analyzeLastError();
		if (!analysis) {
			return [];
		}

		return this.errorAnalyzer.suggestFixes(analysis);
	}

	/**
	 * 自动修复所有错误
	 */
	async autoFixErrors(): Promise<IFixResult[]> {
		const results: IFixResult[] = [];

		if (!this.lastCommandResult?.errors) {
			return results;
		}

		for (const error of this.lastCommandResult.errors) {
			const analysis = await this.errorAnalyzer.analyzeError(error);
			const suggestions = await this.errorAnalyzer.suggestFixes(analysis);

			const autoFix = suggestions.find((s: IFixSuggestion) => s.autoApplicable);
			if (autoFix) {
				const result = await this.applyFix(autoFix);
				results.push(result);
			}
		}

		return results;
	}

	/**
	 * 应用修复建议
	 */
	private async applyFix(suggestion: IFixSuggestion): Promise<IFixResult> {
		this.logService.info(`[TerminalIntegration] Applying fix: ${suggestion.description}`);

		try {
			// 执行修复命令
			if (suggestion.commands && suggestion.commands.length > 0) {
				for (const cmd of suggestion.commands) {
					const result = await this.commandExecutor.execute(cmd);
					if (!result.success) {
						return {
							success: false,
							appliedFix: suggestion,
							error: `修复命令失败: ${result.stderr}`,
						};
					}
				}
			}

			// TODO: 应用文件编辑
			// if (suggestion.fileEdits) { ... }

			return {
				success: true,
				appliedFix: suggestion,
				output: '修复已应用',
			};

		} catch (error) {
			return {
				success: false,
				appliedFix: suggestion,
				error: String(error),
			};
		}
	}
}
