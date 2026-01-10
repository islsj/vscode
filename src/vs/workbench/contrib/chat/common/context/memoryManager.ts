/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { URI } from '../../../../../base/common/uri.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import {
	IMemoryManagerService as IMemoryManagerServiceType,
	IMemory,
	IDecision,
	ISummary,
	IProjectKnowledge,
	IProjectStructure,
	ITechStack,
	ICodeStyle,
	ProjectType,
} from './types.js';

export const IMemoryManagerService = createDecorator<IMemoryManagerServiceType>('memoryManagerService');

const KNOWLEDGE_FILE = '.vscode/ai-context.json';

/**
 * 记忆管理服务实现
 */
export class MemoryManagerService extends Disposable implements IMemoryManagerServiceType {
	declare readonly _serviceBrand: undefined;

	private memoryCounter = 0;
	private readonly memories: IMemory[] = [];
	private cachedKnowledge: IProjectKnowledge | undefined;

	private readonly _onMemoryAdded = this._register(new Emitter<IMemory>());
	readonly onMemoryAdded: Event<IMemory> = this._onMemoryAdded.event;

	constructor(
		@IFileService private readonly fileService: IFileService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this.loadMemories();
	}

	/**
	 * 保存对话摘要
	 */
	async saveSummary(sessionId: string, summaryText: string): Promise<void> {
		this.logService.info(`[MemoryManager] Saving summary for session: ${sessionId}`);

		const summary: ISummary = {
			sessionId,
			timestamp: Date.now(),
			title: this.extractTitle(summaryText),
			content: summaryText,
			topics: this.extractTopics(summaryText),
			filesModified: [],
		};

		const knowledge = await this.getProjectKnowledge();
		knowledge.summaries.push(summary);

		// 保持最近 50 条摘要
		if (knowledge.summaries.length > 50) {
			knowledge.summaries = knowledge.summaries.slice(-50);
		}

		await this.saveProjectKnowledge(knowledge);

		// 创建记忆项
		const memory = this.createMemory('summary', summaryText, ['conversation', 'summary']);
		this.memories.push(memory);
		this._onMemoryAdded.fire(memory);
	}

	/**
	 * 保存决策记录
	 */
	async saveDecision(decision: IDecision): Promise<void> {
		this.logService.info(`[MemoryManager] Saving decision: ${decision.title}`);

		const knowledge = await this.getProjectKnowledge();
		knowledge.decisions.push(decision);

		// 保持最近 100 条决策
		if (knowledge.decisions.length > 100) {
			knowledge.decisions = knowledge.decisions.slice(-100);
		}

		await this.saveProjectKnowledge(knowledge);

		// 创建记忆项
		const content = `${decision.title}: ${decision.description}. 原因: ${decision.rationale}`;
		const memory = this.createMemory('decision', content, ['decision', ...this.extractTopics(decision.title)]);
		this.memories.push(memory);
		this._onMemoryAdded.fire(memory);
	}

	/**
	 * 根据查询检索相关记忆
	 */
	async recall(query: string, limit: number = 5): Promise<IMemory[]> {
		this.logService.info(`[MemoryManager] Recalling memories for: ${query}`);

		const queryTokens = this.tokenize(query);

		// 计算相关性分数
		const scored = this.memories.map(memory => ({
			memory,
			score: this.calculateRelevance(memory, queryTokens),
		}));

		// 按相关性排序并返回前 N 个
		return scored
			.sort((a, b) => b.score - a.score)
			.slice(0, limit)
			.filter(s => s.score > 0.1)
			.map(s => ({
				...s.memory,
				relevance: s.score,
			}));
	}

	/**
	 * 获取项目知识库
	 */
	async getProjectKnowledge(): Promise<IProjectKnowledge> {
		if (this.cachedKnowledge) {
			return this.cachedKnowledge;
		}

		const folders = this.workspaceService.getWorkspace().folders;
		if (folders.length === 0) {
			return this.getDefaultKnowledge();
		}

		const knowledgeUri = URI.joinPath(folders[0].uri, KNOWLEDGE_FILE);

		try {
			const content = await this.fileService.readFile(knowledgeUri);
			this.cachedKnowledge = JSON.parse(content.value.toString());
			return this.cachedKnowledge!;
		} catch {
			// 文件不存在，返回默认知识库
			this.cachedKnowledge = this.getDefaultKnowledge();
			return this.cachedKnowledge;
		}
	}

	/**
	 * 保存项目知识库
	 */
	async saveProjectKnowledge(knowledge: IProjectKnowledge): Promise<void> {
		const folders = this.workspaceService.getWorkspace().folders;
		if (folders.length === 0) {
			return;
		}

		knowledge.lastUpdated = Date.now();
		this.cachedKnowledge = knowledge;

		const knowledgeUri = URI.joinPath(folders[0].uri, KNOWLEDGE_FILE);

		try {
			// 确保 .vscode 目录存在
			const vscodeDir = URI.joinPath(folders[0].uri, '.vscode');
			try {
				await this.fileService.stat(vscodeDir);
			} catch {
				await this.fileService.createFolder(vscodeDir);
			}

			const content = JSON.stringify(knowledge, null, 2);
			await this.fileService.writeFile(knowledgeUri, VSBuffer.fromString(content));

			this.logService.info('[MemoryManager] Project knowledge saved');
		} catch (error) {
			this.logService.error('[MemoryManager] Failed to save knowledge:', error);
		}
	}

