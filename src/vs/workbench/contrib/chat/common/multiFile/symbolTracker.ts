/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import {
	ISymbolTrackerService as ISymbolTrackerServiceType,
	ISymbolReference,
	SymbolReferenceKind,
	IRenameImpact,
	RiskLevel,
	IDependencyGraph,
	IDependencyNode,
	IDependencyEdge,
} from './types.js';

export const ISymbolTrackerService = createDecorator<ISymbolTrackerServiceType>('symbolTrackerService');

/**
 * 符号追踪器实现
 * 用于追踪符号在整个项目中的引用
 */
export class SymbolTrackerService extends Disposable implements ISymbolTrackerServiceType {
	declare readonly _serviceBrand: undefined;

	private readonly supportedExtensions = [
		'.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
		'.vue', '.svelte',
		'.py', '.java', '.go', '.rs', '.rb', '.php',
		'.css', '.scss', '.less',
		'.json', '.yaml', '.yml',
	];

	constructor(
		@IFileService private readonly fileService: IFileService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	/**
	 * 查找符号的所有引用
	 */
	async findReferences(symbol: string, scope?: URI[]): Promise<ISymbolReference[]> {
		this.logService.info(`[SymbolTracker] Finding references for: ${symbol}`);

		const references: ISymbolReference[] = [];
		const files = scope || await this.getWorkspaceFiles();

		for (const uri of files) {
			try {
				const fileRefs = await this.findReferencesInFile(symbol, uri);
				references.push(...fileRefs);
			} catch (error) {
				this.logService.warn(`[SymbolTracker] Error scanning file ${uri.fsPath}:`, error);
			}
		}

		this.logService.info(`[SymbolTracker] Found ${references.length} references for: ${symbol}`);
		return references;
	}

	/**
	 * 分析重命名影响
	 */
	async analyzeRenameImpact(oldName: string, newName: string, scope?: URI[]): Promise<IRenameImpact> {
		this.logService.info(`[SymbolTracker] Analyzing rename impact: ${oldName} → ${newName}`);

		const references = await this.findReferences(oldName, scope);
		const affectedFiles = [...new Set(references.map(r => r.uri.toString()))].map(s => URI.parse(s));

		const warnings: string[] = [];

		// 检查新名称是否已存在
		const existingRefs = await this.findReferences(newName, scope);
		if (existingRefs.length > 0) {
			warnings.push(`警告: 名称 "${newName}" 已存在于 ${existingRefs.length} 处，可能造成冲突`);
		}

		// 检查是否影响导出
		const hasExportRefs = references.some(r => r.kind === SymbolReferenceKind.Export);
		if (hasExportRefs) {
			warnings.push('警告: 此符号被导出，重命名可能影响外部依赖');
		}

		// 计算风险级别
		let riskLevel = RiskLevel.Low;
		if (affectedFiles.length > 5) {
			riskLevel = RiskLevel.Medium;
		}
		if (affectedFiles.length > 15 || hasExportRefs) {
			riskLevel = RiskLevel.High;
		}

		return {
			oldName,
			newName,
			affectedFiles,
			totalReferences: references.length,
			references,
			riskLevel,
			warnings,
		};
	}

	/**
	 * 获取符号依赖图
	 */
	async getDependencyGraph(uri: URI): Promise<IDependencyGraph> {
		this.logService.info(`[SymbolTracker] Building dependency graph for: ${uri.fsPath}`);

		const nodes: IDependencyNode[] = [];
		const edges: IDependencyEdge[] = [];

		try {
			const content = await this.fileService.readFile(uri);
			const text = content.value.toString();

			// 解析当前文件的符号
			const fileNode: IDependencyNode = {
				id: uri.toString(),
				uri,
				name: uri.path.split('/').pop() || '',
				kind: 'file',
			};
			nodes.push(fileNode);

			// 解析 import 语句
			const imports = this.parseImports(text, uri);
			for (const imp of imports) {
				const importNode: IDependencyNode = {
					id: imp.uri.toString(),
					uri: imp.uri,
					name: imp.name,
					kind: 'file',
				};

				if (!nodes.find(n => n.id === importNode.id)) {
					nodes.push(importNode);
				}

				edges.push({
					from: fileNode.id,
					to: importNode.id,
					kind: 'imports',
				});
			}

			// 解析类和接口
			const classMatches = text.matchAll(/(?:export\s+)?(?:abstract\s+)?class\s+(\w+)(?:\s+extends\s+(\w+))?(?:\s+implements\s+([\w,\s]+))?/g);
			for (const match of classMatches) {
				const className = match[1];
				const extendsClass = match[2];
				const implementsInterfaces = match[3];

				const classNode: IDependencyNode = {
					id: `${uri.toString()}#${className}`,
					uri,
					name: className,
					kind: 'class',
				};
				nodes.push(classNode);

				if (extendsClass) {
					edges.push({
						from: classNode.id,
						to: extendsClass,
						kind: 'extends',
					});
				}

				if (implementsInterfaces) {
					const interfaces = implementsInterfaces.split(',').map(i => i.trim());
					for (const iface of interfaces) {
						edges.push({
							from: classNode.id,
							to: iface,
							kind: 'implements',
						});
					}
				}
			}

		} catch (error) {
			this.logService.error(`[SymbolTracker] Error building dependency graph:`, error);
		}

		return { nodes, edges };
	}

	/**
	 * 查找符号定义
	 */
	async findDefinition(symbol: string, fromUri: URI): Promise<ISymbolReference | undefined> {
		const references = await this.findReferences(symbol);
		return references.find(r =>
			r.kind === SymbolReferenceKind.Definition ||
			r.kind === SymbolReferenceKind.Declaration
		);
	}

	/**
	 * 在单个文件中查找引用
	 */
	private async findReferencesInFile(symbol: string, uri: URI): Promise<ISymbolReference[]> {
		const references: ISymbolReference[] = [];

		try {
			const content = await this.fileService.readFile(uri);
			const text = content.value.toString();
			const lines = text.split('\n');

			// 创建符号匹配正则（匹配完整单词）
			const symbolRegex = new RegExp(`\\b${this.escapeRegExp(symbol)}\\b`, 'g');

			for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
				const line = lines[lineIndex];
				let match;

				while ((match = symbolRegex.exec(line)) !== null) {
					const kind = this.determineReferenceKind(line, match.index, symbol);

					references.push({
						uri,
						range: new Range(
							lineIndex + 1,
							match.index + 1,
							lineIndex + 1,
							match.index + symbol.length + 1
						),
						kind,
						context: line.trim(),
					});
				}
			}
		} catch {
			// 文件读取失败，跳过
		}

		return references;
	}

