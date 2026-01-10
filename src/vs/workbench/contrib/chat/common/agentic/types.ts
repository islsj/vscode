/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../base/common/uri.js';
import { Event } from '../../../../../base/common/event.js';

/**
 * 任务意图类型
 */
export const enum TaskIntentType {
	/** 代码分析 */
	Analyze = 'analyze',
	/** 代码编辑 */
	Edit = 'edit',
	/** 代码重构 */
	Refactor = 'refactor',
	/** 生成代码 */
	Generate = 'generate',
	/** 修复问题 */
	Fix = 'fix',
	/** 测试相关 */
	Test = 'test',
	/** 终端命令 */
	Terminal = 'terminal',
	/** 文档生成 */
	Document = 'document',
	/** 问答 */
	QA = 'qa',
}

/**
 * 任务意图
 */
export interface ITaskIntent {
	readonly type: TaskIntentType;
	readonly description: string;
	readonly confidence: number; // 0-1
	readonly targetFiles?: URI[];
	readonly keywords: string[];
}

/**
 * 执行步骤类型
 */
export const enum StepType {
	/** 分析代码 */
	Analyze = 'analyze',
	/** 编辑文件 */
	Edit = 'edit',
	/** 执行终端命令 */
	Terminal = 'terminal',
	/** 验证结果 */
	Verify = 'verify',
	/** 用户确认 */
	Confirm = 'confirm',
	/** 搜索代码 */
	Search = 'search',
	/** 读取文件 */
	Read = 'read',
}

/**
 * 步骤状态
 */
export const enum StepStatus {
	Pending = 'pending',
	InProgress = 'in_progress',
	Completed = 'completed',
	Failed = 'failed',
	Skipped = 'skipped',
	WaitingConfirmation = 'waiting_confirmation',
}

/**
 * 风险级别
 */
export const enum RiskLevel {
	Low = 'low',
	Medium = 'medium',
	High = 'high',
}

/**
 * 执行步骤
 */
export interface IExecutionStep {
	readonly id: string;
	readonly type: StepType;
	readonly description: string;
	readonly dependencies: string[]; // 依赖的步骤 ID
	readonly requiresConfirmation: boolean;
	readonly riskLevel: RiskLevel;
	readonly estimatedDurationMs: number;
	readonly metadata?: Record<string, unknown>;
}

/**
 * 步骤执行结果
 */
export interface IStepResult {
	readonly stepId: string;
	readonly status: StepStatus;
	readonly output?: string;
	readonly error?: string;
	readonly duration: number;
	readonly changes?: IFileChange[];
}

/**
 * 文件变更
 */
export interface IFileChange {
	readonly uri: URI;
	readonly type: 'create' | 'modify' | 'delete';
	readonly beforeContent?: string;
	readonly afterContent?: string;
}

/**
 * 检查点
 */
export interface ICheckpoint {
	readonly id: string;
	readonly stepId: string;
	readonly timestamp: number;
	readonly fileSnapshots: Map<string, string>; // URI -> content
	readonly description: string;
}

/**
 * 回滚策略
 */
export const enum RollbackStrategy {
	/** 全部回滚 */
	Full = 'full',
	/** 回滚到最近检查点 */
	ToCheckpoint = 'to_checkpoint',
	/** 按步骤回滚 */
	StepByStep = 'step_by_step',
}

/**
 * 执行计划
 */
export interface IExecutionPlan {
	readonly id: string;
	readonly intent: ITaskIntent;
	readonly steps: IExecutionStep[];
	readonly checkpointPolicy: CheckpointPolicy;
	readonly rollbackStrategy: RollbackStrategy;
	readonly createdAt: number;
	readonly estimatedTotalDuration: number;
}

/**
 * 检查点策略
 */
export interface CheckpointPolicy {
	/** 每 N 步创建检查点 */
	readonly everyNSteps: number;
	/** 高风险操作前创建检查点 */
	readonly beforeHighRisk: boolean;
	/** 文件编辑前创建检查点 */
	readonly beforeEdit: boolean;
}

/**
 * 执行状态
 */
export interface IExecutionState {
	readonly planId: string;
	readonly currentStepIndex: number;
	readonly status: 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
	readonly stepResults: IStepResult[];
	readonly checkpoints: ICheckpoint[];
	readonly startTime: number;
	readonly endTime?: number;
}

/**
 * 计划变更事件
 */
