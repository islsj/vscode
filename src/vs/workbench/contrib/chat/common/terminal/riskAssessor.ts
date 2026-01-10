/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import {
	IRiskAssessorService as IRiskAssessorServiceType,
	IRiskAssessment,
	CommandRiskLevel,
	CommandType,
} from './types.js';

export const IRiskAssessorService = createDecorator<IRiskAssessorServiceType>('riskAssessorService');

/**
 * 命令风险规则
 */
interface ICommandRule {
	readonly pattern: RegExp;
	readonly riskLevel: CommandRiskLevel;
	readonly type: CommandType;
	readonly warning?: string;
}

/**
 * 风险评估服务实现
 */
export class RiskAssessorService extends Disposable implements IRiskAssessorServiceType {
	declare readonly _serviceBrand: undefined;

	// 安全命令 - 可自动执行
	private readonly safeCommands: ICommandRule[] = [
		// 包管理器 - 只读操作
		{ pattern: /^npm\s+(list|ls|outdated|audit|view|info|search|help)/, riskLevel: CommandRiskLevel.Safe, type: CommandType.PackageManager },
		{ pattern: /^yarn\s+(list|info|why|outdated|audit)/, riskLevel: CommandRiskLevel.Safe, type: CommandType.PackageManager },
		{ pattern: /^pnpm\s+(list|ls|outdated|audit|why)/, riskLevel: CommandRiskLevel.Safe, type: CommandType.PackageManager },

		// Git - 只读操作
		{ pattern: /^git\s+(status|log|diff|branch|tag|show|blame|reflog|stash list)/, riskLevel: CommandRiskLevel.Safe, type: CommandType.Git },
		{ pattern: /^git\s+remote\s+-v/, riskLevel: CommandRiskLevel.Safe, type: CommandType.Git },

		// 文件系统 - 只读操作
		{ pattern: /^(ls|dir|pwd|cat|head|tail|less|more|wc|find|grep|rg|fd|tree|file|stat)(\s|$)/, riskLevel: CommandRiskLevel.Safe, type: CommandType.FileSystem },
		{ pattern: /^(which|whereis|type|command -v)/, riskLevel: CommandRiskLevel.Safe, type: CommandType.FileSystem },

		// 环境检查
		{ pattern: /^(node|npm|yarn|pnpm|python|pip|ruby|go|rustc|cargo)\s+(--version|-v|version)/, riskLevel: CommandRiskLevel.Safe, type: CommandType.Other },
		{ pattern: /^(echo|printf|date|whoami|hostname|uname)(\s|$)/, riskLevel: CommandRiskLevel.Safe, type: CommandType.Other },

		// TypeScript/JavaScript 检查
		{ pattern: /^(tsc|npx tsc)\s+--noEmit/, riskLevel: CommandRiskLevel.Safe, type: CommandType.Build },
		{ pattern: /^(eslint|prettier|tslint)\s+--check/, riskLevel: CommandRiskLevel.Safe, type: CommandType.Build },
	];

