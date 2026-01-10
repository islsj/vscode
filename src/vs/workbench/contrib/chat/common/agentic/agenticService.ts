/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import {
	ITaskPlannerService as ITaskPlannerServiceType,
	IExecutionTrackerService as IExecutionTrackerServiceType,
	IStepExecutorService as IStepExecutorServiceType,
	IRollbackManagerService as IRollbackManagerServiceType,
	IExecutionState,
	IExecutionProgressEvent,
	ITaskContext,
	TaskComplexity,
} from './types.js';
import { ITaskPlannerService } from './taskPlanner.js';
import { IExecutionTrackerService } from './executionTracker.js';
import { IStepExecutorService } from './stepExecutor.js';
import { IRollbackManagerService } from './rollbackManager.js';

export const IAgenticService = createDecorator<IAgenticService>('agenticService');

/**
 * Agentic 服务事件
 */
export interface IAgenticTaskEvent {
	readonly type: 'started' | 'progress' | 'completed' | 'failed' | 'cancelled';
	readonly taskId: string;
	readonly message?: string;
	readonly progress?: number;
}

/**
 * Agentic 服务接口 - 统一入口
 */
export interface IAgenticService {
	readonly _serviceBrand: undefined;

	readonly onDidTaskEvent: Event<IAgenticTaskEvent>;
	readonly onDidProgressChange: Event<IExecutionProgressEvent>;

	/**
	 * 执行 Agentic 任务
	 */
	executeTask(userInput: string, context?: ITaskContext): Promise<string>;

	/**
	 * 获取任务复杂度估算
	 */
	estimateTask(userInput: string): Promise<TaskComplexity>;

	/**
	 * 暂停任务
	 */
	pauseTask(taskId: string): Promise<void>;

	/**
	 * 恢复任务
	 */
	resumeTask(taskId: string): Promise<void>;

	/**
	 * 取消任务
	 */
	cancelTask(taskId: string): Promise<void>;

	/**
	 * 回滚任务
	 */
	rollbackTask(taskId: string): Promise<void>;

	/**
	 * 获取任务状态
	 */
	getTaskState(taskId: string): IExecutionState | undefined;

	/**
	 * 获取活跃任务
	 */
	getActiveTasks(): IExecutionState[];

	/**
	 * 是否有活跃任务
	 */
	hasActiveTasks(): boolean;
}

/**
 * Agentic 服务实现
 */
export class AgenticService extends Disposable implements IAgenticService {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidTaskEvent = this._register(new Emitter<IAgenticTaskEvent>());
	readonly onDidTaskEvent: Event<IAgenticTaskEvent> = this._onDidTaskEvent.event;

	private readonly _onDidProgressChange = this._register(new Emitter<IExecutionProgressEvent>());
	readonly onDidProgressChange: Event<IExecutionProgressEvent> = this._onDidProgressChange.event;

	private readonly taskToExecution = new Map<string, string>(); // taskId -> executionId

	constructor(
		@ILogService private readonly logService: ILogService,
		@ITaskPlannerService private readonly taskPlanner: ITaskPlannerServiceType,
		@IExecutionTrackerService private readonly executionTracker: IExecutionTrackerServiceType,
		@IStepExecutorService _stepExecutor: IStepExecutorServiceType,
		@IRollbackManagerService private readonly rollbackManager: IRollbackManagerServiceType,
	) {
		super();

		// 监听执行进度事件
		this._register(this.executionTracker.onDidProgress(event => {
			this._onDidProgressChange.fire(event);
		}));

		// 监听执行状态变化
		this._register(this.executionTracker.onDidChangeState(state => {
			const taskId = this.findTaskId(state.planId);
			if (taskId) {
				this.handleStateChange(taskId, state);
			}
		}));

		this.logService.info('[AgenticService] Service initialized');
	}

