/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { IRequestService } from '../../../../platform/request/common/request.js';
import { ICodeChunk, IIndexStatus, ISemanticIndexService, ISemanticSearchOptions, ISemanticSearchResult } from '../common/semanticIndexService.js';
import { CodeChunker } from '../common/codeChunker.js';
import { IndexedDBVectorStore, IVectorStore } from '../common/vectorStore.js';
import { EmbeddingProvider } from '../../../contrib/chat/browser/customLlmProvider/embeddingProvider.js';
import { RerankerProvider } from '../../../contrib/chat/browser/customLlmProvider/rerankerProvider.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';

/**
 * 语义索引服务实现
 */
export class SemanticIndexService extends Disposable implements ISemanticIndexService {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeIndexStatus = this._register(new Emitter<IIndexStatus>());
	readonly onDidChangeIndexStatus: Event<IIndexStatus> = this._onDidChangeIndexStatus.event;

	private readonly vectorStore: IVectorStore;
	private readonly chunker: CodeChunker;
	private readonly embeddingProvider: EmbeddingProvider;
	private readonly rerankerProvider: RerankerProvider;

	private indexStatus: IIndexStatus = {
		isIndexing: false,
		progress: 0,
		totalFiles: 0,
		indexedFiles: 0,
	};

	private readonly excludePatterns = [
		'**/node_modules/**',
		'**/.git/**',
		'**/dist/**',
		'**/build/**',
		'**/out/**',
		'**/*.min.js',
		'**/*.map',
		'**/package-lock.json',
		'**/yarn.lock',
	];

	private readonly supportedExtensions = [
		'.ts', '.tsx', '.js', '.jsx',
		'.py', '.java', '.c', '.cpp', '.h',
		'.go', '.rs', '.rb', '.php',
		'.vue', '.svelte', '.html', '.css', '.scss',
		'.json', '.yaml', '.yml', '.md',
	];

	constructor(
		@IFileService private readonly fileService: IFileService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@IConfigurationService configService: IConfigurationService,
		@ILogService private readonly logService: ILogService,
		@IRequestService requestService: IRequestService,
	) {
		super();

		this.vectorStore = this._register(new IndexedDBVectorStore() as unknown as IndexedDBVectorStore & Disposable);
		this.chunker = new CodeChunker();
		this.embeddingProvider = new EmbeddingProvider(configService, logService);
		this.rerankerProvider = new RerankerProvider(configService, logService, requestService);

		// 监听文件变化，增量更新索引
		this._register(this.fileService.onDidFilesChange(async (e) => {
			// 检查删除的文件
			for (const uri of this.getIndexedFiles()) {
				if (e.contains(uri, 2 /* FileChangeType.DELETED */)) {
					await this.removeFromIndex(uri);
				}
			}
		}));

		this.logService.info('[SemanticIndex] Service initialized');
	}

	getIndexStatus(): IIndexStatus {
		return { ...this.indexStatus };
	}

	private updateStatus(partial: Partial<IIndexStatus>): void {
		this.indexStatus = { ...this.indexStatus, ...partial };
		this._onDidChangeIndexStatus.fire(this.indexStatus);
	}

	async indexWorkspace(token: CancellationToken): Promise<void> {
		if (this.indexStatus.isIndexing) {
			this.logService.warn('[SemanticIndex] Already indexing');
			return;
		}

		this.logService.info('[SemanticIndex] Starting workspace indexing...');
		this.updateStatus({ isIndexing: true, progress: 0, indexedFiles: 0 });

		try {
			const folders = this.workspaceService.getWorkspace().folders;
			const allFiles: URI[] = [];

			// 扫描所有文件
			for (const folder of folders) {
				const files = await this.scanFiles(folder.uri, token);
				allFiles.push(...files);
			}

			this.updateStatus({ totalFiles: allFiles.length });
			this.logService.info(`[SemanticIndex] Found ${allFiles.length} files to index`);

			// 批量处理
			const batchSize = 10;
			for (let i = 0; i < allFiles.length; i += batchSize) {
				if (token.isCancellationRequested) {
					break;
				}

				const batch = allFiles.slice(i, i + batchSize);
				await this.indexBatch(batch, token);

				const progress = Math.round(((i + batch.length) / allFiles.length) * 100);
				this.updateStatus({
					progress,
					indexedFiles: i + batch.length
				});
			}

			this.updateStatus({
				isIndexing: false,
				progress: 100,
				lastIndexTime: new Date()
			});

			this.logService.info('[SemanticIndex] Workspace indexing completed');

		} catch (error) {
			this.logService.error('[SemanticIndex] Indexing failed:', error);
			this.updateStatus({ isIndexing: false });
			throw error;
		}
	}

	private async scanFiles(folderUri: URI, token: CancellationToken): Promise<URI[]> {
		const files: URI[] = [];

		const scan = async (uri: URI): Promise<void> => {
			if (token.isCancellationRequested) {
				return;
			}

			try {
				const stat = await this.fileService.resolve(uri);

				if (stat.isDirectory) {
					// 检查是否应该排除
					const path = uri.path;
					for (const pattern of this.excludePatterns) {
						if (this.matchPattern(path, pattern)) {
							return;
						}
					}

					// 递归扫描子目录
					if (stat.children) {
						for (const child of stat.children) {
							await scan(child.resource);
						}
					}
				} else if (stat.isFile) {
					// 检查文件扩展名
					const ext = this.getExtension(uri.path);
					if (this.supportedExtensions.includes(ext)) {
						files.push(uri);
					}
				}
			} catch (e) {
				// 忽略无法访问的文件
			}
		};

		await scan(folderUri);
		return files;
	}

