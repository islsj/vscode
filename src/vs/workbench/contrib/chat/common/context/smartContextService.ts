/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { IProjectAnalyzerService } from './projectAnalyzer.js';
import { ICodeStyleLearnerService } from './codeStyleLearner.js';
import { IMemoryManagerService } from './memoryManager.js';
import {
	IProjectAnalyzerService as IProjectAnalyzerServiceType,
	ICodeStyleLearnerService as ICodeStyleLearnerServiceType,
	IMemoryManagerService as IMemoryManagerServiceType,
} from './types.js';
import {
	ISmartContextService as ISmartContextServiceType,
	IProjectStructure,
	ITechStack,
	ICodeStyle,
	IArchitectureGraph,
	IMemory,
} from './types.js';

export const ISmartContextService = createDecorator<ISmartContextServiceType>('smartContextService');

/**
 * 智能上下文服务实现（统一入口）
 */
export class SmartContextService extends Disposable implements ISmartContextServiceType {
	declare readonly _serviceBrand: undefined;

	constructor(
		@IProjectAnalyzerService private readonly projectAnalyzer: IProjectAnalyzerServiceType,
		@ICodeStyleLearnerService private readonly codeStyleLearner: ICodeStyleLearnerServiceType,
		@IMemoryManagerService private readonly memoryManager: IMemoryManagerServiceType,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	/**
	 * 分析项目结构
	 */
	async analyzeProject(): Promise<IProjectStructure> {
		return this.projectAnalyzer.analyzeStructure();
	}

	/**
	 * 获取技术栈
	 */
	async getTechStack(): Promise<ITechStack> {
		return this.projectAnalyzer.detectTechStack();
	}

	/**
	 * 获取代码风格
	 */
	async getCodeStyle(): Promise<ICodeStyle> {
		const learned = this.codeStyleLearner.getLearnedStyle();
		if (learned) {
			return learned;
		}
		return this.codeStyleLearner.learnFromProject();
	}

	/**
	 * 获取架构图
	 */
	async getArchitecture(): Promise<IArchitectureGraph> {
		return this.projectAnalyzer.generateArchitectureGraph();
	}

	/**
	 * 获取与查询相关的上下文
	 */
	async getRelevantContext(query: string): Promise<string> {
		this.logService.info(`[SmartContext] Getting relevant context for: ${query}`);

		const parts: string[] = [];

		// 获取项目摘要
		try {
			const summary = await this.projectAnalyzer.getProjectSummary();
			parts.push(`## 项目概览\n${summary}`);
		} catch (error) {
			this.logService.warn('[SmartContext] Failed to get project summary:', error);
		}

		// 检索相关记忆
		try {
			const memories = await this.memoryManager.recall(query, 3);
			if (memories.length > 0) {
				parts.push(`## 相关历史\n${memories.map((m: IMemory) => `- ${m.content.substring(0, 200)}`).join('\n')}`);
			}
		} catch (error) {
			this.logService.warn('[SmartContext] Failed to recall memories:', error);
		}

		// 获取代码风格
		try {
			const style = await this.getCodeStyle();
			parts.push(`## 代码风格\n- 缩进: ${style.formatting.indentSize} ${style.formatting.indentStyle}\n- 引号: ${style.formatting.quotes}\n- 分号: ${style.formatting.semicolons ? '是' : '否'}`);
		} catch (error) {
			this.logService.warn('[SmartContext] Failed to get code style:', error);
		}

		return parts.join('\n\n');
	}

	/**
	 * 保存记忆
	 */
	async remember(content: string, type: IMemory['type']): Promise<void> {
		if (type === 'summary') {
			await this.memoryManager.saveSummary(`session-${Date.now()}`, content);
		} else if (type === 'decision') {
			await this.memoryManager.saveDecision({
				id: `decision-${Date.now()}`,
				timestamp: Date.now(),
				title: content.substring(0, 50),
				description: content,
				context: '',
				rationale: '',
			});
		}
	}

	/**
	 * 检索记忆
	 */
	async recall(query: string): Promise<IMemory[]> {
		return this.memoryManager.recall(query);
	}
}
