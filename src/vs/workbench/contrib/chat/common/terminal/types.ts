/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../base/common/uri.js';
import { Event } from '../../../../../base/common/event.js';
import { CancellationToken } from '../../../../../base/common/cancellation.js';

/**
 * 命令风险级别
 */
export enum CommandRiskLevel {
	Safe = 'safe',
	NeedsConfirm = 'confirm',
	Dangerous = 'dangerous',
	Blocked = 'blocked',
}

/**
 * 命令类型
 */
export enum CommandType {
	PackageManager = 'packageManager',
	Git = 'git',
	FileSystem = 'fileSystem',
	Build = 'build',
	Test = 'test',
	Run = 'run',
	Other = 'other',
}

/**
 * 命令执行选项
 */
export interface IExecuteOptions {
	readonly cwd?: URI;
	readonly env?: Record<string, string>;
	readonly timeout?: number;
	readonly shell?: string;
	readonly autoConfirm?: boolean;
}

/**
 * 命令执行结果
 */
export interface ICommandResult {
	readonly command: string;
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly duration: number;
	readonly success: boolean;
	readonly errors: ITerminalError[];
}

/**
 * 终端错误
 */
export interface ITerminalError {
	readonly type: TerminalErrorType;
	readonly message: string;
	readonly file?: URI;
	readonly line?: number;
	readonly column?: number;
	readonly code?: string;
	readonly raw: string;
}

/**
 * 终端错误类型
 */
export enum TerminalErrorType {
	Compilation = 'compilation',
	Runtime = 'runtime',
	Permission = 'permission',
	NotFound = 'notFound',
	Network = 'network',
	Timeout = 'timeout',
	Unknown = 'unknown',
}

/**
 * 错误分析结果
 */
export interface IErrorAnalysis {
	readonly error: ITerminalError;
	readonly cause: string;
	readonly possibleFixes: string[];
	readonly relatedFiles: URI[];
	readonly confidence: number;
}

/**
 * 修复建议
 */
export interface IFixSuggestion {
	readonly description: string;
	readonly commands?: string[];
	readonly fileEdits?: ITerminalFileEdit[];
	readonly confidence: number;
	readonly autoApplicable: boolean;
}

/**
 * 终端文件编辑
 */
export interface ITerminalFileEdit {
	readonly uri: URI;
	readonly content: string;
	readonly isReplace: boolean;
}

/**
 * 修复结果
 */
export interface IFixResult {
	readonly success: boolean;
	readonly appliedFix: IFixSuggestion;
	readonly output?: string;
	readonly error?: string;
}

/**
 * 命令风险评估结果
 */
export interface IRiskAssessment {
	readonly command: string;
	readonly riskLevel: CommandRiskLevel;
	readonly type: CommandType;
	readonly warnings: string[];
	readonly safeToAutoRun: boolean;
	readonly requiresConfirmation: boolean;
	readonly blockedReason?: string;
}

// ============== 服务接口 ==============

/**
 * 命令执行服务接口
 */
export interface ICommandExecutorService {
	readonly _serviceBrand: undefined;

	readonly onCommandStart: Event<string>;
	readonly onCommandOutput: Event<{ command: string; output: string }>;
	readonly onCommandComplete: Event<ICommandResult>;

	execute(command: string, options?: IExecuteOptions, token?: CancellationToken): Promise<ICommandResult>;
	cancel(executionId: string): Promise<void>;
	getRunningCommands(): string[];
}

/**
 * 风险评估服务接口
 */
export interface IRiskAssessorService {
	readonly _serviceBrand: undefined;

	assessRisk(command: string): IRiskAssessment;
	isCommandSafe(command: string): boolean;
	isCommandBlocked(command: string): boolean;
	getCommandType(command: string): CommandType;
}

/**
 * 终端错误分析服务接口
 */
export interface ITerminalErrorAnalyzerService {
	readonly _serviceBrand: undefined;

	parseErrors(output: string): ITerminalError[];
	analyzeError(error: ITerminalError): Promise<IErrorAnalysis>;
	suggestFixes(analysis: IErrorAnalysis): Promise<IFixSuggestion[]>;
}

/**
 * 自动修复服务接口
 */
export interface IAutoFixerService {
	readonly _serviceBrand: undefined;

	autoFix(error: ITerminalError): Promise<IFixResult>;
	verifyFix(result: IFixResult): Promise<boolean>;
	applyFix(suggestion: IFixSuggestion): Promise<IFixResult>;
}

/**
 * 终端集成服务接口（统一入口）
 */
export interface ITerminalIntegrationService {
	readonly _serviceBrand: undefined;

	executeCommand(command: string, options?: IExecuteOptions): Promise<ICommandResult>;
	executeAndFix(command: string, options?: IExecuteOptions): Promise<ICommandResult>;
	analyzeLastError(): Promise<IErrorAnalysis | undefined>;
	suggestFixes(): Promise<IFixSuggestion[]>;
	autoFixErrors(): Promise<IFixResult[]>;
}
