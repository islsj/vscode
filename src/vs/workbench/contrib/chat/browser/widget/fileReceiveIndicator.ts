/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { $, append } from '../../../../../base/browser/dom.js';
import { Emitter, Event } from '../../../../../base/common/event.js';

/**
 * 文件接收状态
 */
export interface IFileReceiveState {
	readonly fileName: string;
	readonly filePath?: string;
	readonly status: 'receiving' | 'completed' | 'new';
	readonly tokens?: number;
	readonly progress?: number; // 0-100
}

/**
 * 文件接收指示器组件
 * 显示类似 Windsurf 的代码接收动画效果
 */
export class FileReceiveIndicator extends Disposable {
	private readonly container: HTMLElement;
	private readonly filesContainer: HTMLElement;
	private readonly files = new Map<string, FileReceiveItem>();

	private readonly _onDidComplete = this._register(new Emitter<string>());
	readonly onDidComplete: Event<string> = this._onDidComplete.event;

	constructor(parent: HTMLElement) {
		super();

		this.container = append(parent, $('.file-receive-indicator'));
		this.filesContainer = append(this.container, $('.file-receive-list'));

		this.applyStyles();
	}

	private applyStyles(): void {
		// 检查样式是否已存在
		if (document.getElementById('file-receive-indicator-styles')) {
			return;
		}

		const style = document.createElement('style');
		style.id = 'file-receive-indicator-styles';
		style.textContent = `
			.file-receive-indicator {
				margin: 8px 0;
			}

			.file-receive-list {
				display: flex;
				flex-direction: column;
				gap: 4px;
			}

			.file-receive-item {
				display: flex;
				align-items: center;
				padding: 8px 12px;
				background: var(--vscode-editor-inactiveSelectionBackground);
				border-radius: 6px;
				font-size: 13px;
				animation: fadeIn 0.3s ease-out;
			}

			@keyframes fadeIn {
				from {
					opacity: 0;
					transform: translateY(-4px);
				}
				to {
					opacity: 1;
					transform: translateY(0);
				}
			}

			.file-receive-icon {
				width: 20px;
				height: 20px;
				margin-right: 8px;
				display: flex;
				align-items: center;
				justify-content: center;
			}

			.file-receive-icon.loading {
				animation: spin 1s linear infinite;
			}

			.file-receive-icon.loading::before {
				content: '';
				width: 14px;
				height: 14px;
				border: 2px solid var(--vscode-progressBar-background);
				border-top-color: transparent;
				border-radius: 50%;
			}

			.file-receive-icon.completed::before {
				content: '✓';
				color: var(--vscode-testing-iconPassed);
				font-size: 14px;
			}

			@keyframes spin {
				from { transform: rotate(0deg); }
				to { transform: rotate(360deg); }
			}

			.file-receive-name {
				flex: 1;
				font-family: var(--monaco-monospace-font);
				color: var(--vscode-editor-foreground);
				overflow: hidden;
				text-overflow: ellipsis;
				white-space: nowrap;
			}

			.file-receive-badge {
				margin-left: 8px;
				padding: 2px 6px;
				border-radius: 4px;
				font-size: 11px;
				font-weight: 500;
			}

			.file-receive-badge.new {
				background: var(--vscode-testing-iconPassed);
				color: white;
			}

			.file-receive-badge.modified {
				background: var(--vscode-gitDecoration-modifiedResourceForeground);
				color: white;
			}

			.file-receive-tokens {
				margin-left: 8px;
				color: var(--vscode-descriptionForeground);
				font-size: 12px;
				display: flex;
				align-items: center;
				gap: 4px;
			}

			.file-receive-tokens::before {
				content: '↓';
				opacity: 0.7;
			}

			.file-receive-progress {
				position: absolute;
				bottom: 0;
				left: 0;
				height: 2px;
				background: var(--vscode-progressBar-background);
				border-radius: 0 0 6px 6px;
				transition: width 0.2s ease-out;
			}

			.file-receive-item {
				position: relative;
				overflow: hidden;
			}
		`;
		document.head.appendChild(style);
	}

