/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import {
	ICodeStyleLearnerService as ICodeStyleLearnerServiceType,
	ICodeStyle,
	INamingConvention,
	IFormattingStyle,
	ICodePatterns,
	IStyleViolation,
} from './types.js';

export const ICodeStyleLearnerService = createDecorator<ICodeStyleLearnerServiceType>('codeStyleLearnerService');

/**
 * 代码风格学习服务实现
 */
export class CodeStyleLearnerService extends Disposable implements ICodeStyleLearnerServiceType {
	declare readonly _serviceBrand: undefined;

	private learnedStyle: ICodeStyle | undefined;
	private readonly sampleSize = 20;

	constructor(
		@IFileService private readonly fileService: IFileService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	/**
	 * 从项目中学习代码风格
	 */
	async learnFromProject(): Promise<ICodeStyle> {
		this.logService.info('[CodeStyleLearner] Learning code style from project');

		const folders = this.workspaceService.getWorkspace().folders;
		if (folders.length === 0) {
			return this.getDefaultStyle();
		}

		const rootUri = folders[0].uri;
		const sampleFiles = await this.collectSampleFiles(rootUri);

		if (sampleFiles.length === 0) {
			return this.getDefaultStyle();
		}

		const naming = await this.analyzeNamingConventions(sampleFiles);
		const formatting = await this.analyzeFormattingStyle(sampleFiles);
		const patterns = await this.analyzeCodePatterns(sampleFiles);

		this.learnedStyle = { naming, formatting, patterns };

		this.logService.info('[CodeStyleLearner] Learned style:', JSON.stringify(this.learnedStyle));
		return this.learnedStyle;
	}

	/**
	 * 应用学习到的风格到代码
	 */
	applyStyle(code: string): string {
		if (!this.learnedStyle) {
			return code;
		}

		let result = code;

		// 应用缩进风格
		if (this.learnedStyle.formatting.indentStyle === 'spaces') {
			result = result.replace(/\t/g, ' '.repeat(this.learnedStyle.formatting.indentSize));
		} else {
			const spaces = ' '.repeat(this.learnedStyle.formatting.indentSize);
			result = result.replace(new RegExp(spaces, 'g'), '\t');
		}

		// 应用引号风格
		if (this.learnedStyle.formatting.quotes === 'single') {
			result = this.convertToSingleQuotes(result);
		} else if (this.learnedStyle.formatting.quotes === 'double') {
			result = this.convertToDoubleQuotes(result);
		}

		// 应用分号风格
		if (!this.learnedStyle.formatting.semicolons) {
			result = this.removeSemicolons(result);
		}

		return result;
	}

	/**
	 * 获取学习到的风格
	 */
	getLearnedStyle(): ICodeStyle | undefined {
		return this.learnedStyle;
	}

	/**
	 * 验证代码是否符合风格
	 */
	validateStyle(code: string): IStyleViolation[] {
		if (!this.learnedStyle) {
			return [];
		}

		const violations: IStyleViolation[] = [];
		const lines = code.split('\n');

		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			const lineNum = i + 1;

			// 检查缩进
			const indentMatch = line.match(/^(\s+)/);
			if (indentMatch) {
				const indent = indentMatch[1];
				if (this.learnedStyle.formatting.indentStyle === 'spaces' && indent.includes('\t')) {
					violations.push({
						rule: 'indent-style',
						message: '应使用空格缩进',
						line: lineNum,
						column: 1,
					});
				} else if (this.learnedStyle.formatting.indentStyle === 'tabs' && indent.includes(' ')) {
					violations.push({
						rule: 'indent-style',
						message: '应使用 Tab 缩进',
						line: lineNum,
						column: 1,
					});
				}
			}

			// 检查引号
			if (this.learnedStyle.formatting.quotes === 'single') {
				const doubleQuoteMatch = line.match(/[^\\]"[^"]*"/);
				if (doubleQuoteMatch && !line.includes('`')) {
					violations.push({
						rule: 'quotes',
						message: '应使用单引号',
						line: lineNum,
						column: line.indexOf('"') + 1,
					});
				}
			}

			// 检查分号
			const trimmed = line.trim();
			if (!this.learnedStyle.formatting.semicolons) {
				if (trimmed.endsWith(';') && !trimmed.startsWith('for') && !trimmed.startsWith('//')) {
					violations.push({
						rule: 'semicolon',
						message: '不应使用分号',
						line: lineNum,
						column: line.lastIndexOf(';') + 1,
					});
				}
			}

			// 检查行宽
			if (line.length > this.learnedStyle.formatting.lineWidth) {
				violations.push({
					rule: 'max-len',
					message: `行宽超过 ${this.learnedStyle.formatting.lineWidth} 字符`,
					line: lineNum,
					column: this.learnedStyle.formatting.lineWidth,
				});
			}
		}

		return violations;
	}

