/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { ICodeChunk } from './semanticIndexService.js';

/**
 * 符号信息
 */
export interface ISymbolInfo {
	name: string;
	kind: 'function' | 'class' | 'interface' | 'type' | 'variable' | 'method' | 'property';
	startLine: number;
	endLine: number;
	children?: ISymbolInfo[];
}

/**
 * 导入信息
 */
export interface IImportInfo {
	modulePath: string;
	importedNames: string[];
	isDefault: boolean;
	isNamespace: boolean;
	line: number;
}

/**
 * 导出信息
 */
export interface IExportInfo {
	name: string;
	kind: 'function' | 'class' | 'interface' | 'type' | 'variable' | 'default';
	line: number;
}

/**
 * 文件分析结果
 */
export interface IFileAnalysis {
	uri: URI;
	symbols: ISymbolInfo[];
	imports: IImportInfo[];
	exports: IExportInfo[];
	chunks: ICodeChunk[];
}

/**
 * TypeScript/JavaScript AST 解析器
 * 使用正则表达式实现轻量级解析（不依赖 TypeScript 编译器）
 */
export class ASTParser {

	/**
	 * 分析 TypeScript/JavaScript 文件
	 */
	analyzeFile(uri: URI, content: string): IFileAnalysis {
		const lines = content.split('\n');

		return {
			uri,
			symbols: this.extractSymbols(content, lines),
			imports: this.extractImports(content, lines),
			exports: this.extractExports(content, lines),
			chunks: this.createSemanticChunks(uri, content, lines)
		};
	}

	/**
	 * 提取符号信息
	 */
	private extractSymbols(content: string, lines: string[]): ISymbolInfo[] {
		const symbols: ISymbolInfo[] = [];

		// 函数定义
		const functionPattern = /^(\s*)(export\s+)?(async\s+)?function\s+(\w+)/gm;
		let match;
		while ((match = functionPattern.exec(content)) !== null) {
			const startLine = this.getLineNumber(content, match.index);
			const endLine = this.findBlockEnd(lines, startLine - 1);
			symbols.push({
				name: match[4],
				kind: 'function',
				startLine,
				endLine
			});
		}

		// 类定义
		const classPattern = /^(\s*)(export\s+)?(abstract\s+)?class\s+(\w+)/gm;
		while ((match = classPattern.exec(content)) !== null) {
			const startLine = this.getLineNumber(content, match.index);
			const endLine = this.findBlockEnd(lines, startLine - 1);
			const methods = this.extractClassMethods(lines, startLine - 1, endLine - 1);
			symbols.push({
				name: match[4],
				kind: 'class',
				startLine,
				endLine,
				children: methods
			});
		}

		// 接口定义
		const interfacePattern = /^(\s*)(export\s+)?interface\s+(\w+)/gm;
		while ((match = interfacePattern.exec(content)) !== null) {
			const startLine = this.getLineNumber(content, match.index);
			const endLine = this.findBlockEnd(lines, startLine - 1);
			symbols.push({
				name: match[3],
				kind: 'interface',
				startLine,
				endLine
			});
		}

		// 类型定义
		const typePattern = /^(\s*)(export\s+)?type\s+(\w+)/gm;
		while ((match = typePattern.exec(content)) !== null) {
			const startLine = this.getLineNumber(content, match.index);
			const endLine = this.findTypeEnd(lines, startLine - 1);
			symbols.push({
				name: match[3],
				kind: 'type',
				startLine,
				endLine
			});
		}

		// 箭头函数/const 函数
		const arrowFunctionPattern = /^(\s*)(export\s+)?const\s+(\w+)\s*=\s*(async\s+)?(\([^)]*\)|[^=])\s*=>/gm;
		while ((match = arrowFunctionPattern.exec(content)) !== null) {
			const startLine = this.getLineNumber(content, match.index);
			const endLine = this.findStatementEnd(lines, startLine - 1);
			symbols.push({
				name: match[3],
				kind: 'function',
				startLine,
				endLine
			});
		}

