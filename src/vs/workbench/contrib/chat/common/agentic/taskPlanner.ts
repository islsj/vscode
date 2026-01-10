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
	ITaskPlannerService as ITaskPlannerServiceType,
	ITaskIntent,
	IExecutionPlan,
	ITaskContext,
	TaskComplexity,
	TaskIntentType,
	IExecutionStep,
	StepType,
	RiskLevel,
	RollbackStrategy,
	IPlanChangeEvent,
	IStepResult,
	CheckpointPolicy,
} from './types.js';

export const ITaskPlannerService = createDecorator<ITaskPlannerServiceType>('taskPlannerService');

/**
 * 意图识别模式
 */
interface IntentPattern {
	readonly type: TaskIntentType;
	readonly patterns: RegExp[];
	readonly keywords: string[];
	readonly weight: number;
}

/**
 * 任务规划器实现
 */
export class TaskPlannerService extends Disposable implements ITaskPlannerServiceType {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidCreatePlan = this._register(new Emitter<IExecutionPlan>());
	readonly onDidCreatePlan: Event<IExecutionPlan> = this._onDidCreatePlan.event;

	private readonly _onDidChangePlan = this._register(new Emitter<IPlanChangeEvent>());
	readonly onDidChangePlan: Event<IPlanChangeEvent> = this._onDidChangePlan.event;

	private readonly intentPatterns: IntentPattern[] = [
		{
			type: TaskIntentType.Refactor,
			patterns: [
				/重构/i, /refactor/i, /重写/i, /rewrite/i, /优化.*代码/i,
				/改名/i, /rename/i, /提取.*函数/i, /extract/i,
			],
			keywords: ['重构', '重写', '优化', 'refactor', 'rewrite', 'rename', 'extract'],
			weight: 1.0,
		},
		{
			type: TaskIntentType.Fix,
			patterns: [
				/修复/i, /fix/i, /修改.*bug/i, /解决.*问题/i, /bug/i,
				/错误/i, /error/i, /issue/i, /修正/i,
			],
			keywords: ['修复', '修改', 'bug', 'fix', 'error', '问题'],
			weight: 1.0,
		},
		{
			type: TaskIntentType.Generate,
			patterns: [
				/生成/i, /创建/i, /新建/i, /写.*代码/i, /实现/i,
				/generate/i, /create/i, /implement/i, /add.*function/i,
			],
			keywords: ['生成', '创建', '新建', '实现', 'generate', 'create', 'implement'],
			weight: 0.9,
		},
		{
			type: TaskIntentType.Edit,
			patterns: [
				/修改/i, /编辑/i, /更新/i, /改/i, /添加/i, /删除/i,
				/edit/i, /modify/i, /update/i, /change/i, /add/i, /remove/i,
			],
			keywords: ['修改', '编辑', '更新', '添加', '删除', 'edit', 'modify', 'update'],
			weight: 0.8,
		},
		{
			type: TaskIntentType.Test,
			patterns: [
				/测试/i, /test/i, /单元测试/i, /unit test/i, /集成测试/i,
				/写.*测试/i, /添加.*测试/i,
			],
			keywords: ['测试', 'test', '单元', 'unit', '集成'],
			weight: 1.0,
		},
		{
			type: TaskIntentType.Document,
			patterns: [
				/注释/i, /文档/i, /comment/i, /document/i, /说明/i,
				/添加.*注释/i, /写.*文档/i,
			],
			keywords: ['注释', '文档', 'comment', 'document', '说明'],
			weight: 0.9,
		},
		{
			type: TaskIntentType.Analyze,
			patterns: [
				/分析/i, /解释/i, /理解/i, /看.*代码/i, /analyze/i,
				/explain/i, /understand/i, /what.*does/i,
			],
			keywords: ['分析', '解释', '理解', 'analyze', 'explain'],
			weight: 0.7,
		},
		{
			type: TaskIntentType.Terminal,
			patterns: [
				/运行/i, /执行/i, /命令/i, /终端/i, /run/i, /execute/i,
				/terminal/i, /command/i, /npm/i, /yarn/i, /git/i,
			],
			keywords: ['运行', '执行', '命令', '终端', 'run', 'npm', 'git'],
			weight: 0.9,
		},
		{
			type: TaskIntentType.QA,
			patterns: [
				/什么/i, /为什么/i, /怎么/i, /如何/i, /是否/i,
				/what/i, /why/i, /how/i, /can/i, /should/i,
			],
			keywords: ['什么', '为什么', '怎么', '如何', 'what', 'why', 'how'],
			weight: 0.5,
		},
	];

	constructor(
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this.logService.info('[TaskPlanner] Service initialized');
	}