export interface IPlanChangeEvent {
	readonly planId: string;
	readonly type: 'step_added' | 'step_removed' | 'step_modified' | 'reordered';
	readonly affectedSteps: string[];
}

/**
 * 执行进度事件
 */
export interface IExecutionProgressEvent {
	readonly planId: string;
	readonly stepId: string;
	readonly status: StepStatus;
	readonly progress?: number; // 0-100
	readonly message?: string;
}

/**
 * 任务规划器服务接口
 */
export interface ITaskPlannerService {
	readonly _serviceBrand: undefined;

	readonly onDidCreatePlan: Event<IExecutionPlan>;
	readonly onDidChangePlan: Event<IPlanChangeEvent>;

	/**
	 * 分析用户输入，提取任务意图
	 */
	analyzeIntent(userInput: string, context?: ITaskContext): Promise<ITaskIntent>;

	/**
	 * 将任务意图分解为执行计划
	 */
	createPlan(intent: ITaskIntent, context?: ITaskContext): Promise<IExecutionPlan>;

	/**
	 * 根据执行结果动态调整计划
	 */
	adjustPlan(plan: IExecutionPlan, stepResult: IStepResult): Promise<IExecutionPlan>;

	/**
	 * 估算任务复杂度
	 */
	estimateComplexity(intent: ITaskIntent): Promise<TaskComplexity>;
}

/**
 * 任务上下文
 */
export interface ITaskContext {
	readonly workspaceRoot?: URI;
	readonly activeFile?: URI;
	readonly selectedText?: string;
	readonly recentFiles?: URI[];
	readonly projectType?: string;
}

/**
 * 任务复杂度
 */
export interface TaskComplexity {
	readonly level: 'simple' | 'moderate' | 'complex';
	readonly estimatedSteps: number;
	readonly estimatedDuration: number;
	readonly requiresMultiFile: boolean;
	readonly requiresTerminal: boolean;
}

/**
 * 执行追踪器服务接口
 */
export interface IExecutionTrackerService {
	readonly _serviceBrand: undefined;

	readonly onDidChangeState: Event<IExecutionState>;
	readonly onDidProgress: Event<IExecutionProgressEvent>;

	/**
	 * 开始执行计划
	 */
	startExecution(plan: IExecutionPlan): Promise<string>; // 返回执行 ID

	/**
	 * 暂停执行
	 */
	pauseExecution(executionId: string): Promise<void>;

	/**
	 * 恢复执行
	 */
	resumeExecution(executionId: string): Promise<void>;

	/**
	 * 取消执行
	 */
	cancelExecution(executionId: string): Promise<void>;

	/**
	 * 获取执行状态
	 */
	getExecutionState(executionId: string): IExecutionState | undefined;

	/**
	 * 获取所有活跃执行
	 */
	getActiveExecutions(): IExecutionState[];
}

/**
 * 步骤执行器服务接口
 */
export interface IStepExecutorService {
	readonly _serviceBrand: undefined;

	/**
	 * 执行单个步骤
	 */
	executeStep(step: IExecutionStep, context: IStepExecutionContext): Promise<IStepResult>;

	/**
	 * 检查步骤是否可执行
	 */
	canExecute(step: IExecutionStep, context: IStepExecutionContext): Promise<boolean>;

	/**
	 * 预估步骤执行时间
	 */
	estimateDuration(step: IExecutionStep): Promise<number>;
}

/**
 * 步骤执行上下文
 */
export interface IStepExecutionContext {
	readonly planId: string;
	readonly executionId: string;
	readonly previousResults: IStepResult[];
	readonly workspaceRoot?: URI;
	readonly variables: Map<string, unknown>;
}

/**
 * 回滚管理器服务接口
 */
export interface IRollbackManagerService {
	readonly _serviceBrand: undefined;

	/**
	 * 创建检查点
	 */
	createCheckpoint(executionId: string, stepId: string, description: string): Promise<ICheckpoint>;

	/**
	 * 回滚到检查点
	 */
	rollbackToCheckpoint(checkpointId: string): Promise<void>;

	/**
	 * 回滚最近的步骤
	 */
	rollbackLastStep(executionId: string): Promise<void>;

	/**
	 * 完全回滚
	 */
	rollbackAll(executionId: string): Promise<void>;

	/**
	 * 获取检查点列表
	 */
	getCheckpoints(executionId: string): ICheckpoint[];

	/**
	 * 清理检查点
	 */
	clearCheckpoints(executionId: string): Promise<void>;
}