		return symbols.sort((a, b) => a.startLine - b.startLine);
	}

	/**
	 * 提取类方法
	 */
	private extractClassMethods(lines: string[], startLine: number, endLine: number): ISymbolInfo[] {
		const methods: ISymbolInfo[] = [];
		const methodPattern = /^\s*(public\s+|private\s+|protected\s+)?(static\s+)?(async\s+)?(\w+)\s*\(/;

		for (let i = startLine + 1; i < endLine; i++) {
			const line = lines[i];
			const match = line.match(methodPattern);
			if (match && match[4] !== 'constructor') {
				const methodEndLine = this.findBlockEnd(lines, i);
				methods.push({
					name: match[4],
					kind: 'method',
					startLine: i + 1,
					endLine: methodEndLine
				});
			}
		}

		return methods;
	}

	/**
	 * 提取导入信息
	 */
	private extractImports(content: string, lines: string[]): IImportInfo[] {
		const imports: IImportInfo[] = [];

		// import { x, y } from 'module'
		const namedImportPattern = /^import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]/gm;
		let match;
		while ((match = namedImportPattern.exec(content)) !== null) {
			const importedNames = match[1].split(',').map(s => s.trim().split(/\s+as\s+/)[0]);
			imports.push({
				modulePath: match[2],
				importedNames,
				isDefault: false,
				isNamespace: false,
				line: this.getLineNumber(content, match.index)
			});
		}

		// import x from 'module'
		const defaultImportPattern = /^import\s+(\w+)\s+from\s+['"]([^'"]+)['"]/gm;
		while ((match = defaultImportPattern.exec(content)) !== null) {
			imports.push({
				modulePath: match[2],
				importedNames: [match[1]],
				isDefault: true,
				isNamespace: false,
				line: this.getLineNumber(content, match.index)
			});
		}

		// import * as x from 'module'
		const namespaceImportPattern = /^import\s+\*\s+as\s+(\w+)\s+from\s+['"]([^'"]+)['"]/gm;
		while ((match = namespaceImportPattern.exec(content)) !== null) {
			imports.push({
				modulePath: match[2],
				importedNames: [match[1]],
				isDefault: false,
				isNamespace: true,
				line: this.getLineNumber(content, match.index)
			});
		}

		return imports;
	}

	/**
	 * 提取导出信息
	 */
	private extractExports(content: string, lines: string[]): IExportInfo[] {
		const exports: IExportInfo[] = [];

		// export function/class/interface/type
		const exportPattern = /^export\s+(async\s+)?(function|class|interface|type)\s+(\w+)/gm;
		let match;
		while ((match = exportPattern.exec(content)) !== null) {
			exports.push({
				name: match[3],
				kind: match[2] as IExportInfo['kind'],
				line: this.getLineNumber(content, match.index)
			});
		}

		// export const/let/var
		const exportVarPattern = /^export\s+(const|let|var)\s+(\w+)/gm;
		while ((match = exportVarPattern.exec(content)) !== null) {
			exports.push({
				name: match[2],
				kind: 'variable',
				line: this.getLineNumber(content, match.index)
			});
		}

		// export default
		const exportDefaultPattern = /^export\s+default\s+(?:class|function)?\s*(\w+)?/gm;
		while ((match = exportDefaultPattern.exec(content)) !== null) {
			exports.push({
				name: match[1] || 'default',
				kind: 'default',
				line: this.getLineNumber(content, match.index)
			});
		}

		return exports;
	}

	/**
	 * 创建语义代码块
	 */
	private createSemanticChunks(uri: URI, content: string, lines: string[]): ICodeChunk[] {
		const symbols = this.extractSymbols(content, lines);
		const chunks: ICodeChunk[] = [];

		for (const symbol of symbols) {
			const chunkContent = lines.slice(symbol.startLine - 1, symbol.endLine).join('\n');
			chunks.push({
				id: `${uri.toString()}-${symbol.startLine}-${symbol.endLine}`,
				uri,
				startLine: symbol.startLine,
				endLine: symbol.endLine,
				content: chunkContent,
				type: symbol.kind === 'class' ? 'class' : symbol.kind === 'function' || symbol.kind === 'method' ? 'function' : 'block',
				name: symbol.name
			});
		}

		return chunks;
	}

	/**
	 * 获取行号
	 */
	private getLineNumber(content: string, index: number): number {
		return content.substring(0, index).split('\n').length;
	}

	/**
	 * 查找代码块结束位置
	 */
	private findBlockEnd(lines: string[], startLine: number): number {
		let braceCount = 0;
		let started = false;

		for (let i = startLine; i < lines.length; i++) {
			const line = lines[i];
			for (const char of line) {
				if (char === '{') {
					braceCount++;
					started = true;
				} else if (char === '}') {
					braceCount--;
					if (started && braceCount === 0) {
						return i + 1;
					}
				}
			}
		}

		return lines.length;
	}

	/**
	 * 查找类型定义结束位置
	 */
	private findTypeEnd(lines: string[], startLine: number): number {
		for (let i = startLine; i < lines.length; i++) {
			const line = lines[i].trim();
			if (line.endsWith(';') || (i > startLine && !line.startsWith('|') && !line.startsWith('&'))) {
				return i + 1;
			}
		}
		return startLine + 1;
	}

	/**
	 * 查找语句结束位置
	 */
	private findStatementEnd(lines: string[], startLine: number): number {
		let braceCount = 0;
		let parenCount = 0;

		for (let i = startLine; i < lines.length; i++) {
			const line = lines[i];
			for (const char of line) {
				if (char === '{') braceCount++;
				else if (char === '}') braceCount--;
				else if (char === '(') parenCount++;
				else if (char === ')') parenCount--;
			}

			if (braceCount === 0 && parenCount === 0 && line.trim().endsWith(';')) {
				return i + 1;
			}
			if (braceCount === 0 && i > startLine) {
				return i + 1;
			}
		}

		return lines.length;
	}
}