	async analyzeIntent(userInput: string, context?: ITaskContext): Promise<ITaskIntent> {
		this.logService.info(`[TaskPlanner] Analyzing intent for: "${userInput.substring(0, 100)}..."`);

		const scores = new Map<TaskIntentType, number>();

		// 模式匹配评分
		for (const pattern of this.intentPatterns) {
			let score = 0;

			// 正则匹配
			for (const regex of pattern.patterns) {
				if (regex.test(userInput)) {
					score += pattern.weight;
				}
			}

			// 关键词匹配
			const inputLower = userInput.toLowerCase();
			for (const keyword of pattern.keywords) {
				if (inputLower.includes(keyword.toLowerCase())) {
					score += pattern.weight * 0.5;
				}
			}

			if (score > 0) {
				scores.set(pattern.type, (scores.get(pattern.type) || 0) + score);
			}
		}

		// 找出得分最高的意图
		let bestType = TaskIntentType.QA;
		let bestScore = 0;

		for (const [type, score] of scores) {
			if (score > bestScore) {
				bestScore = score;
				bestType = type;
			}
		}

		// 提取关键词
		const keywords = this.extractKeywords(userInput);

		// 计算置信度
		const maxPossibleScore = this.intentPatterns.reduce((sum, p) =>
			sum + p.patterns.length * p.weight + p.keywords.length * p.weight * 0.5, 0);
		const confidence = Math.min(bestScore / (maxPossibleScore * 0.1), 1);

		const intent: ITaskIntent = {
			type: bestType,
			description: userInput,
			confidence,
			targetFiles: context?.activeFile ? [context.activeFile] : undefined,
			keywords,
		};

		this.logService.info(`[TaskPlanner] Intent analyzed: type=${bestType}, confidence=${confidence.toFixed(2)}`);
		return intent;
	}

	async createPlan(intent: ITaskIntent, context?: ITaskContext): Promise<IExecutionPlan> {
		this.logService.info(`[TaskPlanner] Creating plan for intent: ${intent.type}`);

		const steps = await this.generateSteps(intent, context);
		const checkpointPolicy = this.determineCheckpointPolicy(intent, steps);
		const rollbackStrategy = this.determineRollbackStrategy(intent);

		const plan: IExecutionPlan = {
			id: generateUuid(),
			intent,
			steps,
			checkpointPolicy,
			rollbackStrategy,
			createdAt: Date.now(),
			estimatedTotalDuration: steps.reduce((sum, s) => sum + s.estimatedDurationMs, 0),
		};

		this._onDidCreatePlan.fire(plan);
		this.logService.info(`[TaskPlanner] Plan created: ${plan.id} with ${steps.length} steps`);

		return plan;
	}

	async adjustPlan(plan: IExecutionPlan, stepResult: IStepResult): Promise<IExecutionPlan> {
		this.logService.info(`[TaskPlanner] Adjusting plan ${plan.id} based on step ${stepResult.stepId} result`);

		// 如果步骤失败，可能需要添加修复步骤
		if (stepResult.status === 'failed' && stepResult.error) {
			const fixSteps = await this.generateFixSteps(stepResult);
			if (fixSteps.length > 0) {
				const adjustedSteps = [...plan.steps];
				const failedIndex = adjustedSteps.findIndex(s => s.id === stepResult.stepId);

				if (failedIndex !== -1) {
					// 在失败步骤后插入修复步骤
					adjustedSteps.splice(failedIndex + 1, 0, ...fixSteps);
				}

				const adjustedPlan: IExecutionPlan = {
					...plan,
					steps: adjustedSteps,
					estimatedTotalDuration: adjustedSteps.reduce((sum, s) => sum + s.estimatedDurationMs, 0),
				};

				this._onDidChangePlan.fire({
					planId: plan.id,
					type: 'step_added',
					affectedSteps: fixSteps.map(s => s.id),
				});

				return adjustedPlan;
			}
		}

		return plan;
	}

	async estimateComplexity(intent: ITaskIntent): Promise<TaskComplexity> {
		const isMultiFile = this.requiresMultiFile(intent);
		const requiresTerminal = intent.type === TaskIntentType.Terminal ||
			intent.type === TaskIntentType.Test;

		let level: 'simple' | 'moderate' | 'complex';
		let estimatedSteps: number;
		let estimatedDuration: number;

		switch (intent.type) {
			case TaskIntentType.QA:
			case TaskIntentType.Analyze:
				level = 'simple';
				estimatedSteps = 1;
				estimatedDuration = 5000;
				break;

			case TaskIntentType.Document:
			case TaskIntentType.Edit:
				level = isMultiFile ? 'moderate' : 'simple';
				estimatedSteps = isMultiFile ? 4 : 2;
				estimatedDuration = isMultiFile ? 30000 : 10000;
				break;

			case TaskIntentType.Fix:
			case TaskIntentType.Generate:
				level = 'moderate';
				estimatedSteps = 4;
				estimatedDuration = 30000;
				break;

			case TaskIntentType.Refactor:
			case TaskIntentType.Test:
				level = 'complex';
				estimatedSteps = 6;
				estimatedDuration = 60000;
				break;

			default:
				level = 'moderate';
				estimatedSteps = 3;
				estimatedDuration = 20000;
		}

		return {
			level,
			estimatedSteps,
			estimatedDuration,
			requiresMultiFile: isMultiFile,
			requiresTerminal,
		};
	}