	async executeTask(userInput: string, context?: ITaskContext): Promise<string> {
		this.logService.info(`[AgenticService] Starting task: "${userInput.substring(0, 100)}..."`);

		try {
			// 1. 分析意图
			const intent = await this.taskPlanner.analyzeIntent(userInput, context);
			this.logService.info(`[AgenticService] Intent analyzed: ${intent.type}, confidence: ${intent.confidence}`);

			// 2. 创建执行计划
			const plan = await this.taskPlanner.createPlan(intent, context);
			this.logService.info(`[AgenticService] Plan created: ${plan.steps.length} steps`);

			// 3. 开始执行
			const executionId = await this.executionTracker.startExecution(plan);

			// 记录任务ID映射
			const taskId = plan.id;
			this.taskToExecution.set(taskId, executionId);

			// 发送开始事件
			this._onDidTaskEvent.fire({
				type: 'started',
				taskId,
				message: `开始执行任务: ${intent.description.substring(0, 50)}...`,
			});

			return taskId;
		} catch (error) {
			this.logService.error('[AgenticService] Task execution failed:', error);
			throw error;
		}
	}

	async estimateTask(userInput: string): Promise<TaskComplexity> {
		const intent = await this.taskPlanner.analyzeIntent(userInput);
		return this.taskPlanner.estimateComplexity(intent);
	}

	async pauseTask(taskId: string): Promise<void> {
		const executionId = this.taskToExecution.get(taskId);
		if (!executionId) {
			throw new Error(`Task not found: ${taskId}`);
		}

		await this.executionTracker.pauseExecution(executionId);

		this._onDidTaskEvent.fire({
			type: 'progress',
			taskId,
			message: '任务已暂停',
		});
	}

	async resumeTask(taskId: string): Promise<void> {
		const executionId = this.taskToExecution.get(taskId);
		if (!executionId) {
			throw new Error(`Task not found: ${taskId}`);
		}

		await this.executionTracker.resumeExecution(executionId);

		this._onDidTaskEvent.fire({
			type: 'progress',
			taskId,
			message: '任务已恢复',
		});
	}

	async cancelTask(taskId: string): Promise<void> {
		const executionId = this.taskToExecution.get(taskId);
		if (!executionId) {
			throw new Error(`Task not found: ${taskId}`);
		}

		await this.executionTracker.cancelExecution(executionId);

		this._onDidTaskEvent.fire({
			type: 'cancelled',
			taskId,
			message: '任务已取消',
		});
	}

	async rollbackTask(taskId: string): Promise<void> {
		const executionId = this.taskToExecution.get(taskId);
		if (!executionId) {
			throw new Error(`Task not found: ${taskId}`);
		}

		await this.rollbackManager.rollbackAll(executionId);

		this._onDidTaskEvent.fire({
			type: 'progress',
			taskId,
			message: '任务已回滚',
		});
	}

	getTaskState(taskId: string): IExecutionState | undefined {
		const executionId = this.taskToExecution.get(taskId);
		if (!executionId) {
			return undefined;
		}

		return this.executionTracker.getExecutionState(executionId);
	}

	getActiveTasks(): IExecutionState[] {
		return this.executionTracker.getActiveExecutions();
	}

	hasActiveTasks(): boolean {
		return this.getActiveTasks().length > 0;
	}

	private findTaskId(planId: string): string | undefined {
		for (const [taskId, execId] of this.taskToExecution) {
			const state = this.executionTracker.getExecutionState(execId);
			if (state?.planId === planId) {
				return taskId;
			}
		}
		return undefined;
	}

	private handleStateChange(taskId: string, state: IExecutionState): void {
		switch (state.status) {
			case 'completed':
				this._onDidTaskEvent.fire({
					type: 'completed',
					taskId,
					message: '任务执行完成',
					progress: 100,
				});
				break;

			case 'failed':
				const lastResult = state.stepResults[state.stepResults.length - 1];
				this._onDidTaskEvent.fire({
					type: 'failed',
					taskId,
					message: lastResult?.error || '任务执行失败',
				});
				break;

			case 'cancelled':
				this._onDidTaskEvent.fire({
					type: 'cancelled',
					taskId,
					message: '任务已取消',
				});
				break;

			case 'running':
			case 'paused':
				// 进度更新由 onDidProgress 处理
				break;
		}
	}
}
