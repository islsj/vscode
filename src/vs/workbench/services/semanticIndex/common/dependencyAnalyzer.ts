/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { IFileAnalysis, ASTParser } from './astParser.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import * as path from '../../../../base/common/path.js';

/**
 * 依赖关系
 */
export interface IDependency {
	from: URI;
	to: URI;
	importedSymbols: string[];
}

/**
 * 符号引用
 */
export interface ISymbolReference {
	symbol: string;
	definedIn: URI;
	referencedIn: URI[];
}

/**
 * 依赖图
 */
export interface IDependencyGraph {
	files: Map<string, IFileAnalysis>;
	dependencies: IDependency[];
	symbolReferences: Map<string, ISymbolReference>;
}

/**
 * 跨文件依赖分析器
 */
export class DependencyAnalyzer {
	private readonly parser: ASTParser;
	private readonly fileAnalysisCache: Map<string, IFileAnalysis> = new Map();

	constructor(
		@IFileService private readonly fileService: IFileService,
		@ILogService private readonly logService: ILogService,
	) {
		this.parser = new ASTParser();
	}

	/**
	 * 分析工作区依赖关系
	 */
	async analyzeWorkspace(files: URI[]): Promise<IDependencyGraph> {
		const graph: IDependencyGraph = {
			files: new Map(),
			dependencies: [],
			symbolReferences: new Map()
		};

		// 第一遍：分析所有文件
		for (const uri of files) {
			try {
				const analysis = await this.analyzeFile(uri);
				graph.files.set(uri.toString(), analysis);
			} catch (e) {
				this.logService.warn(`[DependencyAnalyzer] Failed to analyze: ${uri.fsPath}`, e);
			}
		}

		// 第二遍：解析依赖关系
		for (const [uriString, analysis] of graph.files) {
			const fromUri = URI.parse(uriString);

			for (const importInfo of analysis.imports) {
				const resolvedUri = this.resolveImportPath(fromUri, importInfo.modulePath);
				if (resolvedUri && graph.files.has(resolvedUri.toString())) {
					graph.dependencies.push({
						from: fromUri,
						to: resolvedUri,
						importedSymbols: importInfo.importedNames
					});

					// 更新符号引用
					for (const symbol of importInfo.importedNames) {
						const key = `${resolvedUri.toString()}#${symbol}`;
						if (!graph.symbolReferences.has(key)) {
							graph.symbolReferences.set(key, {
								symbol,
								definedIn: resolvedUri,
								referencedIn: []
							});
						}
						graph.symbolReferences.get(key)!.referencedIn.push(fromUri);
					}
				}
			}
		}

		this.logService.info(`[DependencyAnalyzer] Analyzed ${graph.files.size} files, ${graph.dependencies.length} dependencies`);
		return graph;
	}

	/**
	 * 分析单个文件
	 */
	async analyzeFile(uri: URI): Promise<IFileAnalysis> {
		const cached = this.fileAnalysisCache.get(uri.toString());
		if (cached) {
			return cached;
		}

		const content = await this.fileService.readFile(uri);
		const analysis = this.parser.analyzeFile(uri, content.value.toString());

		this.fileAnalysisCache.set(uri.toString(), analysis);
		return analysis;
	}

	/**
	 * 查找符号的所有引用
	 */
	findReferences(graph: IDependencyGraph, uri: URI, symbolName: string): URI[] {
		const key = `${uri.toString()}#${symbolName}`;
		const ref = graph.symbolReferences.get(key);
		return ref ? ref.referencedIn : [];
	}

	/**
	 * 查找文件的所有依赖
	 */
	findDependencies(graph: IDependencyGraph, uri: URI): URI[] {
		return graph.dependencies
			.filter(d => d.from.toString() === uri.toString())
			.map(d => d.to);
	}

	/**
	 * 查找依赖于该文件的所有文件
	 */
	findDependents(graph: IDependencyGraph, uri: URI): URI[] {
		return graph.dependencies
			.filter(d => d.to.toString() === uri.toString())
			.map(d => d.from);
	}

	/**
	 * 获取影响范围（修改该文件可能影响的文件）
	 */
	getImpactScope(graph: IDependencyGraph, uri: URI, depth: number = 2): URI[] {
		const visited = new Set<string>();
		const result: URI[] = [];

		const traverse = (currentUri: URI, currentDepth: number) => {
			if (currentDepth > depth || visited.has(currentUri.toString())) {
				return;
			}
			visited.add(currentUri.toString());

			const dependents = this.findDependents(graph, currentUri);
			for (const dep of dependents) {
				if (!visited.has(dep.toString())) {
					result.push(dep);
					traverse(dep, currentDepth + 1);
				}
			}
		};

		traverse(uri, 0);
		return result;
	}

	/**
	 * 解析导入路径
	 */
	private resolveImportPath(fromUri: URI, importPath: string): URI | undefined {
		// 跳过 node_modules 导入
		if (!importPath.startsWith('.') && !importPath.startsWith('/')) {
			return undefined;
		}

		const fromDir = path.dirname(fromUri.fsPath);
		let resolvedPath = path.resolve(fromDir, importPath);

		// 尝试添加扩展名
		const extensions = ['.ts', '.tsx', '.js', '.jsx', ''];
		for (const ext of extensions) {
			const tryPath = resolvedPath + ext;
			// 简化检查，实际应该用 fileService.exists
			if (ext === '' || resolvedPath.endsWith(ext)) {
				continue;
			}
			resolvedPath = tryPath;
			break;
		}

		// 尝试 index 文件
		if (!resolvedPath.match(/\.\w+$/)) {
			resolvedPath = path.join(resolvedPath, 'index.ts');
		}

		return URI.file(resolvedPath);
	}

	/**
	 * 清除缓存
	 */
	clearCache(): void {
		this.fileAnalysisCache.clear();
	}

	/**
	 * 删除文件缓存
	 */
	invalidateFile(uri: URI): void {
		this.fileAnalysisCache.delete(uri.toString());
	}
}
