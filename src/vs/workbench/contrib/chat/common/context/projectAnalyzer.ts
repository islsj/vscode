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
	IProjectAnalyzerService as IProjectAnalyzerServiceType,
	IProjectStructure,
	ITechStack,
	IArchitectureGraph,
	IKeyFile,
	IDirectoryInfo,
	ILanguageInfo,
	IFrameworkInfo,
	IArchitectureModule,
	IArchitectureDependency,
	ProjectType,
} from './types.js';

export const IProjectAnalyzerService = createDecorator<IProjectAnalyzerServiceType>('projectAnalyzerService');

/**
 * 项目分析服务实现
 */
export class ProjectAnalyzerService extends Disposable implements IProjectAnalyzerServiceType {
	declare readonly _serviceBrand: undefined;

	private cachedStructure: IProjectStructure | undefined;
	private cachedTechStack: ITechStack | undefined;

	constructor(
		@IFileService private readonly fileService: IFileService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	/**
	 * 分析项目结构
	 */
	async analyzeStructure(): Promise<IProjectStructure> {
		if (this.cachedStructure) {
			return this.cachedStructure;
		}

		this.logService.info('[ProjectAnalyzer] Analyzing project structure');

		const folders = this.workspaceService.getWorkspace().folders;
		if (folders.length === 0) {
			throw new Error('No workspace folder found');
		}

		const rootUri = folders[0].uri;
		const directories = await this.analyzeDirectories(rootUri);
		const keyFiles = await this.identifyKeyFiles();
		const stats = await this.countFilesAndLines(rootUri);

		const structure: IProjectStructure = {
			rootUri,
			name: folders[0].name,
			type: await this.detectProjectType(rootUri),
			directories,
			keyFiles,
			totalFiles: stats.files,
			totalLines: stats.lines,
		};

		this.cachedStructure = structure;
		return structure;
	}

	/**
	 * 检测技术栈
	 */
	async detectTechStack(): Promise<ITechStack> {
		if (this.cachedTechStack) {
			return this.cachedTechStack;
		}

		this.logService.info('[ProjectAnalyzer] Detecting tech stack');

		const folders = this.workspaceService.getWorkspace().folders;
		if (folders.length === 0) {
			throw new Error('No workspace folder found');
		}

		const rootUri = folders[0].uri;

		// 检测语言
		const languages = await this.detectLanguages(rootUri);

		// 检测框架和依赖
		const { frameworks, buildTools, testingFrameworks, packageManager, runtimeVersion } =
			await this.detectDependencies(rootUri);

		const techStack: ITechStack = {
			languages,
			frameworks,
			buildTools,
			testingFrameworks,
			packageManager,
			runtimeVersion,
		};

		this.cachedTechStack = techStack;
		return techStack;
	}

	/**
	 * 生成架构图
	 */
	async generateArchitectureGraph(): Promise<IArchitectureGraph> {
		this.logService.info('[ProjectAnalyzer] Generating architecture graph');

		const folders = this.workspaceService.getWorkspace().folders;
		if (folders.length === 0) {
			return { modules: [], dependencies: [], layers: [] };
		}

		const rootUri = folders[0].uri;
		const modules = await this.analyzeModules(rootUri);
		const dependencies = await this.analyzeDependencies(modules, rootUri);
		const layers = this.inferLayers(modules);

		return { modules, dependencies, layers };
	}

	/**
	 * 识别关键文件
	 */
	async identifyKeyFiles(): Promise<IKeyFile[]> {
		const folders = this.workspaceService.getWorkspace().folders;
		if (folders.length === 0) {
			return [];
		}

		const rootUri = folders[0].uri;
		const keyFiles: IKeyFile[] = [];

		// 配置文件
		const configFiles = [
			{ name: 'package.json', purpose: '项目配置和依赖管理', importance: 'high' as const },
			{ name: 'tsconfig.json', purpose: 'TypeScript 配置', importance: 'high' as const },
			{ name: '.eslintrc.js', purpose: 'ESLint 配置', importance: 'medium' as const },
			{ name: '.eslintrc.json', purpose: 'ESLint 配置', importance: 'medium' as const },
			{ name: 'vite.config.ts', purpose: 'Vite 构建配置', importance: 'medium' as const },
			{ name: 'webpack.config.js', purpose: 'Webpack 构建配置', importance: 'medium' as const },
			{ name: 'jest.config.js', purpose: 'Jest 测试配置', importance: 'medium' as const },
			{ name: 'README.md', purpose: '项目文档', importance: 'medium' as const },
			{ name: '.gitignore', purpose: 'Git 忽略配置', importance: 'low' as const },
		];

		for (const config of configFiles) {
			const uri = URI.joinPath(rootUri, config.name);
			try {
				await this.fileService.stat(uri);
				keyFiles.push({
					uri,
					name: config.name,
					purpose: config.purpose,
					importance: config.importance,
				});
			} catch {
				// 文件不存在，跳过
			}
		}

		// 入口文件
		const entryFiles = [
			{ patterns: ['src/index.ts', 'src/index.tsx', 'src/main.ts', 'src/main.tsx'], purpose: '应用入口' },
			{ patterns: ['src/App.tsx', 'src/App.vue', 'src/App.js'], purpose: '根组件' },
			{ patterns: ['server.ts', 'server.js', 'app.ts', 'app.js'], purpose: '服务器入口' },
		];

		for (const entry of entryFiles) {
			for (const pattern of entry.patterns) {
				const uri = URI.joinPath(rootUri, pattern);
				try {
					await this.fileService.stat(uri);
					keyFiles.push({
						uri,
						name: pattern.split('/').pop()!,
						purpose: entry.purpose,
						importance: 'high',
					});
					break;
				} catch {
					// 文件不存在，继续
				}
			}
		}

		return keyFiles;
	}

	/**
	 * 获取项目摘要
	 */
	async getProjectSummary(): Promise<string> {
		const structure = await this.analyzeStructure();
		const techStack = await this.detectTechStack();

		const languageList = techStack.languages
			.slice(0, 3)
			.map(l => `${l.name} (${l.percentage.toFixed(1)}%)`)
			.join(', ');

		const frameworkList = techStack.frameworks
			.map(f => f.name)
			.join(', ');

		return `项目: ${structure.name}
类型: ${structure.type}
主要语言: ${languageList}
框架: ${frameworkList || '无'}
包管理器: ${techStack.packageManager}
文件数: ${structure.totalFiles}
代码行数: ${structure.totalLines}`;
	}

	// ============== 私有方法 ==============

	private async analyzeDirectories(rootUri: URI): Promise<IDirectoryInfo[]> {
		const directories: IDirectoryInfo[] = [];
		const commonDirs = [
			{ name: 'src', purpose: '源代码目录' },
			{ name: 'lib', purpose: '库文件目录' },
			{ name: 'test', purpose: '测试文件目录' },
			{ name: 'tests', purpose: '测试文件目录' },
			{ name: '__tests__', purpose: 'Jest 测试目录' },
			{ name: 'components', purpose: '组件目录' },
			{ name: 'pages', purpose: '页面目录' },
			{ name: 'api', purpose: 'API 接口目录' },
			{ name: 'services', purpose: '服务层目录' },
			{ name: 'utils', purpose: '工具函数目录' },
			{ name: 'hooks', purpose: 'React Hooks 目录' },
			{ name: 'store', purpose: '状态管理目录' },
			{ name: 'models', purpose: '数据模型目录' },
			{ name: 'types', purpose: '类型定义目录' },
			{ name: 'config', purpose: '配置文件目录' },
			{ name: 'public', purpose: '静态资源目录' },
			{ name: 'assets', purpose: '资源文件目录' },
			{ name: 'dist', purpose: '构建输出目录' },
			{ name: 'build', purpose: '构建输出目录' },
		];

		for (const dir of commonDirs) {
			const uri = URI.joinPath(rootUri, dir.name);
			try {
				const stat = await this.fileService.resolve(uri);
				if (stat.isDirectory) {
					const fileCount = await this.countFilesInDirectory(uri);
					directories.push({
						name: dir.name,
						path: dir.name,
						purpose: dir.purpose,
						fileCount,
					});
				}
			} catch {
				// 目录不存在，跳过
			}
		}

		// 检查 src 子目录
		const srcUri = URI.joinPath(rootUri, 'src');
		try {
			const srcStat = await this.fileService.resolve(srcUri);
			if (srcStat.isDirectory && srcStat.children) {
				for (const child of srcStat.children) {
					if (child.isDirectory && !directories.find(d => d.name === child.name)) {
						const fileCount = await this.countFilesInDirectory(child.resource);
						directories.push({
							name: child.name,
							path: `src/${child.name}`,
							purpose: this.inferDirectoryPurpose(child.name),
							fileCount,
						});
					}
				}
			}
		} catch {
			// src 目录不存在
		}

		return directories;
	}

	private inferDirectoryPurpose(name: string): string {
		const purposes: Record<string, string> = {
			components: '组件目录',
			pages: '页面目录',
			views: '视图目录',
			api: 'API 接口',
			services: '服务层',
			utils: '工具函数',
			helpers: '辅助函数',
			hooks: 'React Hooks',
			store: '状态管理',
			redux: 'Redux 状态',
			models: '数据模型',
			types: '类型定义',
			interfaces: '接口定义',
			constants: '常量定义',
			config: '配置文件',
			assets: '资源文件',
			styles: '样式文件',
			layouts: '布局组件',
			routes: '路由配置',
			middleware: '中间件',
			controllers: '控制器',
		};

		return purposes[name.toLowerCase()] || '项目目录';
	}

	private async detectProjectType(rootUri: URI): Promise<ProjectType> {
		// 检查 package.json
		try {
			const pkgUri = URI.joinPath(rootUri, 'package.json');
			const content = await this.fileService.readFile(pkgUri);
			const pkg = JSON.parse(content.value.toString());
			const deps = { ...pkg.dependencies, ...pkg.devDependencies };

			if (deps['react'] || deps['react-dom']) {
				return ProjectType.React;
			}
			if (deps['vue']) {
				return ProjectType.Vue;
			}
			if (deps['@angular/core']) {
				return ProjectType.Angular;
			}
			if (deps['typescript']) {
				return ProjectType.TypeScript;
			}
			return ProjectType.NodeJS;
		} catch {
			// 无 package.json
		}

		// 检查其他项目类型
		const checks = [
			{ file: 'requirements.txt', type: ProjectType.Python },
			{ file: 'setup.py', type: ProjectType.Python },
			{ file: 'pom.xml', type: ProjectType.Java },
			{ file: 'build.gradle', type: ProjectType.Java },
			{ file: 'go.mod', type: ProjectType.Go },
			{ file: 'Cargo.toml', type: ProjectType.Rust },
		];

		for (const check of checks) {
			try {
				await this.fileService.stat(URI.joinPath(rootUri, check.file));
				return check.type;
			} catch {
				// 文件不存在
			}
		}

		return ProjectType.Unknown;
	}

	private async detectLanguages(rootUri: URI): Promise<ILanguageInfo[]> {
		const languageCounts = new Map<string, number>();
		const extensions: Record<string, string> = {
			'.ts': 'TypeScript',
			'.tsx': 'TypeScript',
			'.js': 'JavaScript',
			'.jsx': 'JavaScript',
			'.py': 'Python',
			'.java': 'Java',
			'.go': 'Go',
			'.rs': 'Rust',
			'.rb': 'Ruby',
			'.php': 'PHP',
			'.vue': 'Vue',
			'.svelte': 'Svelte',
			'.css': 'CSS',
			'.scss': 'SCSS',
			'.html': 'HTML',
			'.json': 'JSON',
			'.yaml': 'YAML',
			'.yml': 'YAML',
			'.md': 'Markdown',
		};

		await this.scanFilesForLanguages(rootUri, extensions, languageCounts);

		const total = Array.from(languageCounts.values()).reduce((a, b) => a + b, 0);
		const languages: ILanguageInfo[] = [];

		for (const [name, count] of languageCounts) {
			languages.push({
				name,
				fileCount: count,
				percentage: (count / total) * 100,
			});
		}

		return languages.sort((a, b) => b.fileCount - a.fileCount);
	}

	private async scanFilesForLanguages(
		uri: URI,
		extensions: Record<string, string>,
		counts: Map<string, number>,
		depth: number = 0
	): Promise<void> {
		if (depth > 10) return;

		try {
			const stat = await this.fileService.resolve(uri);

			if (stat.isFile) {
				const ext = '.' + uri.path.split('.').pop();
				const lang = extensions[ext];
				if (lang) {
					counts.set(lang, (counts.get(lang) || 0) + 1);
				}
			} else if (stat.isDirectory && stat.children) {
				for (const child of stat.children) {
					const name = child.name;
					if (name === 'node_modules' || name === '.git' || name === 'dist' || name === 'build') {
						continue;
					}
					await this.scanFilesForLanguages(child.resource, extensions, counts, depth + 1);
				}
			}
		} catch {
			// 忽略错误
		}
	}

	private async detectDependencies(rootUri: URI): Promise<{
		frameworks: IFrameworkInfo[];
		buildTools: string[];
		testingFrameworks: string[];
		packageManager: string;
		runtimeVersion?: string;
	}> {
		const frameworks: IFrameworkInfo[] = [];
		const buildTools: string[] = [];
		const testingFrameworks: string[] = [];
		let packageManager = 'unknown';
		let runtimeVersion: string | undefined;

		try {
			const pkgUri = URI.joinPath(rootUri, 'package.json');
			const content = await this.fileService.readFile(pkgUri);
			const pkg = JSON.parse(content.value.toString());
			const deps = { ...pkg.dependencies, ...pkg.devDependencies };

			// 框架检测
			const frameworkMap: Array<{ name: string; packages: string[]; category: IFrameworkInfo['category'] }> = [
				{ name: 'React', packages: ['react'], category: 'frontend' },
				{ name: 'Vue', packages: ['vue'], category: 'frontend' },
				{ name: 'Angular', packages: ['@angular/core'], category: 'frontend' },
				{ name: 'Next.js', packages: ['next'], category: 'fullstack' },
				{ name: 'Nuxt', packages: ['nuxt'], category: 'fullstack' },
				{ name: 'Express', packages: ['express'], category: 'backend' },
				{ name: 'Koa', packages: ['koa'], category: 'backend' },
				{ name: 'Fastify', packages: ['fastify'], category: 'backend' },
				{ name: 'NestJS', packages: ['@nestjs/core'], category: 'backend' },
				{ name: 'Electron', packages: ['electron'], category: 'other' },
			];

			for (const fw of frameworkMap) {
				for (const pkg of fw.packages) {
					if (deps[pkg]) {
						frameworks.push({
							name: fw.name,
							version: deps[pkg],
							category: fw.category,
						});
						break;
					}
				}
			}

			// 构建工具检测
			const buildToolMap: Record<string, string> = {
				'webpack': 'Webpack',
				'vite': 'Vite',
				'rollup': 'Rollup',
				'esbuild': 'esbuild',
				'parcel': 'Parcel',
				'gulp': 'Gulp',
				'grunt': 'Grunt',
			};

			for (const [pkg, name] of Object.entries(buildToolMap)) {
				if (deps[pkg]) {
					buildTools.push(name);
				}
			}

			// 测试框架检测
			const testMap: Record<string, string> = {
				'jest': 'Jest',
				'mocha': 'Mocha',
				'vitest': 'Vitest',
				'@testing-library/react': 'React Testing Library',
				'cypress': 'Cypress',
				'playwright': 'Playwright',
			};

			for (const [pkg, name] of Object.entries(testMap)) {
				if (deps[pkg]) {
					testingFrameworks.push(name);
				}
			}

			// 包管理器检测
			if (pkg.packageManager) {
				packageManager = pkg.packageManager.split('@')[0];
			} else {
				// 检查 lock 文件
				const lockFiles = [
					{ file: 'pnpm-lock.yaml', manager: 'pnpm' },
					{ file: 'yarn.lock', manager: 'yarn' },
					{ file: 'package-lock.json', manager: 'npm' },
				];

				for (const lock of lockFiles) {
					try {
						await this.fileService.stat(URI.joinPath(rootUri, lock.file));
						packageManager = lock.manager;
						break;
					} catch {
						// 继续检查
					}
				}
			}

			// 运行时版本
			if (pkg.engines?.node) {
				runtimeVersion = `Node.js ${pkg.engines.node}`;
			}

		} catch {
			// 无 package.json
		}

		return { frameworks, buildTools, testingFrameworks, packageManager, runtimeVersion };
	}

	private async analyzeModules(rootUri: URI): Promise<IArchitectureModule[]> {
		const modules: IArchitectureModule[] = [];
		const srcUri = URI.joinPath(rootUri, 'src');

		try {
			const stat = await this.fileService.resolve(srcUri);
			if (stat.isDirectory && stat.children) {
				for (const child of stat.children) {
					if (child.isDirectory) {
						const fileCount = await this.countFilesInDirectory(child.resource);
						modules.push({
							id: child.name,
							name: child.name,
							path: `src/${child.name}`,
							type: this.inferModuleType(child.name),
							fileCount,
						});
					}
				}
			}
		} catch {
			// src 目录不存在
		}

		return modules;
	}

	private inferModuleType(name: string): IArchitectureModule['type'] {
		const typeMap: Record<string, IArchitectureModule['type']> = {
			components: 'component',
			pages: 'view',
			views: 'view',
			services: 'service',
			api: 'service',
			utils: 'util',
			helpers: 'util',
			models: 'model',
			types: 'model',
			controllers: 'controller',
		};

		return typeMap[name.toLowerCase()] || 'other';
	}

	private async analyzeDependencies(modules: IArchitectureModule[], rootUri: URI): Promise<IArchitectureDependency[]> {
		// 简化实现：分析模块间的导入关系
		const dependencies: IArchitectureDependency[] = [];

		// 基于常见架构模式推断依赖
		const commonDeps: Array<{ from: string; to: string; type: IArchitectureDependency['type'] }> = [
			{ from: 'pages', to: 'components', type: 'imports' },
			{ from: 'views', to: 'components', type: 'imports' },
			{ from: 'components', to: 'hooks', type: 'imports' },
			{ from: 'components', to: 'utils', type: 'imports' },
			{ from: 'pages', to: 'services', type: 'imports' },
			{ from: 'services', to: 'api', type: 'imports' },
			{ from: 'services', to: 'models', type: 'imports' },
		];

		const moduleNames = new Set(modules.map(m => m.name.toLowerCase()));

		for (const dep of commonDeps) {
			if (moduleNames.has(dep.from) && moduleNames.has(dep.to)) {
				dependencies.push({
					from: dep.from,
					to: dep.to,
					type: dep.type,
				});
			}
		}

		return dependencies;
	}

	private inferLayers(modules: IArchitectureModule[]): { name: string; modules: string[]; order: number }[] {
		const layers = [
			{ name: 'Presentation', patterns: ['pages', 'views', 'components'], order: 1 },
			{ name: 'Application', patterns: ['hooks', 'store', 'services'], order: 2 },
			{ name: 'Domain', patterns: ['models', 'types', 'entities'], order: 3 },
			{ name: 'Infrastructure', patterns: ['api', 'utils', 'helpers'], order: 4 },
		];

		return layers.map(layer => ({
			name: layer.name,
			modules: modules
				.filter(m => layer.patterns.includes(m.name.toLowerCase()))
				.map(m => m.id),
			order: layer.order,
		})).filter(l => l.modules.length > 0);
	}

	private async countFilesInDirectory(uri: URI, depth: number = 0): Promise<number> {
		if (depth > 5) return 0;

		let count = 0;

		try {
			const stat = await this.fileService.resolve(uri);
			if (stat.isDirectory && stat.children) {
				for (const child of stat.children) {
					if (child.isFile) {
						count++;
					} else if (child.isDirectory) {
						count += await this.countFilesInDirectory(child.resource, depth + 1);
					}
				}
			}
		} catch {
			// 忽略错误
		}

		return count;
	}

	private async countFilesAndLines(rootUri: URI): Promise<{ files: number; lines: number }> {
		let files = 0;
		let lines = 0;

		const codeExtensions = ['.ts', '.tsx', '.js', '.jsx', '.py', '.java', '.go', '.rs', '.vue', '.svelte'];

		const scan = async (uri: URI, depth: number): Promise<void> => {
			if (depth > 10) return;

			try {
				const stat = await this.fileService.resolve(uri);

				if (stat.isFile) {
					const ext = '.' + uri.path.split('.').pop();
					if (codeExtensions.includes(ext)) {
						files++;
						try {
							const content = await this.fileService.readFile(uri);
							lines += content.value.toString().split('\n').length;
						} catch {
							// 忽略读取错误
						}
					}
				} else if (stat.isDirectory && stat.children) {
					for (const child of stat.children) {
						const name = child.name;
						if (name === 'node_modules' || name === '.git' || name === 'dist') {
							continue;
						}
						await scan(child.resource, depth + 1);
					}
				}
			} catch {
				// 忽略错误
			}
		};

		await scan(rootUri, 0);
		return { files, lines };
	}
}