	private async generateSteps(intent: ITaskIntent, context?: ITaskContext): Promise<IExecutionStep[]> {
		const steps: IExecutionStep[] = [];
		const baseId = generateUuid().substring(0, 8);

		switch (intent.type) {
			case TaskIntentType.QA:
			case TaskIntentType.Analyze:
				steps.push(this.createStep(`${baseId}-1`, StepType.Analyze, '分析代码并回答问题', [], false, RiskLevel.Low, 5000));
				break;

			case TaskIntentType.Edit:
				steps.push(this.createStep(`${baseId}-1`, StepType.Read, '读取目标文件', [], false, RiskLevel.Low, 1000));
				steps.push(this.createStep(`${baseId}-2`, StepType.Analyze, '分析需要修改的位置', [`${baseId}-1`], false, RiskLevel.Low, 3000));
				steps.push(this.createStep(`${baseId}-3`, StepType.Edit, '执行代码修改', [`${baseId}-2`], false, RiskLevel.Medium, 5000));
				steps.push(this.createStep(`${baseId}-4`, StepType.Verify, '验证修改结果', [`${baseId}-3`], false, RiskLevel.Low, 2000));
				break;

			case TaskIntentType.Refactor:
				steps.push(this.createStep(`${baseId}-1`, StepType.Search, '搜索相关代码引用', [], false, RiskLevel.Low, 3000));
				steps.push(this.createStep(`${baseId}-2`, StepType.Analyze, '分析重构影响范围', [`${baseId}-1`], false, RiskLevel.Low, 5000));
				steps.push(this.createStep(`${baseId}-3`, StepType.Confirm, '确认重构方案', [`${baseId}-2`], true, RiskLevel.Low, 0));
				steps.push(this.createStep(`${baseId}-4`, StepType.Edit, '执行重构', [`${baseId}-3`], false, RiskLevel.High, 10000));
				steps.push(this.createStep(`${baseId}-5`, StepType.Verify, '验证重构结果', [`${baseId}-4`], false, RiskLevel.Low, 3000));
				break;

			case TaskIntentType.Fix:
				steps.push(this.createStep(`${baseId}-1`, StepType.Analyze, '分析问题原因', [], false, RiskLevel.Low, 5000));
				steps.push(this.createStep(`${baseId}-2`, StepType.Search, '搜索相关代码', [`${baseId}-1`], false, RiskLevel.Low, 3000));
				steps.push(this.createStep(`${baseId}-3`, StepType.Edit, '应用修复', [`${baseId}-2`], false, RiskLevel.Medium, 5000));
				steps.push(this.createStep(`${baseId}-4`, StepType.Verify, '验证修复效果', [`${baseId}-3`], false, RiskLevel.Low, 3000));
				break;

			case TaskIntentType.Generate:
				steps.push(this.createStep(`${baseId}-1`, StepType.Analyze, '分析生成需求', [], false, RiskLevel.Low, 3000));
				steps.push(this.createStep(`${baseId}-2`, StepType.Edit, '生成代码', [`${baseId}-1`], false, RiskLevel.Medium, 10000));
				steps.push(this.createStep(`${baseId}-3`, StepType.Verify, '验证生成的代码', [`${baseId}-2`], false, RiskLevel.Low, 2000));
				break;

			case TaskIntentType.Test:
				steps.push(this.createStep(`${baseId}-1`, StepType.Read, '读取目标代码', [], false, RiskLevel.Low, 1000));
				steps.push(this.createStep(`${baseId}-2`, StepType.Analyze, '分析测试需求', [`${baseId}-1`], false, RiskLevel.Low, 3000));
				steps.push(this.createStep(`${baseId}-3`, StepType.Edit, '生成测试代码', [`${baseId}-2`], false, RiskLevel.Low, 8000));
				steps.push(this.createStep(`${baseId}-4`, StepType.Terminal, '运行测试', [`${baseId}-3`], false, RiskLevel.Low, 10000));
				steps.push(this.createStep(`${baseId}-5`, StepType.Verify, '验证测试结果', [`${baseId}-4`], false, RiskLevel.Low, 2000));
				break;

			case TaskIntentType.Document:
				steps.push(this.createStep(`${baseId}-1`, StepType.Read, '读取目标代码', [], false, RiskLevel.Low, 1000));
				steps.push(this.createStep(`${baseId}-2`, StepType.Analyze, '分析代码结构', [`${baseId}-1`], false, RiskLevel.Low, 3000));
				steps.push(this.createStep(`${baseId}-3`, StepType.Edit, '添加文档/注释', [`${baseId}-2`], false, RiskLevel.Low, 5000));
				break;

			case TaskIntentType.Terminal:
				steps.push(this.createStep(`${baseId}-1`, StepType.Analyze, '分析命令需求', [], false, RiskLevel.Low, 2000));
				steps.push(this.createStep(`${baseId}-2`, StepType.Confirm, '确认执行命令', [`${baseId}-1`], true, RiskLevel.Medium, 0));
				steps.push(this.createStep(`${baseId}-3`, StepType.Terminal, '执行终端命令', [`${baseId}-2`], false, RiskLevel.Medium, 10000));
				steps.push(this.createStep(`${baseId}-4`, StepType.Verify, '验证执行结果', [`${baseId}-3`], false, RiskLevel.Low, 2000));
				break;

			default:
				steps.push(this.createStep(`${baseId}-1`, StepType.Analyze, '分析任务', [], false, RiskLevel.Low, 5000));
		}

		return steps;
	}