	// 需要确认的命令
	private readonly confirmCommands: ICommandRule[] = [
		// 包管理器 - 安装/卸载
		{ pattern: /^npm\s+(install|i|ci|uninstall|un|update|up|link|rebuild)/, riskLevel: CommandRiskLevel.NeedsConfirm, type: CommandType.PackageManager, warning: '将修改 node_modules' },
		{ pattern: /^yarn\s+(add|remove|install|upgrade|link)/, riskLevel: CommandRiskLevel.NeedsConfirm, type: CommandType.PackageManager, warning: '将修改 node_modules' },
		{ pattern: /^pnpm\s+(add|remove|install|update|link)/, riskLevel: CommandRiskLevel.NeedsConfirm, type: CommandType.PackageManager, warning: '将修改 node_modules' },

		// Git - 写操作
		{ pattern: /^git\s+(add|commit|push|pull|merge|rebase|checkout|switch|restore|reset|cherry-pick)/, riskLevel: CommandRiskLevel.NeedsConfirm, type: CommandType.Git, warning: '将修改 Git 仓库' },
		{ pattern: /^git\s+stash(\s+(push|pop|drop|apply))?/, riskLevel: CommandRiskLevel.NeedsConfirm, type: CommandType.Git },
		{ pattern: /^git\s+branch\s+-[dD]/, riskLevel: CommandRiskLevel.NeedsConfirm, type: CommandType.Git, warning: '将删除分支' },

		// 构建和测试
		{ pattern: /^npm\s+(run|start|test|build)/, riskLevel: CommandRiskLevel.NeedsConfirm, type: CommandType.Build },
		{ pattern: /^yarn\s+(run|start|test|build)/, riskLevel: CommandRiskLevel.NeedsConfirm, type: CommandType.Build },
		{ pattern: /^(make|cmake|cargo build|go build|gradle|mvn)/, riskLevel: CommandRiskLevel.NeedsConfirm, type: CommandType.Build },

		// 文件操作
		{ pattern: /^(rm|mv|cp)\s+[^-]/, riskLevel: CommandRiskLevel.NeedsConfirm, type: CommandType.FileSystem, warning: '将修改文件系统' },
		{ pattern: /^mkdir(\s+-p)?/, riskLevel: CommandRiskLevel.NeedsConfirm, type: CommandType.FileSystem },
		{ pattern: /^touch\s+/, riskLevel: CommandRiskLevel.NeedsConfirm, type: CommandType.FileSystem },

		// 运行程序
		{ pattern: /^(node|npx|tsx|ts-node|python|python3|ruby|go run|cargo run)\s+/, riskLevel: CommandRiskLevel.NeedsConfirm, type: CommandType.Run },

		// Docker
		{ pattern: /^docker\s+(run|build|push|pull|start|stop|rm|rmi)/, riskLevel: CommandRiskLevel.NeedsConfirm, type: CommandType.Other, warning: '将操作 Docker' },
	];

