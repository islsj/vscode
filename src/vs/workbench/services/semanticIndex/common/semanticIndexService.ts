/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { Event } from '../../../../base/common/event.js';
import { URI } from '../../../../base/common/uri.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';

export const ISemanticIndexService = createDecorator<ISemanticIndexService>('semanticIndexService');

/**
 * 代码块接口
 */
export interface ICodeChunk {
	id: string;
	uri: URI;
	startLine: number;
	endLine: number;
	content: string;
	type: 'function' | 'class' | 'block' | 'file';
	name?: string;
	embedding?: number[];
}

/**
 * 语义搜索结果
 */
export interface ISemanticSearchResult {
	chunk: ICodeChunk;
	score: number;
}

/**
 * 索引状态
 */
export interface IIndexStatus {
	isIndexing: boolean;
	progress: number;  // 0-100
	totalFiles: number;
	indexedFiles: number;
	lastIndexTime?: Date;
}

/**
 * 搜索选项
 */
export interface ISemanticSearchOptions {
	maxResults?: number;      // 默认 10
	minScore?: number;        // 默认 0.5
	fileTypes?: string[];     // 过滤文件类型
}

/**
 * 语义索引服务接口
 */
export interface ISemanticIndexService {
	readonly _serviceBrand: undefined;

	// 索引状态
	readonly onDidChangeIndexStatus: Event<IIndexStatus>;
	getIndexStatus(): IIndexStatus;

	// 索引操作
	indexWorkspace(token: CancellationToken): Promise<void>;
	indexFile(uri: URI, token: CancellationToken): Promise<void>;
	removeFromIndex(uri: URI): Promise<void>;

	// 语义搜索
	search(query: string, options: ISemanticSearchOptions, token: CancellationToken): Promise<ISemanticSearchResult[]>;

	// 清理
	clearIndex(): Promise<void>;
}
