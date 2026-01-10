/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import {
	IExecutionTrackerService as IExecutionTrackerServiceType,
	IExecutionState,
	IExecutionProgressEvent,
	IExecutionPlan,
	IStepResult,
	StepStatus,
	IStepExecutorService,
	IRollbackManagerService,
	IStepExecutionContext,
	RiskLevel,
} from './types.js';

export const IExecutionTrackerService = createDecorator<IExecutionTrackerServiceType>('executionTrackerService');

/**
 * 执行追踪器实现
 */
export class ExecutionTrackerService extends Disposable implements IExecutionTrackerServiceType {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeState = this._register(new Emitter<IExecutionState>());
	readonly onDidChangeState: Event<IExecutionState> = this._onDidChangeState.event;

	private readonly _onDidProgress = this._register(new Emitter<IExecutionProgressEvent>());
	readonly onDidProgress: Event<IExecutionProgressEvent> = this._onDidProgress.event;

	private readonly executions = new Map<string, ExecutionContext>();

	constructor(
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this.logService.info('[ExecutionTracker] Service initialized');
	}

	async startExecution(plan: IExecutionPlan): Promise<string> {
		const executionId = generateUuid();
		this.logService.info(`[ExecutionTracker] Starting execution ${executionId} for plan ${plan.id}`);

		const context = new ExecutionContext(
			executionId,
			plan,
			this.logService,
			(state) => this._onDidChangeState.fire(state),
			(progress) => this._onDidProgress.fire(progress),
		);

		this.executions.set(executionId, context);

		// 开始执行（异步）
		context.start().catch(error => {
			this.logService.error(`[ExecutionTracker] Execution ${executionId} failed:`, error);
		});

		return executionId;
	}

	async pauseExecution(executionId: string): Promise<void> {
		const context = this.executions.get(executionId);
		if (!context) {
			throw new Error(`Execution not found: ${executionId}`);
		}

		this.logService.info(`[ExecutionTracker] Pausing execution ${executionId}`);
		context.pause();
	}

	async resumeExecution(executionId: string): Promise<void> {
		const context = this.executions.get(executionId);
		if (!context) {
			throw new Error(`Execution not found: ${executionId}`);
		}

		this.logService.info(`[ExecutionTracker] Resuming execution ${executionId}`);
		context.resume();
	}

	async cancelExecution(executionId: string): Promise<void> {
		const context = this.executions.get(executionId);
		if (!context) {
			throw new Error(`Execution not found: ${executionId}`);
		}

		this.logService.info(`[ExecutionTracker] Cancelling execution ${executionId}`);
		context.cancel();
	}

	getExecutionState(executionId: string): IExecutionState | undefined {
		return this.executions.get(executionId)?.getState();
	}

	getActiveExecutions(): IExecutionState[] {
		return Array.from(this.executions.values())
			.map(c => c.getState())
			.filter(s => s.status === 'running' || s.status === 'paused');
	}

	/**
	 * 注入执行器和回滚管理器（用于依赖注入）
	 */
	setExecutor(executor: IStepExecutorService): void {
		for (const context of this.executions.values()) {
			context.setExecutor(executor);
		}
	}

	setRollbackManager(rollbackManager: IRollbackManagerService): void {
		for (const context of this.executions.values()) {
			context.setRollbackManager(rollbackManager);
		}
	}
}

/**
 * 单次执行的上下文
 */
class ExecutionContext {
	private state: IExecutionState;
	private isPaused = false;
	private isCancelled = false;
	private executor?: IStepExecutorService;
	private rollbackManager?: IRollbackManagerService;
	private readonly variables = new Map<string, unknown>();

	constructor(
		private readonly executionId: string,
		private readonly plan: IExecutionPlan,
		private readonly logService: ILogService,
		private readonly onStateChange: (state: IExecutionState) => void,
		private readonly onProgress: (progress: IExecutionProgressEvent) => void,
	) {
		this.state = {
			planId: plan.id,
			currentStepIndex: 0,
			status: 'running',
			stepResults: [],
			checkpoints: [],
			startTime: Date.now(),
		};
	}

	getState(): IExecutionState {
		return { ...this.state };
	}

	setExecutor(executor: IStepExecutorService): void {
		this.executor = executor;
	}

	setRollbackManager(rollbackManager: IRollbackManagerService): void {
		this.rollbackManager = rollbackManager;
	}

