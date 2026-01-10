/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { URI } from '../../../../../base/common/uri.js';
import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { IRiskAssessorService } from './riskAssessor.js';
import { IRiskAssessorService as IRiskAssessorServiceType } from './types.js';
import {
	ICommandExecutorService as ICommandExecutorServiceType,
	IExecuteOptions,
	ICommandResult,
	ITerminalError,
	CommandRiskLevel,
} from './types.js';

export const ICommandExecutorService = createDecorator<ICommandExecutorServiceType>('commandExecutorService');

/**
 * 命令执行服务实现
 */
export class CommandExecutorService extends Disposable implements ICommandExecutorServiceType {
	declare readonly _serviceBrand: undefined;

	private executionCounter = 0;
	private readonly runningCommands = new Map<string, { command: string; abortController?: AbortController }>();

	private readonly _onCommandStart = this._register(new Emitter<string>());
	readonly onCommandStart: Event<string> = this._onCommandStart.event;

	private readonly _onCommandOutput = this._register(new Emitter<{ command: string; output: string }>());
	readonly onCommandOutput: Event<{ command: string; output: string }> = this._onCommandOutput.event;

	private readonly _onCommandComplete = this._register(new Emitter<ICommandResult>());
	readonly onCommandComplete: Event<ICommandResult> = this._onCommandComplete.event;