	/**
	 * 确定引用类型
	 */
	private determineReferenceKind(line: string, position: number, symbol: string): SymbolReferenceKind {
		const beforeSymbol = line.substring(0, position).trim();
		void symbol; // Reserved for future use

		// 检查是否是导入
		if (line.includes('import ') && line.includes('from ')) {
			return SymbolReferenceKind.Import;
		}

		// 检查是否是导出
		if (beforeSymbol.endsWith('export ') || beforeSymbol.endsWith('export default ')) {
			return SymbolReferenceKind.Export;
		}

		// 检查是否是定义
		if (
			beforeSymbol.endsWith('class ') ||
			beforeSymbol.endsWith('interface ') ||
			beforeSymbol.endsWith('type ') ||
			beforeSymbol.endsWith('enum ') ||
			beforeSymbol.endsWith('function ') ||
			beforeSymbol.endsWith('const ') ||
			beforeSymbol.endsWith('let ') ||
			beforeSymbol.endsWith('var ')
		) {
			return SymbolReferenceKind.Definition;
		}

		// 检查是否是实现
		if (beforeSymbol.endsWith('implements ') || beforeSymbol.includes('implements ')) {
			return SymbolReferenceKind.Implementation;
		}

		return SymbolReferenceKind.Reference;
	}

	/**
	 * 解析 import 语句
	 */
	private parseImports(text: string, baseUri: URI): Array<{ name: string; uri: URI }> {
		const imports: Array<{ name: string; uri: URI }> = [];

		// 匹配 ES6 import
		const importRegex = /import\s+(?:(?:\{[^}]*\}|\*\s+as\s+\w+|\w+)\s+from\s+)?['"]([^'"]+)['"]/g;
		let match;

		while ((match = importRegex.exec(text)) !== null) {
			const importPath = match[1];
			const resolvedUri = this.resolveImportPath(importPath, baseUri);
			if (resolvedUri) {
				imports.push({
					name: importPath.split('/').pop() || importPath,
					uri: resolvedUri,
				});
			}
		}

		return imports;
	}

	/**
	 * 解析导入路径
	 */
	private resolveImportPath(importPath: string, baseUri: URI): URI | null {
		if (importPath.startsWith('.')) {
			// 相对路径
			const basePath = URI.joinPath(baseUri, '..');
			let resolved = URI.joinPath(basePath, importPath);

			// 尝试添加扩展名
			if (!importPath.includes('.')) {
				for (const ext of ['.ts', '.tsx', '.js', '.jsx']) {
					const withExt = URI.joinPath(basePath, importPath + ext);
					// 这里简化处理，实际应该检查文件是否存在
					resolved = withExt;
					break;
				}
			}

			return resolved;
		}

		// 包导入，返回 null
		return null;
	}

	/**
	 * 获取工作区所有支持的文件
	 */
	private async getWorkspaceFiles(): Promise<URI[]> {
		const files: URI[] = [];
		const folders = this.workspaceService.getWorkspace().folders;

		for (const folder of folders) {
			try {
				const folderFiles = await this.scanDirectory(folder.uri);
				files.push(...folderFiles);
			} catch (error) {
				this.logService.warn(`[SymbolTracker] Error scanning folder ${folder.uri.fsPath}:`, error);
			}
		}

		return files;
	}

	/**
	 * 递归扫描目录
	 */
	private async scanDirectory(uri: URI, depth: number = 0): Promise<URI[]> {
		if (depth > 10) {
			return []; // 防止过深递归
		}

		const files: URI[] = [];

		try {
			const entries = await this.fileService.resolve(uri);

			if (entries.children) {
				for (const child of entries.children) {
					// 跳过 node_modules 和隐藏目录
					const name = child.name;
					if (name === 'node_modules' || name === '.git' || name.startsWith('.')) {
						continue;
					}

					if (child.isDirectory) {
						const subFiles = await this.scanDirectory(child.resource, depth + 1);
						files.push(...subFiles);
					} else if (child.isFile) {
						const ext = '.' + name.split('.').pop();
						if (this.supportedExtensions.includes(ext)) {
							files.push(child.resource);
						}
					}
				}
			}
		} catch {
			// 目录访问失败，跳过
		}

		return files;
	}

	/**
	 * 转义正则表达式特殊字符
	 */
	private escapeRegExp(string: string): string {
		return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	}
}
