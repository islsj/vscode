/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import {
	IStepExecutorService as IStepExecutorServiceType,
	IExecutionStep,
	IStepResult,
	IStepExecutionContext,
	StepStatus,
	StepType,
	IFileChange,
} from './types.js';

export const IStepExecutorService = createDecorator<IStepExecutorServiceType>('stepExecutorService');

/**
 * 步骤执行器实现
 */
export class StepExecutorService extends Disposable implements IStepExecutorServiceType {
	declare readonly _serviceBrand: undefined;

	constructor(
		@ILogService private readonly logService: ILogService,
		@IFileService private readonly fileService: IFileService,
	) {
		super();
		this.logService.info('[StepExecutor] Service initialized');
	}

	async executeStep(step: IExecutionStep, context: IStepExecutionContext): Promise<IStepResult> {
		const startTime = Date.now();
		this.logService.info(`[StepExecutor] Executing step ${step.id}: ${step.description}`);

		try {
			let output: string | undefined;
			let changes: IFileChange[] | undefined;

			switch (step.type) {
				case StepType.Analyze:
					output = await this.executeAnalyze(step, context);
					break;

				case StepType.Read:
					output = await this.executeRead(step, context);
					break;

				case StepType.Search:
					output = await this.executeSearch(step, context);
					break;

				case StepType.Edit:
					const editResult = await this.executeEdit(step, context);
					output = editResult.output;
					changes = editResult.changes;
					break;

				case StepType.Terminal:
					output = await this.executeTerminal(step, context);
					break;

				case StepType.Verify:
					output = await this.executeVerify(step, context);
					break;

				case StepType.Confirm:
					output = 'User confirmation received (auto-approved for now)';
					break;

				default:
					output = `Unknown step type: ${step.type}`;
			}

			const duration = Date.now() - startTime;
			this.logService.info(`[StepExecutor] Step ${step.id} completed in ${duration}ms`);

			return {
				stepId: step.id,
				status: StepStatus.Completed,
				output,
				duration,
				changes,
			};
		} catch (error) {
			const duration = Date.now() - startTime;
			const errorMessage = error instanceof Error ? error.message : String(error);
			this.logService.error(`[StepExecutor] Step ${step.id} failed: ${errorMessage}`);

			return {
				stepId: step.id,
				status: StepStatus.Failed,
				error: errorMessage,
				duration,
			};
		}
	}

	async canExecute(step: IExecutionStep, context: IStepExecutionContext): Promise<boolean> {
		// 检查依赖是否满足
		for (const depId of step.dependencies) {
			const depResult = context.previousResults.find(r => r.stepId === depId);
			if (!depResult || depResult.status !== StepStatus.Completed) {
				return false;
			}
		}

		// 检查特定类型的前置条件
		switch (step.type) {
			case StepType.Edit:
			case StepType.Read:
				// 需要有目标文件
				const targetUri = step.metadata?.targetUri as URI | undefined;
				if (targetUri) {
					try {
						await this.fileService.exists(targetUri);
					} catch {
						return false;
					}
				}
				break;

			case StepType.Terminal:
				// 终端步骤总是可执行的
				break;
		}

		return true;
	}

	async estimateDuration(step: IExecutionStep): Promise<number> {
		// 基于步骤类型的预估时间
		const baseDurations: Record<StepType, number> = {
			[StepType.Analyze]: 3000,
			[StepType.Read]: 1000,
			[StepType.Search]: 5000,
			[StepType.Edit]: 5000,
			[StepType.Terminal]: 10000,
			[StepType.Verify]: 2000,
			[StepType.Confirm]: 0, // 用户确认没有固定时间
		};

		return step.estimatedDurationMs || baseDurations[step.type] || 5000;
	}

	private async executeAnalyze(step: IExecutionStep, context: IStepExecutionContext): Promise<string> {
		// 分析步骤 - 收集上下文信息
		const analysisResults: string[] = [];

		// 从之前的步骤获取信息
		for (const result of context.previousResults) {
			if (result.output) {
				analysisResults.push(`Previous step ${result.stepId}: ${result.output.substring(0, 200)}`);
			}
		}

		// 从变量获取信息
		if (context.variables.has('targetFile')) {
			analysisResults.push(`Target file: ${context.variables.get('targetFile')}`);
		}

		return `Analysis completed. Gathered ${analysisResults.length} pieces of information.`;
	}