	async start(): Promise<void> {
		this.logService.info(`[ExecutionContext] Starting execution of ${this.plan.steps.length} steps`);

		try {
			for (let i = 0; i < this.plan.steps.length; i++) {
				if (this.isCancelled) {
					this.updateState({ status: 'cancelled', endTime: Date.now() });
					break;
				}

				while (this.isPaused) {
					await this.sleep(100);
					if (this.isCancelled) {
						this.updateState({ status: 'cancelled', endTime: Date.now() });
						return;
					}
				}

				const step = this.plan.steps[i];
				this.updateState({ currentStepIndex: i });

				// 检查依赖是否满足
				const dependenciesMet = this.checkDependencies(step.dependencies);
				if (!dependenciesMet) {
					this.logService.warn(`[ExecutionContext] Step ${step.id} dependencies not met, skipping`);
					const skipResult: IStepResult = {
						stepId: step.id,
						status: StepStatus.Skipped,
						duration: 0,
					};
					this.addStepResult(skipResult);
					continue;
				}

				// 是否需要创建检查点
				if (this.shouldCreateCheckpoint(i, step.riskLevel)) {
					await this.createCheckpoint(step.id, `Before step: ${step.description}`);
				}

				// 如果需要用户确认
				if (step.requiresConfirmation) {
					this.emitProgress(step.id, StepStatus.WaitingConfirmation, undefined, '等待用户确认');
					// TODO: 实现用户确认机制
					// 暂时跳过确认
				}

				// 执行步骤
				this.emitProgress(step.id, StepStatus.InProgress, 0, `正在执行: ${step.description}`);

				const result = await this.executeStep(step, i);
				this.addStepResult(result);

				if (result.status === StepStatus.Failed) {
					this.logService.error(`[ExecutionContext] Step ${step.id} failed: ${result.error}`);
					this.updateState({ status: 'failed', endTime: Date.now() });
					return;
				}

				this.emitProgress(step.id, StepStatus.Completed, 100, `完成: ${step.description}`);
			}

			if (!this.isCancelled) {
				this.updateState({ status: 'completed', endTime: Date.now() });
				this.logService.info(`[ExecutionContext] Execution completed successfully`);
			}
		} catch (error) {
			this.logService.error(`[ExecutionContext] Execution error:`, error);
			this.updateState({ status: 'failed', endTime: Date.now() });
		}
	}

	pause(): void {
		this.isPaused = true;
		this.updateState({ status: 'paused' });
	}

	resume(): void {
		this.isPaused = false;
		this.updateState({ status: 'running' });
	}

	cancel(): void {
		this.isCancelled = true;
	}

	private async executeStep(step: typeof this.plan.steps[0], index: number): Promise<IStepResult> {
		const startTime = Date.now();

		try {
			if (this.executor) {
				const context: IStepExecutionContext = {
					planId: this.plan.id,
					executionId: this.executionId,
					previousResults: this.state.stepResults,
					variables: this.variables,
				};

				return await this.executor.executeStep(step, context);
			}

			// 默认模拟执行
			await this.sleep(step.estimatedDurationMs || 1000);

			return {
				stepId: step.id,
				status: StepStatus.Completed,
				output: `Step ${step.description} completed (simulated)`,
				duration: Date.now() - startTime,
			};
		} catch (error) {
			return {
				stepId: step.id,
				status: StepStatus.Failed,
				error: error instanceof Error ? error.message : String(error),
				duration: Date.now() - startTime,
			};
		}
	}

	private checkDependencies(dependencies: string[]): boolean {
		for (const depId of dependencies) {
			const depResult = this.state.stepResults.find(r => r.stepId === depId);
			if (!depResult || depResult.status !== StepStatus.Completed) {
				return false;
			}
		}
		return true;
	}

	private shouldCreateCheckpoint(stepIndex: number, riskLevel: RiskLevel): boolean {
		const policy = this.plan.checkpointPolicy;

		// 每 N 步创建检查点
		if (stepIndex > 0 && stepIndex % policy.everyNSteps === 0) {
			return true;
		}

		// 高风险操作前创建检查点
		if (policy.beforeHighRisk && riskLevel === RiskLevel.High) {
			return true;
		}

		return false;
	}

	private async createCheckpoint(stepId: string, description: string): Promise<void> {
		if (!this.rollbackManager) {
			return;
		}

		try {
			const checkpoint = await this.rollbackManager.createCheckpoint(this.executionId, stepId, description);
			this.state = {
				...this.state,
				checkpoints: [...this.state.checkpoints, checkpoint],
			};
			this.onStateChange(this.state);
		} catch (error) {
			this.logService.warn(`[ExecutionContext] Failed to create checkpoint:`, error);
		}
	}

	private updateState(partial: Partial<IExecutionState>): void {
		this.state = { ...this.state, ...partial };
		this.onStateChange(this.state);
	}

	private addStepResult(result: IStepResult): void {
		this.state = {
			...this.state,
			stepResults: [...this.state.stepResults, result],
		};
		this.onStateChange(this.state);
	}

	private emitProgress(stepId: string, status: StepStatus, progress?: number, message?: string): void {
		this.onProgress({
			planId: this.plan.id,
			stepId,
			status,
			progress,
			message,
		});
	}

	private sleep(ms: number): Promise<void> {
		return new Promise(resolve => setTimeout(resolve, ms));
	}
}