	/**
	 * 添加或更新文件接收状态
	 */
	updateFile(state: IFileReceiveState): void {
		let item = this.files.get(state.fileName);

		if (!item) {
			item = new FileReceiveItem(this.filesContainer, state);
			this.files.set(state.fileName, item);
		} else {
			item.update(state);
		}

		if (state.status === 'completed') {
			this._onDidComplete.fire(state.fileName);
		}
	}

	/**
	 * 移除文件指示器
	 */
	removeFile(fileName: string): void {
		const item = this.files.get(fileName);
		if (item) {
			item.dispose();
			this.files.delete(fileName);
		}
	}

	/**
	 * 清除所有文件指示器
	 */
	clear(): void {
		for (const item of this.files.values()) {
			item.dispose();
		}
		this.files.clear();
	}

	/**
	 * 设置文件完成状态
	 */
	completeFile(fileName: string, tokens?: number): void {
		this.updateFile({
			fileName,
			status: 'completed',
			tokens,
		});
	}

	override dispose(): void {
		this.clear();
		super.dispose();
	}
}

/**
 * 单个文件接收项
 */
class FileReceiveItem extends Disposable {
	private readonly element: HTMLElement;
	private readonly iconEl: HTMLElement;
	private readonly nameEl: HTMLElement;
	private readonly badgeEl: HTMLElement;
	private readonly tokensEl: HTMLElement;
	private readonly progressEl: HTMLElement;

	constructor(parent: HTMLElement, state: IFileReceiveState) {
		super();

		this.element = append(parent, $('.file-receive-item'));

		// 图标
		this.iconEl = append(this.element, $('.file-receive-icon'));

		// 文件名
		this.nameEl = append(this.element, $('.file-receive-name'));

		// 状态标签
		this.badgeEl = append(this.element, $('.file-receive-badge'));

		// Token 计数
		this.tokensEl = append(this.element, $('.file-receive-tokens'));

		// 进度条
		this.progressEl = append(this.element, $('.file-receive-progress'));

		this.update(state);
	}

	update(state: IFileReceiveState): void {
		// 更新图标
		this.iconEl.className = 'file-receive-icon';
		if (state.status === 'receiving') {
			this.iconEl.classList.add('loading');
		} else if (state.status === 'completed') {
			this.iconEl.classList.add('completed');
		}

		// 更新文件名
		this.nameEl.textContent = state.fileName;
		this.nameEl.title = state.filePath || state.fileName;

		// 更新标签
		this.badgeEl.className = 'file-receive-badge';
		if (state.status === 'new') {
			this.badgeEl.classList.add('new');
			this.badgeEl.textContent = 'new';
			this.badgeEl.style.display = '';
		} else if (state.status === 'completed') {
			this.badgeEl.style.display = 'none';
		} else {
			this.badgeEl.style.display = 'none';
		}

		// 更新 Token 计数
		if (state.tokens !== undefined && state.tokens > 0) {
			this.tokensEl.textContent = this.formatTokens(state.tokens);
			this.tokensEl.style.display = '';
		} else {
			this.tokensEl.style.display = 'none';
		}

		// 更新进度条
		if (state.progress !== undefined && state.status === 'receiving') {
			this.progressEl.style.width = `${state.progress}%`;
			this.progressEl.style.display = '';
		} else if (state.status === 'completed') {
			this.progressEl.style.width = '100%';
			// 完成后短暂显示再隐藏
			setTimeout(() => {
				this.progressEl.style.display = 'none';
			}, 500);
		} else {
			this.progressEl.style.display = 'none';
		}
	}

	private formatTokens(tokens: number): string {
		if (tokens >= 1000) {
			return `${(tokens / 1000).toFixed(1)}k tokens`;
		}
		return `${tokens} tokens`;
	}

	override dispose(): void {
		this.element.remove();
		super.dispose();
	}
}

/**
 * 创建文件接收指示器的工厂函数
 */
export function createFileReceiveIndicator(parent: HTMLElement): FileReceiveIndicator {
	return new FileReceiveIndicator(parent);
}
