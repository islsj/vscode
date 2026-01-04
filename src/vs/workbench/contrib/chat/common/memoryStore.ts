/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 记忆存储服务模块
 *
 * 本文件定义了聊天记忆存储服务，用于持久化存储：
 * - 用户偏好设置（user类型）
 * - 项目上下文信息（project类型）
 * - 会话临时记忆（session类型）
 *
 * 功能：
 * - 记忆的CRUD操作
 * - 按类型、标签、关键词搜索
 * - 相关性评分和排序
 * - 导出/导入记忆数据
 */

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';

/** 记忆存储服务的依赖注入标识符 */
export const IMemoryStoreService = createDecorator<IMemoryStoreService>('memoryStoreService');

/**
 * 记忆条目接口
 * 表示存储的单条记忆
 */
export interface IMemory {
	/** 记忆唯一标识符 */
	id: string;
	/** 记忆类型：user-用户级、project-项目级、session-会话级 */
	type: 'user' | 'project' | 'session';
	/** 记忆内容 */
	content: string;
	/** 标签列表 */
	tags: string[];
	/** 关联的项目URI（仅project类型） */
	projectUri?: URI;
	/** 创建时间 */
	createdAt: Date;
	/** 更新时间 */
	updatedAt: Date;
	/** 重要性级别 */
	importance: 'low' | 'medium' | 'high';
}

/**
 * 记忆搜索选项接口
 */
export interface IMemorySearchOptions {
	/** 按类型过滤 */
	type?: 'user' | 'project' | 'session';
	/** 按标签过滤 */
	tags?: string[];
	/** 按项目URI过滤 */
	projectUri?: URI;
	/** 搜索关键词 */
	query?: string;
	/** 结果数量限制 */
	limit?: number;
}

/**
 * 记忆存储服务接口
 */
export interface IMemoryStoreService {
	readonly _serviceBrand: undefined;

	/** 记忆变更事件 */
	readonly onDidChangeMemories: Event<void>;

	// ===== 记忆CRUD操作 =====
	/** 添加新记忆 */
	addMemory(content: string, type: 'user' | 'project' | 'session', options?: {
		tags?: string[];
		projectUri?: URI;
		importance?: 'low' | 'medium' | 'high';
	}): Promise<IMemory>;

	/** 更新记忆内容 */
	updateMemory(id: string, content: string): Promise<void>;
	/** 删除记忆 */
	deleteMemory(id: string): Promise<void>;
	/** 获取单条记忆 */
	getMemory(id: string): IMemory | undefined;

	// ===== 查询方法 =====
	/** 获取所有用户级记忆 */
	getUserMemories(): IMemory[];
	/** 获取指定项目的记忆 */
	getProjectMemories(projectUri: URI): IMemory[];
	/** 获取会话级记忆 */
	getSessionMemories(): IMemory[];
	/** 获取所有记忆 */
	getAllMemories(projectUri?: URI): IMemory[];
	/** 搜索记忆 */
	searchMemories(options: IMemorySearchOptions): IMemory[];

	// ===== 上下文格式化 =====
	/** 将记忆格式化为上下文字符串 */
	formatMemoriesForContext(memories: IMemory[]): string;
	/** 获取与查询相关的记忆 */
	getRelevantMemories(query: string, projectUri?: URI, maxCount?: number): IMemory[];

	// ===== 管理操作 =====
	/** 清除会话记忆 */
	clearSessionMemories(): void;
	/** 清除项目记忆 */
	clearProjectMemories(projectUri: URI): void;
	/** 导出记忆为JSON */
	exportMemories(): string;
	/** 从JSON导入记忆 */
	importMemories(data: string): Promise<void>;
}

/** 记忆存储键 */
const MEMORY_STORAGE_KEY = 'chat.memories';

/**
 * 存储的记忆格式接口
 * 用于JSON序列化/反序列化
 */
interface StoredMemory {
	id: string;
	type: 'user' | 'project' | 'session';
	content: string;
	tags: string[];
	projectUri?: string;
	createdAt: string;
	updatedAt: string;
	importance: 'low' | 'medium' | 'high';
}

/**
 * 记忆存储服务实现类
 * 提供记忆的持久化存储和检索功能
 */
export class MemoryStoreService extends Disposable implements IMemoryStoreService {
	readonly _serviceBrand: undefined;

	/** 记忆变更事件发射器 */
	private readonly _onDidChangeMemories = this._register(new Emitter<void>());
	readonly onDidChangeMemories = this._onDidChangeMemories.event;

