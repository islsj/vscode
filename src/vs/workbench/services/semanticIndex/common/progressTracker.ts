/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';

/**
 * 进度阶段
 */
export interface IProgressStage {
	id: string;
	name: string;
	weight: number;  // 权重，用于计算总进度
	progress: number; // 0-100
	status: 'pending' | 'running' | 'completed' | 'failed';
	message?: string;
	startTime?: number;
	endTime?: number;
}

/**
 * 总体进度
 */
export interface IOverallProgress {
	stages: IProgressStage[];
	totalProgress: number;
	currentStage: string;
	estimatedTimeRemaining?: number;
	elapsedTime: number;
}

/**
 * 进度追踪器
 * 管理多阶段任务的进度显示
 */
export class ProgressTracker extends Disposable {
	private readonly stages: Map<string, IProgressStage> = new Map();
	private startTime: number = 0;

	private readonly _onProgressChange = this._register(new Emitter<IOverallProgress>());
	readonly onProgressChange: Event<IOverallProgress> = this._onProgressChange.event;

	/**
	 * 初始化进度阶段
	 */
	initialize(stages: Array<{ id: string; name: string; weight: number }>): void {
		this.stages.clear();
		this.startTime = Date.now();

		for (const stage of stages) {
			this.stages.set(stage.id, {
				...stage,
				progress: 0,
				status: 'pending'
			});
		}

		this.emitProgress();
	}

	/**
	 * 开始阶段
	 */
	startStage(stageId: string, message?: string): void {
		const stage = this.stages.get(stageId);
		if (stage) {
			stage.status = 'running';
			stage.startTime = Date.now();
			stage.message = message;
			this.emitProgress();
		}
	}

	/**
	 * 更新阶段进度
	 */
	updateStage(stageId: string, progress: number, message?: string): void {
		const stage = this.stages.get(stageId);
		if (stage) {
			stage.progress = Math.min(100, Math.max(0, progress));
			if (message) {
				stage.message = message;
			}
			this.emitProgress();
		}
	}

	/**
	 * 完成阶段
	 */
	completeStage(stageId: string, message?: string): void {
		const stage = this.stages.get(stageId);
		if (stage) {
			stage.status = 'completed';
			stage.progress = 100;
			stage.endTime = Date.now();
			if (message) {
				stage.message = message;
			}
			this.emitProgress();
		}
	}

	/**
	 * 阶段失败
	 */
	failStage(stageId: string, message?: string): void {
		const stage = this.stages.get(stageId);
		if (stage) {
			stage.status = 'failed';
			stage.endTime = Date.now();
			if (message) {
				stage.message = message;
			}
			this.emitProgress();
		}
	}

	/**
	 * 获取当前进度
	 */
	getProgress(): IOverallProgress {
		const stagesArray = Array.from(this.stages.values());
		const totalWeight = stagesArray.reduce((sum, s) => sum + s.weight, 0);

		let totalProgress = 0;
		let currentStage = '';

		for (const stage of stagesArray) {
			totalProgress += (stage.progress / 100) * (stage.weight / totalWeight) * 100;
			if (stage.status === 'running') {
				currentStage = stage.id;
			}
		}

		const elapsedTime = Date.now() - this.startTime;
		let estimatedTimeRemaining: number | undefined;

		if (totalProgress > 0 && totalProgress < 100) {
			estimatedTimeRemaining = (elapsedTime / totalProgress) * (100 - totalProgress);
		}

		return {
			stages: stagesArray,
			totalProgress: Math.round(totalProgress),
			currentStage,
			estimatedTimeRemaining,
			elapsedTime
		};
	}

	/**
	 * 发送进度更新
	 */
	private emitProgress(): void {
		this._onProgressChange.fire(this.getProgress());
	}

	/**
	 * 重置进度
	 */
	reset(): void {
		this.stages.clear();
		this.startTime = 0;
	}

	/**
	 * 格式化时间
	 */
	static formatTime(ms: number): string {
		if (ms < 1000) {
			return `${ms}ms`;
		}
		if (ms < 60000) {
			return `${(ms / 1000).toFixed(1)}s`;
		}
		const minutes = Math.floor(ms / 60000);
		const seconds = Math.round((ms % 60000) / 1000);
		return `${minutes}m ${seconds}s`;
	}

	/**
	 * 格式化进度条
	 */
	static formatProgressBar(progress: number, width: number = 20): string {
		const filled = Math.round((progress / 100) * width);
		const empty = width - filled;
		return '█'.repeat(filled) + '░'.repeat(empty);
	}
}

/**
 * 索引进度追踪器
 * 专门用于语义索引的进度追踪
 */
export class IndexProgressTracker extends ProgressTracker {

	constructor() {
		super();

		// 初始化索引阶段
		this.initialize([
			{ id: 'scan', name: '扫描文件', weight: 10 },
			{ id: 'chunk', name: '代码分块', weight: 20 },
			{ id: 'embed', name: '生成嵌入', weight: 50 },
			{ id: 'store', name: '存储索引', weight: 20 }
		]);
	}

	/**
	 * 开始扫描
	 */
	startScanning(): void {
		this.startStage('scan', '正在扫描项目文件...');
	}

	/**
	 * 更新扫描进度
	 */
	updateScanning(current: number, total: number): void {
		const progress = total > 0 ? (current / total) * 100 : 0;
		this.updateStage('scan', progress, `已扫描 ${current}/${total} 个文件`);
	}

	/**
	 * 完成扫描
	 */
	completeScanning(totalFiles: number): void {
		this.completeStage('scan', `扫描完成，共 ${totalFiles} 个文件`);
	}

	/**
	 * 开始分块
	 */
	startChunking(): void {
		this.startStage('chunk', '正在分析代码结构...');
	}

	/**
	 * 更新分块进度
	 */
	updateChunking(current: number, total: number): void {
		const progress = total > 0 ? (current / total) * 100 : 0;
		this.updateStage('chunk', progress, `已分析 ${current}/${total} 个文件`);
	}

	/**
	 * 完成分块
	 */
	completeChunking(totalChunks: number): void {
		this.completeStage('chunk', `分块完成，共 ${totalChunks} 个代码块`);
	}

	/**
	 * 开始嵌入
	 */
	startEmbedding(): void {
		this.startStage('embed', '正在生成嵌入向量...');
	}

	/**
	 * 更新嵌入进度
	 */
	updateEmbedding(current: number, total: number): void {
		const progress = total > 0 ? (current / total) * 100 : 0;
		this.updateStage('embed', progress, `已处理 ${current}/${total} 个代码块`);
	}

	/**
	 * 完成嵌入
	 */
	completeEmbedding(): void {
		this.completeStage('embed', '嵌入向量生成完成');
	}

	/**
	 * 开始存储
	 */
	startStoring(): void {
		this.startStage('store', '正在存储索引...');
	}

	/**
	 * 完成存储
	 */
	completeStoring(): void {
		this.completeStage('store', '索引存储完成');
	}
}