	private createStep(
		id: string,
		type: StepType,
		description: string,
		dependencies: string[],
		requiresConfirmation: boolean,
		riskLevel: RiskLevel,
		estimatedDurationMs: number,
	): IExecutionStep {
		return {
			id,
			type,
			description,
			dependencies,
			requiresConfirmation,
			riskLevel,
			estimatedDurationMs,
		};
	}

	private async generateFixSteps(stepResult: IStepResult): Promise<IExecutionStep[]> {
		// 根据错误类型生成修复步骤
		const baseId = generateUuid().substring(0, 8);

		if (stepResult.error?.includes('syntax') || stepResult.error?.includes('语法')) {
			return [
				this.createStep(`${baseId}-fix-1`, StepType.Analyze, '分析语法错误', [], false, RiskLevel.Low, 2000),
				this.createStep(`${baseId}-fix-2`, StepType.Edit, '修复语法错误', [`${baseId}-fix-1`], false, RiskLevel.Low, 3000),
			];
		}

		if (stepResult.error?.includes('import') || stepResult.error?.includes('module')) {
			return [
				this.createStep(`${baseId}-fix-1`, StepType.Search, '搜索正确的导入路径', [], false, RiskLevel.Low, 2000),
				this.createStep(`${baseId}-fix-2`, StepType.Edit, '修复导入语句', [`${baseId}-fix-1`], false, RiskLevel.Low, 2000),
			];
		}

		return [];
	}

	private determineCheckpointPolicy(intent: ITaskIntent, steps: IExecutionStep[]): CheckpointPolicy {
		const hasHighRiskSteps = steps.some(s => s.riskLevel === RiskLevel.High);
		const hasEditSteps = steps.some(s => s.type === StepType.Edit);

		return {
			everyNSteps: steps.length > 5 ? 2 : 3,
			beforeHighRisk: hasHighRiskSteps,
			beforeEdit: hasEditSteps && intent.type === TaskIntentType.Refactor,
		};
	}

	private determineRollbackStrategy(intent: ITaskIntent): RollbackStrategy {
		switch (intent.type) {
			case TaskIntentType.Refactor:
				return RollbackStrategy.ToCheckpoint;
			case TaskIntentType.Edit:
			case TaskIntentType.Fix:
				return RollbackStrategy.StepByStep;
			default:
				return RollbackStrategy.Full;
		}
	}

	private requiresMultiFile(intent: ITaskIntent): boolean {
		const multiFileKeywords = ['所有', '全部', '整个', '批量', 'all', 'every', 'batch', '重命名', 'rename'];
		const description = intent.description.toLowerCase();

		return multiFileKeywords.some(kw => description.includes(kw.toLowerCase()));
	}

	private extractKeywords(input: string): string[] {
		// 简单的关键词提取
		const words = input.split(/[\s,，。.!！?？]+/);
		const stopWords = new Set(['的', '是', '在', '和', '与', '或', '把', '将', '让', '给', 'the', 'a', 'an', 'is', 'are', 'to', 'for']);

		return words
			.filter(w => w.length > 1 && !stopWords.has(w.toLowerCase()))
			.slice(0, 10);
	}
}