	constructor(
		@IRiskAssessorService private readonly riskAssessor: IRiskAssessorServiceType,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	/**
	 * 执行命令
	 */
	async execute(command: string, options?: IExecuteOptions, token?: CancellationToken): Promise<ICommandResult> {
		const executionId = `exec-${++this.executionCounter}-${Date.now()}`;
		const startTime = Date.now();

		this.logService.info(`[CommandExecutor] Executing command [${executionId}]: ${command}`);

		// 风险评估
		const assessment = this.riskAssessor.assessRisk(command);

		if (assessment.riskLevel === CommandRiskLevel.Blocked) {
			this.logService.error(`[CommandExecutor] Command blocked: ${command}`);
			return {
				command,
				exitCode: -1,
				stdout: '',
				stderr: `命令被阻止: ${assessment.blockedReason}`,
				duration: 0,
				success: false,
				errors: [{
					type: 'permission' as any,
					message: assessment.blockedReason || '命令被安全策略阻止',
					raw: command,
				}],
			};
		}

		// 注册运行中的命令
		this.runningCommands.set(executionId, { command });
		this._onCommandStart.fire(command);

		try {
			// 模拟命令执行（实际实现需要连接到终端服务）
			const result = await this.executeInTerminal(command, options, executionId, token);

			const duration = Date.now() - startTime;
			const errors = this.parseErrorsFromOutput(result.stderr + result.stdout);

			const commandResult: ICommandResult = {
				command,
				exitCode: result.exitCode,
				stdout: result.stdout,
				stderr: result.stderr,
				duration,
				success: result.exitCode === 0,
				errors,
			};

			this._onCommandComplete.fire(commandResult);
			this.logService.info(`[CommandExecutor] Command completed [${executionId}]: exitCode=${result.exitCode}, duration=${duration}ms`);

			return commandResult;

		} catch (error) {
			const duration = Date.now() - startTime;
			const errorMessage = String(error);

			this.logService.error(`[CommandExecutor] Command failed [${executionId}]:`, error);

			const commandResult: ICommandResult = {
				command,
				exitCode: -1,
				stdout: '',
				stderr: errorMessage,
				duration,
				success: false,
				errors: [{
					type: 'unknown' as any,
					message: errorMessage,
					raw: errorMessage,
				}],
			};

			this._onCommandComplete.fire(commandResult);
			return commandResult;

		} finally {
			this.runningCommands.delete(executionId);
		}
	}

	/**
	 * 取消命令执行
	 */
	async cancel(executionId: string): Promise<void> {
		const running = this.runningCommands.get(executionId);
		if (running?.abortController) {
			running.abortController.abort();
			this.logService.info(`[CommandExecutor] Command cancelled: ${executionId}`);
		}
	}

	/**
	 * 获取运行中的命令
	 */
	getRunningCommands(): string[] {
		return Array.from(this.runningCommands.values()).map(r => r.command);
	}

	/**
	 * 在终端中执行命令
	 * 注意：这是模拟实现，实际需要连接到 VS Code 的终端服务
	 */
	private async executeInTerminal(
		command: string,
		options: IExecuteOptions | undefined,
		executionId: string,
		token?: CancellationToken
	): Promise<{ exitCode: number; stdout: string; stderr: string }> {
		// 这里应该连接到实际的终端服务
		// 由于 VS Code 的终端 API 限制，这里提供一个基础实现框架

		return new Promise((resolve, reject) => {
			const timeout = options?.timeout || 60000;

			// 超时处理
			const timeoutId = setTimeout(() => {
				reject(new Error(`命令执行超时 (${timeout}ms)`));
			}, timeout);

			// 取消处理
			if (token) {
				token.onCancellationRequested(() => {
					clearTimeout(timeoutId);
					reject(new Error('命令被取消'));
				});
			}

			// 模拟执行结果
			// 实际实现应该通过 ITerminalService 创建终端并执行命令
			setTimeout(() => {
				clearTimeout(timeoutId);

				// 对于某些常见命令提供模拟响应
				if (command.startsWith('npm --version') || command.startsWith('node --version')) {
					resolve({ exitCode: 0, stdout: '20.0.0\n', stderr: '' });
				} else if (command.startsWith('git status')) {
					resolve({ exitCode: 0, stdout: 'On branch main\nnothing to commit, working tree clean\n', stderr: '' });
				} else {
					// 默认返回成功
					resolve({ exitCode: 0, stdout: `执行完成: ${command}\n`, stderr: '' });
				}
			}, 100);
		});
	}

	/**
	 * 从输出中解析错误
	 */
	private parseErrorsFromOutput(output: string): ITerminalError[] {
		const errors: ITerminalError[] = [];

		// TypeScript 错误
		const tsErrorRegex = /(.+)\((\d+),(\d+)\):\s*error\s+(TS\d+):\s*(.+)/g;
		let match;
		while ((match = tsErrorRegex.exec(output)) !== null) {
			errors.push({
				type: 'compilation' as any,
				message: match[5],
				file: URI.file(match[1]),
				line: parseInt(match[2]),
				column: parseInt(match[3]),
				code: match[4],
				raw: match[0],
			});
		}

		// ESLint 错误
		const eslintErrorRegex = /(.+):(\d+):(\d+):\s*error\s*(.+)/g;
		while ((match = eslintErrorRegex.exec(output)) !== null) {
			errors.push({
				type: 'compilation' as any,
				message: match[4],
				file: URI.file(match[1]),
				line: parseInt(match[2]),
				column: parseInt(match[3]),
				raw: match[0],
			});
		}

		// Node.js 运行时错误
		const nodeErrorRegex = /(\w+Error):\s*(.+)\n\s+at\s+.+\((.+):(\d+):(\d+)\)/g;
		while ((match = nodeErrorRegex.exec(output)) !== null) {
			errors.push({
				type: 'runtime' as any,
				message: `${match[1]}: ${match[2]}`,
				file: URI.file(match[3]),
				line: parseInt(match[4]),
				column: parseInt(match[5]),
				raw: match[0],
			});
		}

		// npm 错误
		if (output.includes('npm ERR!')) {
			const npmErrorMatch = output.match(/npm ERR!\s*(.+)/);
			if (npmErrorMatch) {
				errors.push({
					type: 'unknown' as any,
					message: npmErrorMatch[1],
					raw: npmErrorMatch[0],
				});
			}
		}

		// 权限错误
		if (output.includes('Permission denied') || output.includes('EACCES')) {
			errors.push({
				type: 'permission' as any,
				message: '权限被拒绝',
				raw: output,
			});
		}

		// 文件未找到
		if (output.includes('ENOENT') || output.includes('not found') || output.includes('No such file')) {
			const fileMatch = output.match(/ENOENT.*['"](.+)['"]/);
			errors.push({
				type: 'notFound' as any,
				message: fileMatch ? `文件未找到: ${fileMatch[1]}` : '文件或命令未找到',
				raw: output,
			});
		}

		return errors;
	}
}
