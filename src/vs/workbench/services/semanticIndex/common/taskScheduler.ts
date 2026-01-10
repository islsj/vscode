/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken, CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { ILogService } from '../../../../platform/log/common/log.js';

/**
 * 任务优先级
 */
export enum TaskPriority {
	Low = 0,
	Normal = 1,
	High = 2,
	Critical = 3
}

/**
 * 任务状态
 */
export enum TaskStatus {
	Pending = 'pending',
	Running = 'running',
	Completed = 'completed',
	Failed = 'failed',
	Cancelled = 'cancelled'
}

/**
 * 任务定义
 */
export interface ITask<T = unknown> {
	id: string;
	name: string;
	priority: TaskPriority;
	execute: (token: CancellationToken) => Promise<T>;
	retryCount?: number;
	maxRetries?: number;
	timeout?: number;
}

/**
 * 任务结果
 */
export interface ITaskResult<T = unknown> {
	taskId: string;
	status: TaskStatus;
	result?: T;
	error?: Error;
	duration: number;
	retries: number;
}

/**
 * 任务进度
 */
export interface ITaskProgress {
	taskId: string;
	taskName: string;
	status: TaskStatus;
	progress: number; // 0-100
	message?: string;
}

/**
 * 调度器配置
 */
export interface ISchedulerConfig {
	maxConcurrency: number;
	defaultTimeout: number;
	defaultMaxRetries: number;
	retryDelayMs: number;
}

/**
 * 任务调度器
 * 管理任务队列、并发执行、优先级调度、失败重试
 */
export class TaskScheduler extends Disposable {
	private readonly queue: ITask[] = [];
	private readonly running: Map<string, { task: ITask; cts: CancellationTokenSource; startTime: number }> = new Map();
	private readonly results: Map<string, ITaskResult> = new Map();

	private readonly _onTaskProgress = this._register(new Emitter<ITaskProgress>());
	readonly onTaskProgress: Event<ITaskProgress> = this._onTaskProgress.event;

	private readonly _onTaskComplete = this._register(new Emitter<ITaskResult>());
	readonly onTaskComplete: Event<ITaskResult> = this._onTaskComplete.event;

	private readonly config: ISchedulerConfig;
	private isProcessing: boolean = false;

	constructor(
		config: Partial<ISchedulerConfig> = {},
		@ILogService private readonly logService: ILogService,
	) {
		super();

		this.config = {
			maxConcurrency: config.maxConcurrency ?? 5,
			defaultTimeout: config.defaultTimeout ?? 60000,
			defaultMaxRetries: config.defaultMaxRetries ?? 3,
			retryDelayMs: config.retryDelayMs ?? 1000
		};
	}

	/**
	 * 添加任务到队列
	 */
	enqueue<T>(task: ITask<T>): string {
		const taskWithDefaults: ITask<T> = {
			...task,
			retryCount: task.retryCount ?? 0,
			maxRetries: task.maxRetries ?? this.config.defaultMaxRetries,
			timeout: task.timeout ?? this.config.defaultTimeout
		};

		// 按优先级插入队列
		const insertIndex = this.queue.findIndex(t => t.priority < taskWithDefaults.priority);
		if (insertIndex === -1) {
			this.queue.push(taskWithDefaults);
		} else {
			this.queue.splice(insertIndex, 0, taskWithDefaults);
		}

		this.logService.info(`[TaskScheduler] Enqueued task: ${task.name} (priority: ${TaskPriority[task.priority]})`);

		this._onTaskProgress.fire({
			taskId: task.id,
			taskName: task.name,
			status: TaskStatus.Pending,
			progress: 0,
			message: '等待执行'
		});

		// 触发处理
		this.processQueue();

		return task.id;
	}

	/**
	 * 批量添加任务
	 */
	enqueueBatch<T>(tasks: ITask<T>[]): string[] {
		return tasks.map(task => this.enqueue(task));
	}

	/**
	 * 取消任务
	 */
	cancel(taskId: string): boolean {
		// 检查是否在队列中
		const queueIndex = this.queue.findIndex(t => t.id === taskId);
		if (queueIndex !== -1) {
			this.queue.splice(queueIndex, 1);
			this.results.set(taskId, {
				taskId,
				status: TaskStatus.Cancelled,
				duration: 0,
				retries: 0
			});
			return true;
		}

		// 检查是否正在运行
		const running = this.running.get(taskId);
		if (running) {
			running.cts.cancel();
			return true;
		}

		return false;
	}

	/**
	 * 取消所有任务
	 */
	cancelAll(): void {
		// 清空队列
		this.queue.length = 0;

		// 取消所有运行中的任务
		for (const [, { cts }] of this.running) {
			cts.cancel();
		}
	}

