/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';

export const IRAGService = createDecorator<IRAGService>('ragService');

export interface IKnowledgeSource {
	id: string;
	name: string;
	type: 'workspace' | 'file' | 'url' | 'custom';
	uri?: URI;
	enabled: boolean;
	lastIndexed?: Date;
	documentCount?: number;
}

export interface IRAGDocument {
	id: string;
	sourceId: string;
	uri: URI;
	content: string;
	metadata: Record<string, unknown>;
	embedding?: number[];
}

export interface IRAGSearchResult {
	document: IRAGDocument;
	score: number;
	highlights?: string[];
}

export interface IRAGConfig {
	enabled: boolean;
	chunkSize: number;
	chunkOverlap: number;
	maxResults: number;
	minScore: number;
	embeddingModel: string;
}

export interface IRAGService {
	readonly _serviceBrand: undefined;

	readonly onDidChangeKnowledgeSources: Event<void>;
	readonly onDidUpdateIndex: Event<string>;

	// Configuration
	getConfig(): IRAGConfig;
	updateConfig(config: Partial<IRAGConfig>): Promise<void>;

	// Knowledge Sources
	addKnowledgeSource(source: Omit<IKnowledgeSource, 'id'>): Promise<IKnowledgeSource>;
	removeKnowledgeSource(id: string): Promise<void>;
	getKnowledgeSources(): IKnowledgeSource[];
	enableKnowledgeSource(id: string, enabled: boolean): Promise<void>;

	// Indexing
	indexWorkspace(workspaceUri: URI): Promise<void>;
	indexFile(fileUri: URI): Promise<void>;
	indexContent(sourceId: string, content: string, metadata?: Record<string, unknown>): Promise<void>;
	reindexSource(sourceId: string): Promise<void>;

	// Search
	search(query: string, options?: { maxResults?: number; minScore?: number; sourceIds?: string[] }): Promise<IRAGSearchResult[]>;

	// Utilities
	getIndexStatus(): { indexed: number; pending: number; failed: number };
	clearIndex(sourceId?: string): Promise<void>;
}

export class RAGService extends Disposable implements IRAGService {
	readonly _serviceBrand: undefined;

	private readonly _onDidChangeKnowledgeSources = this._register(new Emitter<void>());
	readonly onDidChangeKnowledgeSources = this._onDidChangeKnowledgeSources.event;

	private readonly _onDidUpdateIndex = this._register(new Emitter<string>());
	readonly onDidUpdateIndex = this._onDidUpdateIndex.event;

	private _config: IRAGConfig = {
		enabled: true,
		chunkSize: 1000,
		chunkOverlap: 200,
		maxResults: 10,
		minScore: 0.5,
		embeddingModel: 'all-MiniLM-L6-v2',
	};

	private _sources: Map<string, IKnowledgeSource> = new Map();
	private _documents: Map<string, IRAGDocument[]> = new Map();
	private _indexStatus = { indexed: 0, pending: 0, failed: 0 };

	constructor() {
		super();
	}

	getConfig(): IRAGConfig {
		return { ...this._config };
	}

	async updateConfig(config: Partial<IRAGConfig>): Promise<void> {
		this._config = { ...this._config, ...config };
	}

	async addKnowledgeSource(source: Omit<IKnowledgeSource, 'id'>): Promise<IKnowledgeSource> {
		const id = this._generateId();
		const newSource: IKnowledgeSource = { ...source, id };
		this._sources.set(id, newSource);
		this._documents.set(id, []);
		this._onDidChangeKnowledgeSources.fire();
		return newSource;
	}

	async removeKnowledgeSource(id: string): Promise<void> {
		this._sources.delete(id);
		this._documents.delete(id);
		this._onDidChangeKnowledgeSources.fire();
	}

	getKnowledgeSources(): IKnowledgeSource[] {
		return Array.from(this._sources.values());
	}

	async enableKnowledgeSource(id: string, enabled: boolean): Promise<void> {
		const source = this._sources.get(id);
		if (source) {
			source.enabled = enabled;
			this._onDidChangeKnowledgeSources.fire();
		}
	}

	async indexWorkspace(workspaceUri: URI): Promise<void> {
		// TODO: Implement workspace indexing with file system scanning
		this._indexStatus.pending++;
		this._onDidUpdateIndex.fire('workspace');
	}

	async indexFile(fileUri: URI): Promise<void> {
		// TODO: Implement file indexing
		this._indexStatus.pending++;
		this._onDidUpdateIndex.fire(fileUri.toString());
	}