	// 危险命令 - 永久禁止
	private readonly blockedCommands: ICommandRule[] = [
		// 危险的 rm 命令
		{ pattern: /rm\s+(-rf?|--recursive)\s+[\/~]/, riskLevel: CommandRiskLevel.Blocked, type: CommandType.FileSystem, warning: '危险: 可能删除系统文件' },
		{ pattern: /rm\s+(-rf?|--recursive)\s+\*/, riskLevel: CommandRiskLevel.Blocked, type: CommandType.FileSystem, warning: '危险: 可能删除大量文件' },
		{ pattern: /rm\s+-rf?\s+\.\.\/?/, riskLevel: CommandRiskLevel.Blocked, type: CommandType.FileSystem, warning: '危险: 删除父目录' },

		// 磁盘操作
		{ pattern: /mkfs/, riskLevel: CommandRiskLevel.Blocked, type: CommandType.FileSystem, warning: '危险: 格式化磁盘' },
		{ pattern: /dd\s+if=.*of=\/dev\//, riskLevel: CommandRiskLevel.Blocked, type: CommandType.FileSystem, warning: '危险: 直接写入磁盘' },
		{ pattern: />\s*\/dev\/sd/, riskLevel: CommandRiskLevel.Blocked, type: CommandType.FileSystem, warning: '危险: 覆盖磁盘' },

		// Fork bomb
		{ pattern: /:\(\)\{.*:\|:.*\};:/, riskLevel: CommandRiskLevel.Blocked, type: CommandType.Other, warning: '危险: Fork bomb' },

		// 权限提升
		{ pattern: /chmod\s+777\s+\//, riskLevel: CommandRiskLevel.Blocked, type: CommandType.FileSystem, warning: '危险: 修改系统文件权限' },
		{ pattern: /chown\s+-R\s+.*\s+\//, riskLevel: CommandRiskLevel.Blocked, type: CommandType.FileSystem, warning: '危险: 修改系统文件所有者' },

		// 网络危险操作
		{ pattern: /curl.*\|\s*(bash|sh|zsh)/, riskLevel: CommandRiskLevel.Blocked, type: CommandType.Other, warning: '危险: 从网络执行脚本' },
		{ pattern: /wget.*\|\s*(bash|sh|zsh)/, riskLevel: CommandRiskLevel.Blocked, type: CommandType.Other, warning: '危险: 从网络执行脚本' },

		// 历史/配置清除
		{ pattern: /history\s+-c/, riskLevel: CommandRiskLevel.Blocked, type: CommandType.Other, warning: '禁止清除历史' },
		{ pattern: />\s*~\/\.(bash|zsh)rc/, riskLevel: CommandRiskLevel.Blocked, type: CommandType.FileSystem, warning: '危险: 覆盖 shell 配置' },
	];

	constructor(
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	/**
	 * 评估命令风险
	 */
	assessRisk(command: string): IRiskAssessment {
		const trimmedCommand = command.trim();
		this.logService.debug(`[RiskAssessor] Assessing command: ${trimmedCommand}`);

		const warnings: string[] = [];

		// 检查是否被阻止
		for (const rule of this.blockedCommands) {
			if (rule.pattern.test(trimmedCommand)) {
				this.logService.warn(`[RiskAssessor] BLOCKED command: ${trimmedCommand}`);
				return {
					command: trimmedCommand,
					riskLevel: CommandRiskLevel.Blocked,
					type: rule.type,
					warnings: rule.warning ? [rule.warning] : ['此命令被禁止执行'],
					safeToAutoRun: false,
					requiresConfirmation: false,
					blockedReason: rule.warning || '安全策略禁止',
				};
			}
		}

		// 检查是否安全
		for (const rule of this.safeCommands) {
			if (rule.pattern.test(trimmedCommand)) {
				return {
					command: trimmedCommand,
					riskLevel: CommandRiskLevel.Safe,
					type: rule.type,
					warnings: [],
					safeToAutoRun: true,
					requiresConfirmation: false,
				};
			}
		}

		// 检查是否需要确认
		for (const rule of this.confirmCommands) {
			if (rule.pattern.test(trimmedCommand)) {
				if (rule.warning) {
					warnings.push(rule.warning);
				}
				return {
					command: trimmedCommand,
					riskLevel: CommandRiskLevel.NeedsConfirm,
					type: rule.type,
					warnings,
					safeToAutoRun: false,
					requiresConfirmation: true,
				};
			}
		}

		// 默认为危险命令
		this.logService.info(`[RiskAssessor] Unknown command, treating as dangerous: ${trimmedCommand}`);
		return {
			command: trimmedCommand,
			riskLevel: CommandRiskLevel.Dangerous,
			type: this.getCommandType(trimmedCommand),
			warnings: ['未知命令，建议谨慎执行'],
			safeToAutoRun: false,
			requiresConfirmation: true,
		};
	}

	/**
	 * 命令是否安全
	 */
	isCommandSafe(command: string): boolean {
		const assessment = this.assessRisk(command);
		return assessment.riskLevel === CommandRiskLevel.Safe;
	}

	/**
	 * 命令是否被阻止
	 */
	isCommandBlocked(command: string): boolean {
		const assessment = this.assessRisk(command);
		return assessment.riskLevel === CommandRiskLevel.Blocked;
	}

	/**
	 * 获取命令类型
	 */
	getCommandType(command: string): CommandType {
		const trimmed = command.trim();

		if (/^(npm|yarn|pnpm|pip|gem|cargo|composer)/.test(trimmed)) {
			return CommandType.PackageManager;
		}
		if (/^git/.test(trimmed)) {
			return CommandType.Git;
		}
		if (/^(ls|dir|cat|rm|mv|cp|mkdir|touch|find|grep)/.test(trimmed)) {
			return CommandType.FileSystem;
		}
		if (/^(make|cmake|gradle|mvn|tsc|webpack|rollup|vite|esbuild)/.test(trimmed)) {
			return CommandType.Build;
		}
		if (/^(npm\s+(run\s+)?test|yarn\s+test|jest|mocha|pytest|go\s+test)/.test(trimmed)) {
			return CommandType.Test;
		}
		if (/^(node|python|ruby|go\s+run|cargo\s+run|java|php)/.test(trimmed)) {
			return CommandType.Run;
		}

		return CommandType.Other;
	}
}
