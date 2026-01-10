/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../base/common/uri.js';
import { IRange } from '../../../../../editor/common/core/range.js';
import { Event } from '../../../../../base/common/event.js';

/**
 * 符号引用
 */
export interface ISymbolReference {
	readonly uri: URI;
	readonly range: IRange;
	readonly kind: SymbolReferenceKind;
	readonly context?: string;
}

/**
 * 符号引用类型
 */
export enum SymbolReferenceKind {
	Definition = 'definition',
	Declaration = 'declaration',
	Implementation = 'implementation',
	Reference = 'reference',
	Import = 'import',
	Export = 'export',
}

/**
 * 重命名影响分析
 */
export interface IRenameImpact {
	readonly oldName: string;
	readonly newName: string;
	readonly affectedFiles: URI[];
	readonly totalReferences: number;
	readonly references: ISymbolReference[];
	readonly riskLevel: RiskLevel;
	readonly warnings: string[];
}

/**
 * 风险级别
 */
export enum RiskLevel {
	Low = 'low',
	Medium = 'medium',
	High = 'high',
}

/**
 * 依赖图
 */
export interface IDependencyGraph {
	readonly nodes: IDependencyNode[];
	readonly edges: IDependencyEdge[];
}

/**
 * 依赖节点
 */
export interface IDependencyNode {
	readonly id: string;
	readonly uri: URI;
	readonly name: string;
	readonly kind: 'file' | 'class' | 'function' | 'variable' | 'interface' | 'type';
}

/**
 * 依赖边
 */
export interface IDependencyEdge {
	readonly from: string;
	readonly to: string;
	readonly kind: 'imports' | 'exports' | 'extends' | 'implements' | 'uses';
}

/**
 * 重构意图
 */
export interface IRefactorIntent {
	readonly type: RefactorType;
	readonly targetSymbol?: string;
	readonly targetUri?: URI;
	readonly newName?: string;
	readonly description: string;
}

/**
 * 重构类型
 */
export enum RefactorType {
	Rename = 'rename',
	Move = 'move',
	Extract = 'extract',
	Inline = 'inline',
	ChangeSignature = 'changeSignature',
	AddParameter = 'addParameter',
	RemoveParameter = 'removeParameter',
}

/**
 * 重构计划
 */
export interface IRefactorPlan {
	readonly id: string;
	readonly intent: IRefactorIntent;
	readonly steps: IRefactorStep[];
	readonly estimatedChanges: number;
	readonly riskLevel: RiskLevel;
	readonly warnings: string[];
}

/**
 * 重构步骤
 */
export interface IRefactorStep {
	readonly id: string;
	readonly description: string;
	readonly edits: IFileEdit[];
	readonly order: number;
	readonly canFail: boolean;
}

/**
 * 文件编辑
 */
export interface IFileEdit {
	readonly uri: URI;
	readonly edits: ITextEdit[];
	readonly isNewFile?: boolean;
	readonly isDelete?: boolean;
	readonly newUri?: URI;
}

/**
 * 文本编辑
 */
export interface ITextEdit {
	readonly range: IRange;
	readonly newText: string;
}

/**
 * 重构结果
 */
export interface IRefactorResult {
	readonly success: boolean;
	readonly plan: IRefactorPlan;
	readonly appliedEdits: IFileEdit[];
	readonly failedEdits: IFileEdit[];
	readonly error?: string;
}

/**
 * 重构预览
 */
export interface IRefactorPreview {
	readonly plan: IRefactorPlan;
	readonly files: IFilePreview[];
	readonly totalChanges: number;
	readonly riskLevel: RiskLevel;
	readonly warnings: string[];
}

/**
 * 文件预览
 */
export interface IFilePreview {
	readonly uri: URI;
	readonly originalContent: string;
	readonly newContent: string;
	readonly changeCount: number;
	readonly isNewFile: boolean;
	readonly isDelete: boolean;
}

/**
 * 编辑事务
 */
export interface IEditTransaction {
	readonly id: string;
	readonly startTime: number;
	edits: IFileEdit[];
	status: TransactionStatus;
}

/**
 * 事务状态
 */
export enum TransactionStatus {
	Pending = 'pending',
	InProgress = 'inProgress',
	Committed = 'committed',
	RolledBack = 'rolledBack',
	Failed = 'failed',
}

/**
 * 事务结果
 */
export interface ITransactionResult {
	readonly transaction: IEditTransaction;
	readonly success: boolean;
	readonly appliedEdits: IFileEdit[];
	readonly error?: string;
}

/**
 * 冲突信息
 */
export interface IEditConflict {
	readonly uri: URI;
	readonly conflictingEdits: ITextEdit[];
	readonly reason: string;
}

// ============== 服务接口 ==============

/**
 * 符号追踪服务接口
 */
export interface ISymbolTrackerService {
	readonly _serviceBrand: undefined;

	findReferences(symbol: string, scope?: URI[]): Promise<ISymbolReference[]>;
	analyzeRenameImpact(oldName: string, newName: string, scope?: URI[]): Promise<IRenameImpact>;
	getDependencyGraph(uri: URI): Promise<IDependencyGraph>;
	findDefinition(symbol: string, fromUri: URI): Promise<ISymbolReference | undefined>;
}

/**
 * 重构协调服务接口
 */
export interface IRefactorCoordinatorService {
	readonly _serviceBrand: undefined;

	readonly onRefactorStart: Event<IRefactorPlan>;
	readonly onRefactorProgress: Event<{ plan: IRefactorPlan; progress: number }>;
	readonly onRefactorComplete: Event<IRefactorResult>;

	planRefactor(intent: IRefactorIntent): Promise<IRefactorPlan>;
	executeRefactor(plan: IRefactorPlan): Promise<IRefactorResult>;
	previewRefactor(plan: IRefactorPlan): Promise<IRefactorPreview>;
	cancelRefactor(planId: string): Promise<void>;
}

/**
 * 事务管理服务接口
 */
export interface ITransactionManagerService {
	readonly _serviceBrand: undefined;

	beginTransaction(): IEditTransaction;
	addEdit(transaction: IEditTransaction, edit: IFileEdit): void;
	commit(transaction: IEditTransaction): Promise<ITransactionResult>;
	rollback(transaction: IEditTransaction): Promise<void>;
	detectConflicts(transaction: IEditTransaction): Promise<IEditConflict[]>;
}

/**
 * 多文件编辑服务接口（统一入口）
 */
export interface IMultiFileEditService {
	readonly _serviceBrand: undefined;

	executeRefactor(intent: IRefactorIntent): Promise<IRefactorResult>;
	previewRefactor(intent: IRefactorIntent): Promise<IRefactorPreview>;
	batchEdit(edits: IFileEdit[]): Promise<ITransactionResult>;
	renameSymbol(oldName: string, newName: string, scope?: URI[]): Promise<IRefactorResult>;
}