	// ============== 私有方法 ==============

	private async collectSampleFiles(rootUri: URI): Promise<URI[]> {
		const files: URI[] = [];
		const extensions = ['.ts', '.tsx', '.js', '.jsx'];

		const scan = async (uri: URI, depth: number): Promise<void> => {
			if (depth > 5 || files.length >= this.sampleSize) return;

			try {
				const stat = await this.fileService.resolve(uri);

				if (stat.isFile) {
					const ext = '.' + uri.path.split('.').pop();
					if (extensions.includes(ext)) {
						files.push(uri);
					}
				} else if (stat.isDirectory && stat.children) {
					for (const child of stat.children) {
						if (files.length >= this.sampleSize) break;

						const name = child.name;
						if (name === 'node_modules' || name === '.git' || name === 'dist' || name.startsWith('.')) {
							continue;
						}
						await scan(child.resource, depth + 1);
					}
				}
			} catch {
				// 忽略错误
			}
		};

		// 优先从 src 目录采样
		const srcUri = URI.joinPath(rootUri, 'src');
		try {
			await this.fileService.stat(srcUri);
			await scan(srcUri, 0);
		} catch {
			await scan(rootUri, 0);
		}

		return files;
	}

	private async analyzeNamingConventions(files: URI[]): Promise<INamingConvention> {
		const stats = {
			variables: { camelCase: 0, snake_case: 0, PascalCase: 0 },
			functions: { camelCase: 0, snake_case: 0, PascalCase: 0 },
			classes: { PascalCase: 0, camelCase: 0 },
			constants: { UPPER_SNAKE_CASE: 0, camelCase: 0 },
		};

		for (const uri of files) {
			try {
				const content = await this.fileService.readFile(uri);
				const text = content.value.toString();

				// 分析变量命名
				const varMatches = text.matchAll(/(?:const|let|var)\s+(\w+)/g);
				for (const match of varMatches) {
					const name = match[1];
					if (/^[A-Z][A-Z0-9_]*$/.test(name)) {
						stats.constants.UPPER_SNAKE_CASE++;
					} else if (/^[a-z][a-zA-Z0-9]*$/.test(name)) {
						stats.variables.camelCase++;
					} else if (/^[a-z][a-z0-9_]*$/.test(name)) {
						stats.variables.snake_case++;
					} else if (/^[A-Z][a-zA-Z0-9]*$/.test(name)) {
						stats.variables.PascalCase++;
					}
				}

				// 分析函数命名
				const funcMatches = text.matchAll(/function\s+(\w+)|(\w+)\s*[=:]\s*(?:async\s*)?\(/g);
				for (const match of funcMatches) {
					const name = match[1] || match[2];
					if (name) {
						if (/^[a-z][a-zA-Z0-9]*$/.test(name)) {
							stats.functions.camelCase++;
						} else if (/^[a-z][a-z0-9_]*$/.test(name)) {
							stats.functions.snake_case++;
						} else if (/^[A-Z][a-zA-Z0-9]*$/.test(name)) {
							stats.functions.PascalCase++;
						}
					}
				}

				// 分析类命名
				const classMatches = text.matchAll(/class\s+(\w+)/g);
				for (const match of classMatches) {
					const name = match[1];
					if (/^[A-Z][a-zA-Z0-9]*$/.test(name)) {
						stats.classes.PascalCase++;
					} else {
						stats.classes.camelCase++;
					}
				}

			} catch {
				// 忽略错误
			}
		}

		return {
			variables: this.getMostCommon(stats.variables) as INamingConvention['variables'],
			functions: this.getMostCommon(stats.functions) as INamingConvention['functions'],
			classes: this.getMostCommon(stats.classes) as INamingConvention['classes'],
			constants: this.getMostCommon(stats.constants) as INamingConvention['constants'],
			files: 'kebab-case', // 默认值
		};
	}

	private async analyzeFormattingStyle(files: URI[]): Promise<IFormattingStyle> {
		const stats = {
			indentSpaces: 0,
			indentTabs: 0,
			indentSizes: [] as number[],
			singleQuotes: 0,
			doubleQuotes: 0,
			semicolons: 0,
			noSemicolons: 0,
			lineLengths: [] as number[],
		};

		for (const uri of files) {
			try {
				const content = await this.fileService.readFile(uri);
				const text = content.value.toString();
				const lines = text.split('\n');

				for (const line of lines) {
					// 分析缩进
					const indentMatch = line.match(/^(\s+)/);
					if (indentMatch) {
						const indent = indentMatch[1];
						if (indent.includes('\t')) {
							stats.indentTabs++;
						} else {
							stats.indentSpaces++;
							// 推断缩进大小
							const spaces = indent.length;
							if (spaces === 2 || spaces === 4) {
								stats.indentSizes.push(spaces);
							}
						}
					}

					// 分析引号（简单检测）
					const singleCount = (line.match(/'/g) || []).length;
					const doubleCount = (line.match(/"/g) || []).length;
					stats.singleQuotes += singleCount;
					stats.doubleQuotes += doubleCount;

					// 分析分号
					const trimmed = line.trim();
					if (trimmed.length > 0 && !trimmed.startsWith('//') && !trimmed.startsWith('/*')) {
						if (trimmed.endsWith(';')) {
							stats.semicolons++;
						} else if (trimmed.endsWith('{') || trimmed.endsWith('}') || trimmed.endsWith(',')) {
							// 不计入
						} else {
							stats.noSemicolons++;
						}
					}

					// 记录行长度
					if (line.length > 0) {
						stats.lineLengths.push(line.length);
					}
				}

			} catch {
				// 忽略错误
			}
		}

		// 计算平均缩进大小
		const avgIndentSize = stats.indentSizes.length > 0
			? Math.round(stats.indentSizes.reduce((a, b) => a + b, 0) / stats.indentSizes.length)
			: 2;

		// 计算常见行宽
		const sortedLengths = stats.lineLengths.sort((a, b) => a - b);
		const p90Index = Math.floor(sortedLengths.length * 0.9);
		const lineWidth = sortedLengths[p90Index] || 120;

		return {
			indentSize: avgIndentSize,
			indentStyle: stats.indentTabs > stats.indentSpaces ? 'tabs' : 'spaces',
			quotes: stats.singleQuotes > stats.doubleQuotes ? 'single' : 'double',
			semicolons: stats.semicolons > stats.noSemicolons,
			trailingComma: 'es5', // 默认值
			lineWidth: Math.min(Math.max(lineWidth, 80), 120),
		};
	}

	private async analyzeCodePatterns(files: URI[]): Promise<ICodePatterns> {
		const stats = {
			classComponents: 0,
			functionComponents: 0,
			asyncAwait: 0,
			promises: 0,
			tryCatch: 0,
		};

		for (const uri of files) {
			try {
				const content = await this.fileService.readFile(uri);
				const text = content.value.toString();

				// React 组件风格
				if (text.includes('extends React.Component') || text.includes('extends Component')) {
					stats.classComponents++;
				}
				if (text.match(/function\s+\w+\s*\([^)]*\)\s*{[\s\S]*return\s*[(<]/)) {
					stats.functionComponents++;
				}
				if (text.match(/const\s+\w+\s*=\s*\([^)]*\)\s*=>\s*[({<]/)) {
					stats.functionComponents++;
				}

				// 异步风格
				stats.asyncAwait += (text.match(/async\s+/g) || []).length;
				stats.promises += (text.match(/\.then\s*\(/g) || []).length;

				// 错误处理
				stats.tryCatch += (text.match(/try\s*{/g) || []).length;

			} catch {
				// 忽略错误
			}
		}

		return {
			componentStyle: stats.functionComponents > stats.classComponents ? 'function' : 'class',
			asyncStyle: stats.asyncAwait > stats.promises ? 'async/await' : 'promises',
			errorHandling: stats.tryCatch > 0 ? 'try-catch' : 'mixed',
		};
	}

	private getMostCommon(counts: Record<string, number>): string {
		let maxKey = Object.keys(counts)[0];
		let maxVal = 0;

		for (const [key, val] of Object.entries(counts)) {
			if (val > maxVal) {
				maxVal = val;
				maxKey = key;
			}
		}

		return maxVal > 0 ? maxKey : 'mixed';
	}

	private getDefaultStyle(): ICodeStyle {
		return {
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
	}

	private convertToSingleQuotes(code: string): string {
		// 简单实现，不处理嵌套引号
		return code.replace(/"([^"\\]*(\\.[^"\\]*)*)"/g, "'$1'");
	}

	private convertToDoubleQuotes(code: string): string {
		return code.replace(/'([^'\\]*(\\.[^'\\]*)*)'/g, '"$1"');
	}

	private removeSemicolons(code: string): string {
		const lines = code.split('\n');
		return lines.map(line => {
			const trimmed = line.trim();
			if (trimmed.endsWith(';') &&
				!trimmed.startsWith('for') &&
				!trimmed.startsWith('//') &&
				!trimmed.includes(';;')) {
				return line.replace(/;(\s*)$/, '$1');
			}
			return line;
		}).join('\n');
	}
}