	/**
	 * 清除所有记忆
	 */
	async clearMemory(): Promise<void> {
		this.memories.length = 0;
		this.cachedKnowledge = undefined;

		const folders = this.workspaceService.getWorkspace().folders;
		if (folders.length > 0) {
			const knowledgeUri = URI.joinPath(folders[0].uri, KNOWLEDGE_FILE);
			try {
				await this.fileService.del(knowledgeUri);
			} catch {
				// 文件可能不存在
			}
		}

		this.logService.info('[MemoryManager] Memory cleared');
	}

	// ============== 私有方法 ==============

	private async loadMemories(): Promise<void> {
		try {
			const knowledge = await this.getProjectKnowledge();

			// 从摘要加载记忆
			for (const summary of knowledge.summaries) {
				const memory = { ...this.createMemory('summary', summary.content, ['conversation', ...summary.topics]), timestamp: summary.timestamp };
				this.memories.push(memory);
			}

			// 从决策加载记忆
			for (const decision of knowledge.decisions) {
				const content = `${decision.title}: ${decision.description}`;
				const memory = { ...this.createMemory('decision', content, ['decision']), timestamp: decision.timestamp };
				this.memories.push(memory);
			}

			this.logService.info(`[MemoryManager] Loaded ${this.memories.length} memories`);
		} catch (error) {
			this.logService.warn('[MemoryManager] Failed to load memories:', error);
		}
	}

	private createMemory(type: IMemory['type'], content: string, tags: string[]): IMemory {
		return {
			id: `mem-${++this.memoryCounter}`,
			type,
			content,
			relevance: 1.0,
			timestamp: Date.now(),
			tags,
		};
	}

	private calculateRelevance(memory: IMemory, queryTokens: string[]): number {
		const memoryTokens = this.tokenize(memory.content);
		const tagTokens = memory.tags.flatMap(t => this.tokenize(t));
		const allTokens = [...memoryTokens, ...tagTokens];

		// 计算 Jaccard 相似度
		const intersection = queryTokens.filter(t => allTokens.includes(t));
		const union = new Set([...queryTokens, ...allTokens]);

		const jaccardScore = intersection.length / union.size;

		// 时间衰减（最近的记忆更相关）
		const ageInDays = (Date.now() - memory.timestamp) / (1000 * 60 * 60 * 24);
		const timeDecay = Math.exp(-ageInDays / 30); // 30天半衰期

		return jaccardScore * 0.7 + timeDecay * 0.3;
	}

	private tokenize(text: string): string[] {
		return text
			.toLowerCase()
			.replace(/[^\w\s\u4e00-\u9fa5]/g, ' ')
			.split(/\s+/)
			.filter(t => t.length > 1);
	}

	private extractTitle(text: string): string {
		const lines = text.split('\n').filter(l => l.trim());
		if (lines.length > 0) {
			return lines[0].substring(0, 100);
		}
		return text.substring(0, 100);
	}

	private extractTopics(text: string): string[] {
		const topics: string[] = [];

		// 提取技术关键词
		const techKeywords = [
			'react', 'vue', 'angular', 'typescript', 'javascript', 'node',
			'api', 'database', 'test', 'component', 'service', 'model',
			'redux', 'state', 'router', 'hook', 'effect', 'context',
			'error', 'bug', 'fix', 'feature', 'refactor', 'optimize',
		];

		const lowerText = text.toLowerCase();
		for (const keyword of techKeywords) {
			if (lowerText.includes(keyword)) {
				topics.push(keyword);
			}
		}

		return topics.slice(0, 5);
	}

	private getDefaultKnowledge(): IProjectKnowledge {
		const folders = this.workspaceService.getWorkspace().folders;
		const rootUri = folders.length > 0 ? folders[0].uri : URI.file('/');

		const defaultStructure: IProjectStructure = {
			rootUri,
			name: folders.length > 0 ? folders[0].name : 'Unknown',
			type: ProjectType.Unknown,
			directories: [],
			keyFiles: [],
			totalFiles: 0,
			totalLines: 0,
		};

		const defaultTechStack: ITechStack = {
			languages: [],
			frameworks: [],
			buildTools: [],
			testingFrameworks: [],
			packageManager: 'unknown',
		};

		const defaultCodeStyle: ICodeStyle = {
			naming: {
				variables: 'camelCase',
				functions: 'camelCase',
				classes: 'PascalCase',
				constants: 'UPPER_SNAKE_CASE',
				files: 'kebab-case',
			},
			formatting: {
				indentSize: 2,
				indentStyle: 'spaces',
				quotes: 'single',
				semicolons: true,
				trailingComma: 'es5',
				lineWidth: 100,
			},
			patterns: {
				componentStyle: 'function',
				asyncStyle: 'async/await',
				errorHandling: 'try-catch',
			},
		};

		return {
			version: '1.0.0',
			lastUpdated: Date.now(),
			structure: defaultStructure,
			techStack: defaultTechStack,
			codeStyle: defaultCodeStyle,
			decisions: [],
			summaries: [],
			customKnowledge: {},
		};
	}
}
