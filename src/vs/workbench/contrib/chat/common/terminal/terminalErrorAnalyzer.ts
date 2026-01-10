/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import {
	ITerminalErrorAnalyzerService as ITerminalErrorAnalyzerServiceType,
	ITerminalError,
	TerminalErrorType,
	IErrorAnalysis,
	IFixSuggestion,
} from './types.js';

export const ITerminalErrorAnalyzerService = createDecorator<ITerminalErrorAnalyzerServiceType>('terminalErrorAnalyzerService');

/**
 * 终端错误分析服务实现
 */
export class TerminalErrorAnalyzerService extends Disposable implements ITerminalErrorAnalyzerServiceType {
	declare readonly _serviceBrand: undefined;

	constructor(
		@IFileService _fileService: IFileService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	/**
	 * 从输出中解析错误
	 */
	parseErrors(output: string): ITerminalError[] {
		const errors: ITerminalError[] = [];

		// TypeScript 编译错误
		this.parseTypeScriptErrors(output, errors);

		// ESLint 错误
		this.parseESLintErrors(output, errors);

		// Node.js 运行时错误
		this.parseNodeErrors(output, errors);

		// npm/yarn 错误
		this.parsePackageManagerErrors(output, errors);

		// Python 错误
		this.parsePythonErrors(output, errors);

		// 通用错误
		this.parseGenericErrors(output, errors);

		this.logService.debug(`[TerminalErrorAnalyzer] Parsed ${errors.length} errors from output`);
		return errors;
	}

	/**
	 * 分析错误原因
	 */
	async analyzeError(error: ITerminalError): Promise<IErrorAnalysis> {
		this.logService.info(`[TerminalErrorAnalyzer] Analyzing error: ${error.type} - ${error.message}`);

		let cause = '';
		const possibleFixes: string[] = [];
		const relatedFiles: URI[] = [];
		let confidence = 0.5;

		switch (error.type) {
			case TerminalErrorType.Compilation:
				const compAnalysis = await this.analyzeCompilationError(error);
				cause = compAnalysis.cause;
				possibleFixes.push(...compAnalysis.fixes);
				confidence = compAnalysis.confidence;
				break;

			case TerminalErrorType.Runtime:
				const runtimeAnalysis = this.analyzeRuntimeError(error);
				cause = runtimeAnalysis.cause;
				possibleFixes.push(...runtimeAnalysis.fixes);
				confidence = runtimeAnalysis.confidence;
				break;

			case TerminalErrorType.NotFound:
				const notFoundAnalysis = this.analyzeNotFoundError(error);
				cause = notFoundAnalysis.cause;
				possibleFixes.push(...notFoundAnalysis.fixes);
				confidence = notFoundAnalysis.confidence;
				break;

			case TerminalErrorType.Permission:
				cause = '权限不足，无法访问或执行';
				possibleFixes.push('检查文件或目录权限');
				possibleFixes.push('使用 sudo 或管理员权限运行');
				confidence = 0.8;
				break;

			default:
				cause = '未知错误原因';
				possibleFixes.push('检查错误消息和堆栈跟踪');
		}

		if (error.file) {
			relatedFiles.push(error.file);
		}

		return {
			error,
			cause,
			possibleFixes,
			relatedFiles,
			confidence,
		};
	}

	/**
	 * 生成修复建议
	 */
	async suggestFixes(analysis: IErrorAnalysis): Promise<IFixSuggestion[]> {
		const suggestions: IFixSuggestion[] = [];

		switch (analysis.error.type) {
			case TerminalErrorType.Compilation:
				suggestions.push(...await this.suggestCompilationFixes(analysis));
				break;

			case TerminalErrorType.Runtime:
				suggestions.push(...this.suggestRuntimeFixes(analysis));
				break;

			case TerminalErrorType.NotFound:
				suggestions.push(...this.suggestNotFoundFixes(analysis));
				break;

			case TerminalErrorType.Permission:
				suggestions.push({
					description: '使用正确的权限运行命令',
					commands: ['sudo !!'],
					confidence: 0.6,
					autoApplicable: false,
				});
				break;

			default:
				for (const fix of analysis.possibleFixes) {
					suggestions.push({
						description: fix,
						confidence: 0.3,
						autoApplicable: false,
					});
				}
		}

		return suggestions.sort((a, b) => b.confidence - a.confidence);
	}

	// ============== 私有方法 ==============

	private parseTypeScriptErrors(output: string, errors: ITerminalError[]): void {
		// 标准 TypeScript 错误格式
		const tsRegex = /(.+)\((\d+),(\d+)\):\s*error\s+(TS\d+):\s*(.+)/g;
		let match: RegExpExecArray | null;
		while ((match = tsRegex.exec(output)) !== null) {
			errors.push({
				type: TerminalErrorType.Compilation,
				message: match[5],
				file: URI.file(match[1]),
				line: parseInt(match[2]),
				column: parseInt(match[3]),
				code: match[4],
				raw: match[0],
			});
		}

		// tsc --noEmit 格式
		const tscRegex = /error (TS\d+):\s*(.+)/g;
		while ((match = tscRegex.exec(output)) !== null) {
			if (!errors.find(e => e.code === match![1])) {
				errors.push({
					type: TerminalErrorType.Compilation,
					message: match[2],
					code: match[1],
					raw: match[0],
				});
			}
		}
	}

	private parseESLintErrors(output: string, errors: ITerminalError[]): void {
		const eslintRegex = /(.+):(\d+):(\d+):\s*(error|warning)\s+(.+?)\s+(\S+)$/gm;
		let match;
		while ((match = eslintRegex.exec(output)) !== null) {
			errors.push({
				type: TerminalErrorType.Compilation,
				message: match[5],
				file: URI.file(match[1]),
				line: parseInt(match[2]),
				column: parseInt(match[3]),
				code: match[6],
				raw: match[0],
			});
		}
	}

	private parseNodeErrors(output: string, errors: ITerminalError[]): void {
		// TypeError, ReferenceError, etc.
		const nodeRegex = /(\w+Error):\s*(.+)\n\s+at\s+(?:[\w.]+\s+)?\((.+):(\d+):(\d+)\)/g;
		let match;
		while ((match = nodeRegex.exec(output)) !== null) {
			errors.push({
				type: TerminalErrorType.Runtime,
				message: `${match[1]}: ${match[2]}`,
				file: URI.file(match[3]),
				line: parseInt(match[4]),
				column: parseInt(match[5]),
				raw: match[0],
			});
		}

		// 简单错误格式
		const simpleErrorRegex = /^(TypeError|ReferenceError|SyntaxError|RangeError):\s*(.+)$/m;
		const simpleMatch = simpleErrorRegex.exec(output);
		if (simpleMatch && !errors.find(e => e.message.includes(simpleMatch[2]))) {
			errors.push({
				type: TerminalErrorType.Runtime,
				message: `${simpleMatch[1]}: ${simpleMatch[2]}`,
				raw: simpleMatch[0],
			});
		}
	}

	private parsePackageManagerErrors(output: string, errors: ITerminalError[]): void {
		// npm ERR!
		if (output.includes('npm ERR!')) {
			const npmMatch = output.match(/npm ERR!\s*(.+)/);
			if (npmMatch) {
				let type = TerminalErrorType.Unknown;
				if (output.includes('ENOENT')) {
					type = TerminalErrorType.NotFound;
				} else if (output.includes('EACCES') || output.includes('permission')) {
					type = TerminalErrorType.Permission;
				} else if (output.includes('network') || output.includes('ETIMEDOUT')) {
					type = TerminalErrorType.Network;
				}

				errors.push({
					type,
					message: npmMatch[1],
					raw: npmMatch[0],
				});
			}
		}

		// yarn error
		if (output.includes('error ')) {
			const yarnMatch = output.match(/error\s+(.+)/);
			if (yarnMatch && !errors.find(e => e.message === yarnMatch[1])) {
				errors.push({
					type: TerminalErrorType.Unknown,
					message: yarnMatch[1],
					raw: yarnMatch[0],
				});
			}
		}
	}

	private parsePythonErrors(output: string, errors: ITerminalError[]): void {
		// Python traceback
		const pyRegex = /File "(.+)", line (\d+).*\n\s+.+\n(\w+Error):\s*(.+)/g;
		let match;
		while ((match = pyRegex.exec(output)) !== null) {
			errors.push({
				type: TerminalErrorType.Runtime,
				message: `${match[3]}: ${match[4]}`,
				file: URI.file(match[1]),
				line: parseInt(match[2]),
				raw: match[0],
			});
		}
	}

	private parseGenericErrors(output: string, errors: ITerminalError[]): void {
		// ENOENT
		if (output.includes('ENOENT') && !errors.find(e => e.type === TerminalErrorType.NotFound)) {
			const fileMatch = output.match(/ENOENT.*['"](.+)['"]/);
			errors.push({
				type: TerminalErrorType.NotFound,
				message: fileMatch ? `文件未找到: ${fileMatch[1]}` : '文件未找到',
				raw: output.match(/.*ENOENT.*/)?.[0] || '',
			});
		}

		// 超时
		if (output.includes('ETIMEDOUT') || output.includes('timeout')) {
			errors.push({
				type: TerminalErrorType.Timeout,
				message: '操作超时',
				raw: output.match(/.*timeout.*/i)?.[0] || '',
			});
		}
	}

	private async analyzeCompilationError(error: ITerminalError): Promise<{ cause: string; fixes: string[]; confidence: number }> {
		const fixes: string[] = [];
		let cause = '';
		let confidence = 0.7;

		const code = error.code || '';
		const message = error.message;

		// TypeScript 错误分析
		if (code.startsWith('TS')) {
			switch (code) {
				case 'TS2304': // Cannot find name
					cause = '找不到标识符，可能未导入或未定义';
					fixes.push('添加缺失的 import 语句');
					fixes.push('检查变量名拼写');
					confidence = 0.8;
					break;

				case 'TS2339': // Property does not exist on type
					cause = '类型上不存在该属性';
					fixes.push('检查属性名拼写');
					fixes.push('扩展类型定义以包含该属性');
					fixes.push('使用类型断言');
					confidence = 0.8;
					break;

				case 'TS2345': // Argument type mismatch
					cause = '参数类型不匹配';
					fixes.push('修改参数类型');
					fixes.push('添加类型转换');
					confidence = 0.7;
					break;

				case 'TS2307': // Cannot find module
					cause = '找不到模块，可能未安装或路径错误';
					fixes.push('运行 npm install 安装依赖');
					fixes.push('检查 import 路径');
					fixes.push('检查 tsconfig.json 中的路径配置');
					confidence = 0.9;
					break;

				case 'TS2322': // Type is not assignable
					cause = '类型不可分配';
					fixes.push('修改变量类型');
					fixes.push('使用类型断言 as');
					confidence = 0.7;
					break;

				case 'TS7006': // Parameter implicitly has 'any' type
					cause = '参数隐式具有 any 类型';
					fixes.push('为参数添加类型注解');
					confidence = 0.9;
					break;

				default:
					cause = `TypeScript 编译错误 (${code})`;
					fixes.push('检查错误消息并修复代码');
			}
		} else if (message.includes('no-unused-vars')) {
			cause = '存在未使用的变量';
			fixes.push('移除未使用的变量');
			fixes.push('如果需要保留，使用 _ 前缀');
			confidence = 0.9;
		}

		if (!cause) {
			cause = '编译错误';
		}

		return { cause, fixes, confidence };
	}

	private analyzeRuntimeError(error: ITerminalError): { cause: string; fixes: string[]; confidence: number } {
		const message = error.message;
		const fixes: string[] = [];
		let cause = '';
		let confidence = 0.6;

		if (message.includes('TypeError')) {
			if (message.includes('undefined') || message.includes('null')) {
				cause = '尝试访问 undefined 或 null 的属性';
				fixes.push('添加空值检查');
				fixes.push('使用可选链操作符 ?.');
				fixes.push('使用空值合并运算符 ??');
				confidence = 0.8;
			} else if (message.includes('is not a function')) {
				cause = '尝试调用非函数值';
				fixes.push('检查变量是否正确初始化为函数');
				fixes.push('检查导入是否正确');
				confidence = 0.7;
			}
		} else if (message.includes('ReferenceError')) {
			cause = '引用了未定义的变量';
			fixes.push('确保变量已声明');
			fixes.push('检查变量作用域');
			fixes.push('检查拼写错误');
			confidence = 0.8;
		} else if (message.includes('SyntaxError')) {
			cause = '语法错误';
			fixes.push('检查代码语法');
			fixes.push('确保括号、引号配对');
			confidence = 0.7;
		}

		if (!cause) {
			cause = '运行时错误';
		}

		return { cause, fixes, confidence };
	}

	private analyzeNotFoundError(error: ITerminalError): { cause: string; fixes: string[]; confidence: number } {
		const message = error.message;
		const fixes: string[] = [];
		let cause = '文件或命令未找到';
		let confidence = 0.7;

		if (message.includes('command not found') || message.includes('not recognized')) {
			cause = '命令未找到';
			fixes.push('检查命令是否已安装');
			fixes.push('检查 PATH 环境变量');
			fixes.push('使用完整路径运行命令');
			confidence = 0.8;
		} else if (message.includes('module') || message.includes('package')) {
			cause = '模块未安装';
			fixes.push('运行 npm install 或 yarn install');
			fixes.push('检查 package.json 中是否包含该依赖');
			confidence = 0.9;
		} else {
			cause = '文件未找到';
			fixes.push('检查文件路径是否正确');
			fixes.push('确保文件存在');
		}

		return { cause, fixes, confidence };
	}

	private async suggestCompilationFixes(analysis: IErrorAnalysis): Promise<IFixSuggestion[]> {
		const suggestions: IFixSuggestion[] = [];
		const error = analysis.error;

		// TS2307: 找不到模块
		if (error.code === 'TS2307') {
			const moduleMatch = error.message.match(/module ['"](.+)['"]/);
			if (moduleMatch) {
				const moduleName = moduleMatch[1];
				if (!moduleName.startsWith('.')) {
					suggestions.push({
						description: `安装缺失的包 ${moduleName}`,
						commands: [`npm install ${moduleName}`],
						confidence: 0.9,
						autoApplicable: true,
					});

					// 如果是 @types 包
					if (!moduleName.startsWith('@types/')) {
						suggestions.push({
							description: `安装类型定义 @types/${moduleName}`,
							commands: [`npm install -D @types/${moduleName}`],
							confidence: 0.7,
							autoApplicable: true,
						});
					}
				}
			}
		}

		// 通用修复建议
		for (const fix of analysis.possibleFixes) {
			suggestions.push({
				description: fix,
				confidence: 0.5,
				autoApplicable: false,
			});
		}

		return suggestions;
	}

	private suggestRuntimeFixes(analysis: IErrorAnalysis): IFixSuggestion[] {
		const suggestions: IFixSuggestion[] = [];

		if (analysis.error.message.includes('undefined') || analysis.error.message.includes('null')) {
			if (analysis.error.file && analysis.error.line) {
				suggestions.push({
					description: '添加空值检查',
					fileEdits: [{
						uri: analysis.error.file,
						content: '// TODO: Add null check here',
						isReplace: false,
					}],
					confidence: 0.6,
					autoApplicable: false,
				});
			}
		}

		for (const fix of analysis.possibleFixes) {
			suggestions.push({
				description: fix,
				confidence: 0.4,
				autoApplicable: false,
			});
		}

		return suggestions;
	}

	private suggestNotFoundFixes(analysis: IErrorAnalysis): IFixSuggestion[] {
		const suggestions: IFixSuggestion[] = [];

		if (analysis.cause.includes('模块未安装')) {
			suggestions.push({
				description: '安装所有依赖',
				commands: ['npm install'],
				confidence: 0.8,
				autoApplicable: true,
			});
		}

		for (const fix of analysis.possibleFixes) {
			suggestions.push({
				description: fix,
				confidence: 0.5,
				autoApplicable: false,
			});
		}

		return suggestions;
	}
}