	/**
	 * 处理队列
	 */
	private async processQueue(): Promise<void> {
		if (this.isProcessing) {
			return;
		}

		this.isProcessing = true;

		while (this.queue.length > 0 && this.running.size < this.config.maxConcurrency) {
			const task = this.queue.shift()!;
			this.executeTask(task);
		}

		this.isProcessing = false;
	}

	/**
	 * 执行任务
	 */
	private async executeTask(task: ITask): Promise<void> {
		const cts = new CancellationTokenSource();
		const startTime = Date.now();

		this.running.set(task.id, { task, cts, startTime });

		this._onTaskProgress.fire({
			taskId: task.id,
			taskName: task.name,
			status: TaskStatus.Running,
			progress: 0,
			message: '正在执行'
		});

		this.logService.info(`[TaskScheduler] Executing task: ${task.name}`);

		try {
			// 设置超时
			const timeoutPromise = new Promise<never>((_, reject) => {
				setTimeout(() => reject(new Error('Task timeout')), task.timeout);
			});

			const result = await Promise.race([
				task.execute(cts.token),
				timeoutPromise
			]);

			const duration = Date.now() - startTime;

			const taskResult: ITaskResult = {
				taskId: task.id,
				status: TaskStatus.Completed,
				result,
				duration,
				retries: task.retryCount!
			};

			this.results.set(task.id, taskResult);
			this._onTaskComplete.fire(taskResult);

			this._onTaskProgress.fire({
				taskId: task.id,
				taskName: task.name,
				status: TaskStatus.Completed,
				progress: 100,
				message: `完成 (${duration}ms)`
			});

			this.logService.info(`[TaskScheduler] Task completed: ${task.name} (${duration}ms)`);

		} catch (error) {
			const duration = Date.now() - startTime;

			if (cts.token.isCancellationRequested) {
				const taskResult: ITaskResult = {
					taskId: task.id, // eslint-disable-line @typescript-eslint/no-unused-vars
					status: TaskStatus.Cancelled,
					duration,
					retries: task.retryCount!
				};
				this.results.set(task.id, taskResult);
				this._onTaskComplete.fire(taskResult);

				this.logService.info(`[TaskScheduler] Task cancelled: ${task.name}`);
			} else if (task.retryCount! < task.maxRetries!) {
				// 重试
				task.retryCount!++;
				this.logService.warn(`[TaskScheduler] Task failed, retrying (${task.retryCount}/${task.maxRetries}): ${task.name}`, error);

				// 延迟后重新入队
				setTimeout(() => {
					this.queue.unshift(task); // 优先重试
					this.processQueue();
				}, this.config.retryDelayMs * task.retryCount!);

				this._onTaskProgress.fire({
					taskId: task.id,
					taskName: task.name,
					status: TaskStatus.Pending,
					progress: 0,
					message: `重试 ${task.retryCount}/${task.maxRetries}`
				});
			} else {
				// 最终失败
				const taskResult: ITaskResult = {
					taskId: task.id,
					status: TaskStatus.Failed,
					error: error as Error,
					duration,
					retries: task.retryCount!
				};
				this.results.set(task.id, taskResult);
				this._onTaskComplete.fire(taskResult);

				this._onTaskProgress.fire({
					taskId: task.id,
					taskName: task.name,
					status: TaskStatus.Failed,
					progress: 0,
					message: `失败: ${(error as Error).message}`
				});

				this.logService.error(`[TaskScheduler] Task failed permanently: ${task.name}`, error);
			}
		} finally {
			this.running.delete(task.id);
			cts.dispose();

			// 继续处理队列
			this.processQueue();
		}
	}

	/**
	 * 获取任务结果
	 */
	getResult(taskId: string): ITaskResult | undefined {
		return this.results.get(taskId);
	}

	/**
	 * 等待任务完成
	 */
	async waitForTask<T>(taskId: string): Promise<ITaskResult<T>> {
		const existing = this.results.get(taskId);
		if (existing) {
			return existing as ITaskResult<T>;
		}

		return new Promise((resolve) => {
			const listener = this.onTaskComplete(result => {
				if (result.taskId === taskId) {
					listener.dispose();
					resolve(result as ITaskResult<T>);
				}
			});
		});
	}

	/**
	 * 等待所有任务完成
	 */
	async waitForAll(): Promise<void> {
		while (this.queue.length > 0 || this.running.size > 0) {
			await new Promise(resolve => setTimeout(resolve, 100));
		}
	}

	/**
	 * 获取调度器状态
	 */
	getStatus(): { pending: number; running: number; completed: number; failed: number } {
		let completed = 0;
		let failed = 0;

		for (const result of this.results.values()) {
			if (result.status === TaskStatus.Completed) {
				completed++;
			} else if (result.status === TaskStatus.Failed) {
				failed++;
			}
		}

		return {
			pending: this.queue.length,
			running: this.running.size,
			completed,
			failed
		};
	}
}