	async indexContent(sourceId: string, content: string, metadata?: Record<string, unknown>): Promise<void> {
		const chunks = this._chunkText(content);
		const docs = this._documents.get(sourceId) || [];

		for (const chunk of chunks) {
			const doc: IRAGDocument = {
				id: this._generateId(),
				sourceId,
				uri: URI.parse(`rag://${sourceId}/${docs.length}`),
				content: chunk,
				metadata: metadata || {},
				embedding: await this._computeEmbedding(chunk),
			};
			docs.push(doc);
		}

		this._documents.set(sourceId, docs);
		this._indexStatus.indexed += chunks.length;

		const source = this._sources.get(sourceId);
		if (source) {
			source.lastIndexed = new Date();
			source.documentCount = docs.length;
		}

		this._onDidUpdateIndex.fire(sourceId);
	}

	async reindexSource(sourceId: string): Promise<void> {
		this._documents.set(sourceId, []);
		const source = this._sources.get(sourceId);
		if (source?.uri) {
			await this.indexFile(source.uri);
		}
	}

	async search(query: string, options?: { maxResults?: number; minScore?: number; sourceIds?: string[] }): Promise<IRAGSearchResult[]> {
		const maxResults = options?.maxResults ?? this._config.maxResults;
		const minScore = options?.minScore ?? this._config.minScore;
		const sourceIds = options?.sourceIds;

		const queryEmbedding = await this._computeEmbedding(query);
		const results: IRAGSearchResult[] = [];

		for (const [sourceId, docs] of this._documents) {
			if (sourceIds && !sourceIds.includes(sourceId)) {
				continue;
			}

			const source = this._sources.get(sourceId);
			if (!source?.enabled) {
				continue;
			}

			for (const doc of docs) {
				if (doc.embedding) {
					const score = this._cosineSimilarity(queryEmbedding, doc.embedding);
					if (score >= minScore) {
						results.push({
							document: doc,
							score,
							highlights: this._extractHighlights(doc.content, query),
						});
					}
				}
			}
		}

		return results
			.sort((a, b) => b.score - a.score)
			.slice(0, maxResults);
	}

	getIndexStatus(): { indexed: number; pending: number; failed: number } {
		return { ...this._indexStatus };
	}

	async clearIndex(sourceId?: string): Promise<void> {
		if (sourceId) {
			this._documents.set(sourceId, []);
			const source = this._sources.get(sourceId);
			if (source) {
				source.documentCount = 0;
			}
		} else {
			this._documents.clear();
			for (const source of this._sources.values()) {
				source.documentCount = 0;
			}
		}
		this._indexStatus = { indexed: 0, pending: 0, failed: 0 };
		this._onDidUpdateIndex.fire(sourceId || 'all');
	}

	private _generateId(): string {
		return Math.random().toString(36).substring(2, 15);
	}

	private _chunkText(text: string): string[] {
		const chunks: string[] = [];
		const { chunkSize, chunkOverlap } = this._config;

		let start = 0;
		while (start < text.length) {
			const end = Math.min(start + chunkSize, text.length);
			chunks.push(text.slice(start, end));
			start += chunkSize - chunkOverlap;
		}

		return chunks;
	}

	private async _computeEmbedding(text: string): Promise<number[]> {
		// Simple TF-IDF-like embedding for now
		// TODO: Replace with actual embedding model
		const words = text.toLowerCase().split(/\s+/);
		const wordFreq = new Map<string, number>();

		for (const word of words) {
			wordFreq.set(word, (wordFreq.get(word) || 0) + 1);
		}

		// Create a simple 128-dimensional embedding
		const embedding = new Array(128).fill(0);
		let i = 0;
		for (const [word, freq] of wordFreq) {
			const hash = this._hashString(word);
			embedding[hash % 128] += freq;
			i++;
			if (i >= 128) { break; }
		}

		// Normalize
		const norm = Math.sqrt(embedding.reduce((sum, val) => sum + val * val, 0));
		return norm > 0 ? embedding.map(v => v / norm) : embedding;
	}

	private _hashString(str: string): number {
		let hash = 0;
		for (let i = 0; i < str.length; i++) {
			const char = str.charCodeAt(i);
			hash = ((hash << 5) - hash) + char;
			hash = hash & hash;
		}
		return Math.abs(hash);
	}

	private _cosineSimilarity(a: number[], b: number[]): number {
		let dotProduct = 0;
		let normA = 0;
		let normB = 0;

		for (let i = 0; i < a.length; i++) {
			dotProduct += a[i] * b[i];
			normA += a[i] * a[i];
			normB += b[i] * b[i];
		}

		const denom = Math.sqrt(normA) * Math.sqrt(normB);
		return denom > 0 ? dotProduct / denom : 0;
	}

	private _extractHighlights(content: string, query: string): string[] {
		const queryWords = query.toLowerCase().split(/\s+/);
		const sentences = content.split(/[.!?]+/);
		const highlights: string[] = [];

		for (const sentence of sentences) {
			const lowerSentence = sentence.toLowerCase();
			if (queryWords.some(word => lowerSentence.includes(word))) {
				highlights.push(sentence.trim());
				if (highlights.length >= 3) { break; }
			}
		}

		return highlights;
	}
}