	/** 记忆存储映射（ID -> 记忆对象） */
	private _memories: Map<string, IMemory> = new Map();

	constructor(
		@IStorageService private readonly storageService: IStorageService,
	) {
		super();
		// 初始化时加载记忆
		this._loadMemories();

		// 状态保存前持久化记忆
		this._register(this.storageService.onWillSaveState(() => {
			this._saveMemories();
		}));
	}

	/** 从存储加载记忆 */
	private _loadMemories(): void {
		const stored = this.storageService.get(MEMORY_STORAGE_KEY, StorageScope.APPLICATION);
		if (stored) {
			try {
				const parsed: StoredMemory[] = JSON.parse(stored);
				for (const mem of parsed) {
					this._memories.set(mem.id, {
						...mem,
						projectUri: mem.projectUri ? URI.parse(mem.projectUri) : undefined,
						createdAt: new Date(mem.createdAt),
						updatedAt: new Date(mem.updatedAt),
					});
				}
			} catch {
				// 数据无效，从空开始
			}
		}
	}

	/** 保存记忆到存储（不保存session类型） */
	private _saveMemories(): void {
		const toStore: StoredMemory[] = Array.from(this._memories.values())
			.filter(m => m.type !== 'session') // 不持久化会话记忆
			.map(m => ({
				...m,
				projectUri: m.projectUri?.toString(),
				createdAt: m.createdAt.toISOString(),
				updatedAt: m.updatedAt.toISOString(),
			}));

		this.storageService.store(
			MEMORY_STORAGE_KEY,
			JSON.stringify(toStore),
			StorageScope.APPLICATION,
			StorageTarget.USER
		);
	}

	/**
	 * 添加新记忆
	 * @param content 记忆内容
	 * @param type 记忆类型
	 * @param options 可选配置（标签、项目URI、重要性）
	 */
	async addMemory(content: string, type: 'user' | 'project' | 'session', options?: {
		tags?: string[];
		projectUri?: URI;
		importance?: 'low' | 'medium' | 'high';
	}): Promise<IMemory> {
		const id = this._generateId();
		const now = new Date();

		const memory: IMemory = {
			id,
			type,
			content,
			tags: options?.tags || [],
			projectUri: options?.projectUri,
			createdAt: now,
			updatedAt: now,
			importance: options?.importance || 'medium',
		};

		this._memories.set(id, memory);
		this._onDidChangeMemories.fire();

		// 非会话类型需要持久化
		if (type !== 'session') {
			this._saveMemories();
		}

		return memory;
	}

	/** 更新记忆内容 */
	async updateMemory(id: string, content: string): Promise<void> {
		const memory = this._memories.get(id);
		if (memory) {
			memory.content = content;
			memory.updatedAt = new Date();
			this._onDidChangeMemories.fire();

			if (memory.type !== 'session') {
				this._saveMemories();
			}
		}
	}

	async deleteMemory(id: string): Promise<void> {
		const memory = this._memories.get(id);
		if (memory) {
			this._memories.delete(id);
			this._onDidChangeMemories.fire();

			if (memory.type !== 'session') {
				this._saveMemories();
			}
		}
	}

	getMemory(id: string): IMemory | undefined {
		return this._memories.get(id);
	}

	getUserMemories(): IMemory[] {
		return Array.from(this._memories.values()).filter(m => m.type === 'user');
	}

	getProjectMemories(projectUri: URI): IMemory[] {
		return Array.from(this._memories.values()).filter(
			m => m.type === 'project' && m.projectUri?.toString() === projectUri.toString()
		);
	}

	getSessionMemories(): IMemory[] {
		return Array.from(this._memories.values()).filter(m => m.type === 'session');
	}

	getAllMemories(projectUri?: URI): IMemory[] {
		const userMemories = this.getUserMemories();
		const sessionMemories = this.getSessionMemories();

		if (projectUri) {
			const projectMemories = this.getProjectMemories(projectUri);
			return [...userMemories, ...projectMemories, ...sessionMemories];
		}

		return [...userMemories, ...sessionMemories];
	}

	searchMemories(options: IMemorySearchOptions): IMemory[] {
		let results = Array.from(this._memories.values());

		if (options.type) {
			results = results.filter(m => m.type === options.type);
		}

		if (options.projectUri) {
			results = results.filter(
				m => m.type === 'user' || m.projectUri?.toString() === options.projectUri?.toString()
			);
		}

		if (options.tags && options.tags.length > 0) {
			results = results.filter(m =>
				options.tags!.some(tag => m.tags.includes(tag))
			);
		}

		if (options.query) {
			const lowerQuery = options.query.toLowerCase();
			results = results.filter(m =>
				m.content.toLowerCase().includes(lowerQuery) ||
				m.tags.some(t => t.toLowerCase().includes(lowerQuery))
			);
		}

		if (options.limit) {
			results = results.slice(0, options.limit);
		}

		return results;
	}