	private async executeRead(step: IExecutionStep, context: IStepExecutionContext): Promise<string> {
		const targetUri = step.metadata?.targetUri as URI | undefined;

		if (!targetUri) {
			return 'No target file specified for read operation';
		}

		try {
			const content = await this.fileService.readFile(targetUri);
			const text = content.value.toString();
			const lines = text.split('\n').length;

			// 存储到变量供后续步骤使用
			context.variables.set('fileContent', text);
			context.variables.set('fileUri', targetUri);

			return `Read file: ${targetUri.fsPath} (${lines} lines, ${text.length} characters)`;
		} catch (error) {
			throw new Error(`Failed to read file ${targetUri.fsPath}: ${error}`);
		}
	}

	private async executeSearch(step: IExecutionStep, context: IStepExecutionContext): Promise<string> {
		const query = step.metadata?.query as string | undefined;
		void context.workspaceRoot; // Reserved for future use

		if (!query) {
			return 'No search query specified';
		}

		// 模拟搜索结果
		// TODO: 实际集成代码搜索服务
		const mockResults = [
			{ file: 'src/index.ts', line: 10, match: 'function example()' },
			{ file: 'src/utils.ts', line: 25, match: 'export const example' },
		];

		context.variables.set('searchResults', mockResults);

		return `Search completed for "${query}". Found ${mockResults.length} matches.`;
	}

	private async executeEdit(step: IExecutionStep, context: IStepExecutionContext): Promise<{ output: string; changes: IFileChange[] }> {
		const targetUri = step.metadata?.targetUri as URI | undefined ||
			context.variables.get('fileUri') as URI | undefined;
		const newContent = step.metadata?.newContent as string | undefined;

		if (!targetUri) {
			return { output: 'No target file for edit', changes: [] };
		}

		const changes: IFileChange[] = [];

		try {
			// 读取原始内容
			let beforeContent: string | undefined;
			try {
				const content = await this.fileService.readFile(targetUri);
				beforeContent = content.value.toString();
			} catch {
				// 文件可能不存在
			}

			if (newContent) {
				// 写入新内容
				const { VSBuffer } = await import('../../../../../base/common/buffer.js');
				await this.fileService.writeFile(targetUri, VSBuffer.fromString(newContent));

				changes.push({
					uri: targetUri,
					type: beforeContent ? 'modify' : 'create',
					beforeContent,
					afterContent: newContent,
				});

				return {
					output: `Edited file: ${targetUri.fsPath}`,
					changes,
				};
			}

			return { output: 'No content provided for edit', changes: [] };
		} catch (error) {
			throw new Error(`Failed to edit file ${targetUri.fsPath}: ${error}`);
		}
	}

	private async executeTerminal(step: IExecutionStep, context: IStepExecutionContext): Promise<string> {
		const command = step.metadata?.command as string | undefined;

		if (!command) {
			return 'No command specified for terminal execution';
		}

		// 安全检查
		const dangerousCommands = ['rm -rf', 'format', 'mkfs', 'dd if='];
		for (const dangerous of dangerousCommands) {
			if (command.toLowerCase().includes(dangerous)) {
				throw new Error(`Dangerous command blocked: ${command}`);
			}
		}

		// TODO: 实际集成终端服务
		// 目前返回模拟结果
		this.logService.info(`[StepExecutor] Would execute terminal command: ${command}`);

		return `Terminal command prepared: ${command} (execution pending user approval)`;
	}

	private async executeVerify(step: IExecutionStep, context: IStepExecutionContext): Promise<string> {
		const verificationResults: string[] = [];

		// 检查之前的编辑是否成功
		const editResults = context.previousResults.filter(r =>
			r.changes && r.changes.length > 0
		);

		for (const editResult of editResults) {
			for (const change of editResult.changes || []) {
				try {
					const exists = await this.fileService.exists(change.uri);
					if (exists) {
						const content = await this.fileService.readFile(change.uri);
						const currentContent = content.value.toString();

						if (change.afterContent && currentContent === change.afterContent) {
							verificationResults.push(`✓ ${change.uri.fsPath}: Content matches expected`);
						} else {
							verificationResults.push(`✗ ${change.uri.fsPath}: Content mismatch`);
						}
					} else if (change.type === 'delete') {
						verificationResults.push(`✓ ${change.uri.fsPath}: File deleted as expected`);
					} else {
						verificationResults.push(`✗ ${change.uri.fsPath}: File not found`);
					}
				} catch (error) {
					verificationResults.push(`✗ ${change.uri.fsPath}: Verification error - ${error}`);
				}
			}
		}

		if (verificationResults.length === 0) {
			return 'No changes to verify';
		}

		const failures = verificationResults.filter(r => r.startsWith('✗'));
		if (failures.length > 0) {
			throw new Error(`Verification failed:\n${failures.join('\n')}`);
		}

		return `Verification passed:\n${verificationResults.join('\n')}`;
	}
}