	private matchPattern(path: string, pattern: string): boolean {
		// 简化的 glob 匹配
		const regexPattern = pattern
			.replace(/\*\*/g, '.*')
			.replace(/\*/g, '[^/]*')
			.replace(/\?/g, '.');
		return new RegExp(regexPattern).test(path);
	}

	private getExtension(path: string): string {
		const lastDot = path.lastIndexOf('.');
		return lastDot >= 0 ? path.substring(lastDot) : '';
	}

	private getLanguageId(uri: URI): string {
		const ext = this.getExtension(uri.path);
		const mapping: Record<string, string> = {
			'.ts': 'typescript',
			'.tsx': 'typescriptreact',
			'.js': 'javascript',
			'.jsx': 'javascriptreact',
			'.py': 'python',
			'.java': 'java',
			'.go': 'go',
			'.rs': 'rust',
			'.rb': 'ruby',
			'.php': 'php',
			'.vue': 'vue',
			'.html': 'html',
			'.css': 'css',
			'.scss': 'scss',
			'.json': 'json',
			'.md': 'markdown',
		};
		return mapping[ext] || 'plaintext';
	}

	private async indexBatch(files: URI[], token: CancellationToken): Promise<void> {
		const allChunks: ICodeChunk[] = [];

		// 读取文件并分块
		for (const uri of files) {
			if (token.isCancellationRequested) {
				return;
			}

			try {
				const content = await this.fileService.readFile(uri);
				const text = content.value.toString();
				const languageId = this.getLanguageId(uri);

				const chunks = this.chunker.chunkFile(uri, text, languageId);
				allChunks.push(...chunks);

			} catch (e) {
				this.logService.warn(`[SemanticIndex] Failed to read file: ${uri.fsPath}`, e);
			}
		}

		if (allChunks.length === 0) {
			return;
		}

		// 生成嵌入向量
		try {
			const texts = allChunks.map(c => c.content);
			const embeddings = await this.embeddingProvider.getEmbeddings(texts, token);

			// 将嵌入向量添加到 chunks
			for (let i = 0; i < allChunks.length; i++) {
				allChunks[i].embedding = embeddings[i];
			}

			// 存储到向量数据库
			await this.vectorStore.upsert(allChunks);

		} catch (e) {
			this.logService.error('[SemanticIndex] Failed to generate embeddings:', e);
		}
	}

	async indexFile(uri: URI, token: CancellationToken): Promise<void> {
		const ext = this.getExtension(uri.path);
		if (!this.supportedExtensions.includes(ext)) {
			return;
		}

		// 检查是否应该排除
		for (const pattern of this.excludePatterns) {
			if (this.matchPattern(uri.path, pattern)) {
				return;
			}
		}

		await this.indexBatch([uri], token);
	}

	async removeFromIndex(uri: URI): Promise<void> {
		await this.vectorStore.delete(uri);
	}

	async search(query: string, options: ISemanticSearchOptions, token: CancellationToken): Promise<ISemanticSearchResult[]> {
		const maxResults = options.maxResults ?? 10;
		const minScore = options.minScore ?? 0.5;

		try {
			// 生成查询的嵌入向量
			const queryEmbedding = await this.embeddingProvider.getEmbedding(query, token);

			// 向量相似度搜索（获取更多结果用于 rerank）
			const candidateCount = maxResults * 3;
			let results = await this.vectorStore.search(queryEmbedding, candidateCount, minScore);

			// 按文件类型过滤
			if (options.fileTypes && options.fileTypes.length > 0) {
				results = results.filter(r => {
					const ext = this.getExtension(r.chunk.uri.path);
					return options.fileTypes!.includes(ext);
				});
			}

			// 使用 Reranker 精排
			if (results.length > 1) {
				const documents = results.map(r => r.chunk.content);
				const rerankedResults = await this.rerankerProvider.rerank(query, documents, maxResults, token);

				// 根据 rerank 结果重新排序
				const reorderedResults: ISemanticSearchResult[] = [];
				for (const rr of rerankedResults) {
					if (rr.index < results.length) {
						reorderedResults.push({
							chunk: results[rr.index].chunk,
							score: rr.relevanceScore,
						});
					}
				}
				return reorderedResults.slice(0, maxResults);
			}

			return results.slice(0, maxResults);

		} catch (e) {
			this.logService.error('[SemanticIndex] Search failed:', e);
			return [];
		}
	}

	async clearIndex(): Promise<void> {
		await this.vectorStore.clear();
		this.updateStatus({
			progress: 0,
			totalFiles: 0,
			indexedFiles: 0,
			lastIndexTime: undefined
		});
		this.logService.info('[SemanticIndex] Index cleared');
	}

	private getIndexedFiles(): URI[] {
		// 简化实现：返回空数组，增量更新在完整实现中处理
		return [];
	}
}

// 注册服务
registerSingleton(ISemanticIndexService, SemanticIndexService, InstantiationType.Delayed);