	formatMemoriesForContext(memories: IMemory[]): string {
		if (memories.length === 0) {
			return '';
		}

		const lines: string[] = ['# Memories', ''];

		const userMemories = memories.filter(m => m.type === 'user');
		const projectMemories = memories.filter(m => m.type === 'project');
		const sessionMemories = memories.filter(m => m.type === 'session');

		if (userMemories.length > 0) {
			lines.push('## User Preferences');
			for (const m of userMemories) {
				lines.push(`- ${m.content}`);
			}
			lines.push('');
		}

		if (projectMemories.length > 0) {
			lines.push('## Project Context');
			for (const m of projectMemories) {
				lines.push(`- ${m.content}`);
			}
			lines.push('');
		}

		if (sessionMemories.length > 0) {
			lines.push('## Session Notes');
			for (const m of sessionMemories) {
				lines.push(`- ${m.content}`);
			}
			lines.push('');
		}

		return lines.join('\n');
	}

	/**
	 * 获取与查询相关的记忆
	 * 使用评分算法对记忆进行相关性排序
	 * @param query 查询字符串
	 * @param projectUri 项目URI（可选）
	 * @param maxCount 最大返回数量
	 */
	getRelevantMemories(query: string, projectUri?: URI, maxCount: number = 10): IMemory[] {
		const allMemories = this.getAllMemories(projectUri);

		// 按相关性对记忆评分
		const scored = allMemories.map(memory => {
			let score = 0;
			const lowerQuery = query.toLowerCase();
			const lowerContent = memory.content.toLowerCase();

			// 内容完全匹配
			if (lowerContent.includes(lowerQuery)) {
				score += 10;
			}

			// 单词重叠
			const queryWords = lowerQuery.split(/\s+/);
			for (const word of queryWords) {
				if (lowerContent.includes(word)) {
					score += 2;
				}
			}

			// 标签匹配
			for (const tag of memory.tags) {
				if (lowerQuery.includes(tag.toLowerCase())) {
					score += 5;
				}
			}

			// 重要性权重调整
			if (memory.importance === 'high') {
				score *= 1.5;
			} else if (memory.importance === 'low') {
				score *= 0.5;
			}

			return { memory, score };
		});

		// 过滤、排序并返回前N条
		return scored
			.filter(s => s.score > 0)
			.sort((a, b) => b.score - a.score)
			.slice(0, maxCount)
			.map(s => s.memory);
	}

	/** 清除所有会话记忆 */
	clearSessionMemories(): void {
		for (const [id, memory] of this._memories) {
			if (memory.type === 'session') {
				this._memories.delete(id);
			}
		}
		this._onDidChangeMemories.fire();
	}

	/** 清除指定项目的所有记忆 */
	clearProjectMemories(projectUri: URI): void {
		for (const [id, memory] of this._memories) {
			if (memory.type === 'project' && memory.projectUri?.toString() === projectUri.toString()) {
				this._memories.delete(id);
			}
		}
		this._saveMemories();
		this._onDidChangeMemories.fire();
	}

	/** 导出记忆为JSON字符串 */
	exportMemories(): string {
		const memories = Array.from(this._memories.values())
			.filter(m => m.type !== 'session')
			.map(m => ({
				...m,
				projectUri: m.projectUri?.toString(),
				createdAt: m.createdAt.toISOString(),
				updatedAt: m.updatedAt.toISOString(),
			}));
		return JSON.stringify(memories, null, 2);
	}

	/** 从JSON字符串导入记忆 */
	async importMemories(data: string): Promise<void> {
		try {
			const parsed: StoredMemory[] = JSON.parse(data);
			for (const mem of parsed) {
				if (mem.type === 'session') { continue; }

				this._memories.set(mem.id, {
					...mem,
					projectUri: mem.projectUri ? URI.parse(mem.projectUri) : undefined,
					createdAt: new Date(mem.createdAt),
					updatedAt: new Date(mem.updatedAt),
				});
			}
			this._saveMemories();
			this._onDidChangeMemories.fire();
		} catch {
			throw new Error('Invalid memory data format');
		}
	}

	/** 生成唯一ID */
	private _generateId(): string {
		return Math.random().toString(36).substring(2, 15) + Date.now().toString(36);
	}
}
