/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../base/common/uri.js';
import { IRange } from '../../../../../editor/common/core/range.js';
import { Event } from '../../../../../base/common/event.js';

/**
 * 错误类型
 */
export enum ErrorType {
	TypeScript = 'typescript',
	ESLint = 'eslint',
	Runtime = 'runtime',
	TestFailure = 'test',
	BuildFailure = 'build',
	Import = 'import',
	Syntax = 'syntax',
	Other = 'other',
}

/**
 * 错误严重程度
 */
export enum ErrorSeverity {
	Error = 'error',
	Warning = 'warning',
	Info = 'info',
	Hint = 'hint',
}

/**
 * 检测到的错误
 */
export interface IDetectedError {
	readonly id: string;
	readonly type: ErrorType;
	readonly severity: ErrorSeverity;
	readonly message: string;
	readonly code?: string;
	readonly uri: URI;
	readonly range: IRange;
	readonly source?: string;
	readonly relatedInformation?: IRelatedErrorInfo[];
}

/**
 * 相关错误信息
 */
export interface IRelatedErrorInfo {
	readonly uri: URI;
	readonly range: IRange;
	readonly message: string;
}

/**
 * 错误分析结果
 */
export interface IErrorAnalysis {
	readonly error: IDetectedError;
	readonly rootCause: string;
	readonly category: ErrorCategory;
	readonly possibleFixes: string[];
	readonly relatedFiles: URI[];
	readonly confidence: number;
}

/**
 * 错误类别（用于分类处理）
 */
export enum ErrorCategory {
	MissingImport = 'missingImport',
	TypeMismatch = 'typeMismatch',
	UndefinedVariable = 'undefinedVariable',
	UnusedCode = 'unusedCode',
	SyntaxError = 'syntaxError',
	MissingProperty = 'missingProperty',
	WrongArgumentCount = 'wrongArgumentCount',
	AsyncAwait = 'asyncAwait',
	NullReference = 'nullReference',
	Other = 'other',
}

/**
 * 修复方案
 */
export interface IFixProposal {
	readonly id: string;
	readonly errorId: string;
	readonly description: string;
	readonly confidence: number;
	readonly edits: IFixEdit[];
	readonly commands?: string[];
	readonly sideEffects?: string[];
	readonly autoApplicable: boolean;
}

/**
 * 修复编辑
 */
export interface IFixEdit {
	readonly uri: URI;
	readonly range: IRange;
	readonly newText: string;
}

/**
 * 修复结果
 */
export interface IFixResult {
	readonly success: boolean;
	readonly proposal: IFixProposal;
	readonly appliedEdits: IFixEdit[];
	readonly error?: string;
	readonly verificationPassed?: boolean;
}

/**
 * 批量修复结果
 */
export interface IFixAllResult {
	readonly totalErrors: number;
	readonly fixedErrors: number;
	readonly failedErrors: number;
	readonly results: IFixResult[];
}

// ============== 服务接口 ==============

/**
 * 错误检测服务接口
 */
export interface IErrorDetectorService {
	readonly _serviceBrand: undefined;

	readonly onErrorsChanged: Event<IDetectedError[]>;

	detectErrors(): Promise<IDetectedError[]>;
	getErrorsForFile(uri: URI): Promise<IDetectedError[]>;
	getErrorByCode(code: string): Promise<IDetectedError[]>;
	clearErrors(): void;
}

/**
 * 修复生成服务接口
 */
export interface IFixGeneratorService {
	readonly _serviceBrand: undefined;

	generateFixes(error: IDetectedError): Promise<IFixProposal[]>;
	generateFixesForAnalysis(analysis: IErrorAnalysis): Promise<IFixProposal[]>;
	canAutoFix(error: IDetectedError): boolean;
}

/**
 * 修复验证服务接口
 */
export interface IFixVerifierService {
	readonly _serviceBrand: undefined;

	verifyFix(result: IFixResult): Promise<boolean>;
	previewFix(proposal: IFixProposal): Promise<{ uri: URI; before: string; after: string }[]>;
}

/**
 * 错误修复服务接口（统一入口）
 */
export interface IErrorFixService {
	readonly _serviceBrand: undefined;

	readonly onFixApplied: Event<IFixResult>;

	detectErrors(): Promise<IDetectedError[]>;
	analyzeError(error: IDetectedError): Promise<IErrorAnalysis>;
	generateFixes(error: IDetectedError): Promise<IFixProposal[]>;
	applyFix(proposal: IFixProposal): Promise<IFixResult>;
	verifyFix(result: IFixResult): Promise<boolean>;
	fixAll(): Promise<IFixAllResult>;
	fixError(errorId: string): Promise<IFixResult | undefined>;
}
