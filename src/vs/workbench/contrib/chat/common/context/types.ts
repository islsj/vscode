/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../base/common/uri.js';
import { Event } from '../../../../../base/common/event.js';

/**
 * 项目结构
 */
export interface IProjectStructure {
	readonly rootUri: URI;
	readonly name: string;
	readonly type: ProjectType;
	readonly directories: IDirectoryInfo[];
	readonly keyFiles: IKeyFile[];
	readonly totalFiles: number;
	readonly totalLines: number;
}

/**
 * 项目类型
 */
export enum ProjectType {
	NodeJS = 'nodejs',
	TypeScript = 'typescript',
	React = 'react',
	Vue = 'vue',
	Angular = 'angular',
	Python = 'python',
	Java = 'java',
	Go = 'go',
	Rust = 'rust',
	Unknown = 'unknown',
}

/**
 * 目录信息
 */
export interface IDirectoryInfo {
	readonly name: string;
	readonly path: string;
	readonly purpose: string;
	readonly fileCount: number;
}

/**
 * 关键文件
 */
export interface IKeyFile {
	readonly uri: URI;
	readonly name: string;
	readonly purpose: string;
	readonly importance: 'high' | 'medium' | 'low';
}

/**
 * 技术栈
 */
export interface ITechStack {
	readonly languages: ILanguageInfo[];
	readonly frameworks: IFrameworkInfo[];
	readonly buildTools: string[];
	readonly testingFrameworks: string[];
	readonly packageManager: string;
	readonly runtimeVersion?: string;
}

/**
 * 语言信息
 */
export interface ILanguageInfo {
	readonly name: string;
	readonly percentage: number;
	readonly fileCount: number;
}

/**
 * 框架信息
 */
export interface IFrameworkInfo {
	readonly name: string;
	readonly version?: string;
	readonly category: 'frontend' | 'backend' | 'fullstack' | 'testing' | 'build' | 'other';
}

/**
 * 代码风格
 */
export interface ICodeStyle {
	readonly naming: INamingConvention;
	readonly formatting: IFormattingStyle;
	readonly patterns: ICodePatterns;
}

/**
 * 命名规范
 */
export interface INamingConvention {
	readonly variables: 'camelCase' | 'snake_case' | 'PascalCase' | 'mixed';
	readonly functions: 'camelCase' | 'snake_case' | 'PascalCase' | 'mixed';
	readonly classes: 'PascalCase' | 'camelCase' | 'mixed';
	readonly constants: 'UPPER_SNAKE_CASE' | 'camelCase' | 'mixed';
	readonly files: 'kebab-case' | 'camelCase' | 'PascalCase' | 'snake_case' | 'mixed';
}

/**
 * 格式化风格
 */
export interface IFormattingStyle {
	readonly indentSize: number;
	readonly indentStyle: 'spaces' | 'tabs';
	readonly quotes: 'single' | 'double' | 'mixed';
	readonly semicolons: boolean;
	readonly trailingComma: 'none' | 'es5' | 'all';
	readonly lineWidth: number;
}

/**
 * 代码模式
 */
export interface ICodePatterns {
	readonly componentStyle: 'class' | 'function' | 'mixed';
	readonly stateManagement?: string;
	readonly asyncStyle: 'async/await' | 'promises' | 'callbacks' | 'mixed';
	readonly errorHandling: 'try-catch' | 'result-type' | 'callbacks' | 'mixed';
}

/**
 * 架构图
 */
export interface IArchitectureGraph {
	readonly modules: IArchitectureModule[];
	readonly dependencies: IArchitectureDependency[];
	readonly layers: IArchitectureLayer[];
}

/**
 * 架构模块
 */
export interface IArchitectureModule {
	readonly id: string;
	readonly name: string;
	readonly path: string;
	readonly type: 'component' | 'service' | 'util' | 'model' | 'controller' | 'view' | 'other';
	readonly fileCount: number;
}

/**
 * 架构依赖
 */
export interface IArchitectureDependency {
	readonly from: string;
	readonly to: string;
	readonly type: 'imports' | 'extends' | 'implements' | 'uses';
}

/**
 * 架构层
 */
export interface IArchitectureLayer {
	readonly name: string;
	readonly modules: string[];
	readonly order: number;
}

/**
 * 决策记录
 */
export interface IDecision {
	readonly id: string;
	readonly timestamp: number;
	readonly title: string;
	readonly description: string;
	readonly context: string;
	readonly alternatives?: string[];
	readonly rationale: string;
}

/**
 * 对话摘要
 */
export interface ISummary {
	readonly sessionId: string;
	readonly timestamp: number;
	readonly title: string;
	readonly content: string;
	readonly topics: string[];
	readonly filesModified: URI[];
}

/**
 * 记忆项
 */
export interface IMemory {
	readonly id: string;
	readonly type: 'decision' | 'summary' | 'knowledge' | 'preference';
	readonly content: string;
	readonly relevance: number;
	readonly timestamp: number;
	readonly tags: string[];
}

/**
 * 项目知识库
 */
export interface IProjectKnowledge {
	readonly version: string;
	lastUpdated: number;
	readonly structure: IProjectStructure;
	readonly techStack: ITechStack;
	readonly codeStyle: ICodeStyle;
	decisions: IDecision[];
	summaries: ISummary[];
	readonly customKnowledge: Record<string, unknown>;
}

// ============== 服务接口 ==============

/**
 * 项目分析服务接口
 */
export interface IProjectAnalyzerService {
	readonly _serviceBrand: undefined;

	analyzeStructure(): Promise<IProjectStructure>;
	detectTechStack(): Promise<ITechStack>;
	generateArchitectureGraph(): Promise<IArchitectureGraph>;
	identifyKeyFiles(): Promise<IKeyFile[]>;
	getProjectSummary(): Promise<string>;
}

/**
 * 代码风格学习服务接口
 */
export interface ICodeStyleLearnerService {
	readonly _serviceBrand: undefined;

	learnFromProject(): Promise<ICodeStyle>;
	applyStyle(code: string): string;
	getLearnedStyle(): ICodeStyle | undefined;
	validateStyle(code: string): IStyleViolation[];
}

/**
 * 风格违规
 */
export interface IStyleViolation {
	readonly rule: string;
	readonly message: string;
	readonly line: number;
	readonly column: number;
}

/**
 * 记忆管理服务接口
 */
export interface IMemoryManagerService {
	readonly _serviceBrand: undefined;

	readonly onMemoryAdded: Event<IMemory>;

	saveSummary(sessionId: string, summary: string): Promise<void>;
	saveDecision(decision: IDecision): Promise<void>;
	recall(query: string, limit?: number): Promise<IMemory[]>;
	getProjectKnowledge(): Promise<IProjectKnowledge>;
	saveProjectKnowledge(knowledge: IProjectKnowledge): Promise<void>;
	clearMemory(): Promise<void>;
}

/**
 * 智能上下文服务接口（统一入口）
 */
export interface ISmartContextService {
	readonly _serviceBrand: undefined;

	analyzeProject(): Promise<IProjectStructure>;
	getTechStack(): Promise<ITechStack>;
	getCodeStyle(): Promise<ICodeStyle>;
	getArchitecture(): Promise<IArchitectureGraph>;
	getRelevantContext(query: string): Promise<string>;
	remember(content: string, type: IMemory['type']): Promise<void>;
	recall(query: string): Promise<IMemory[]>;
}
