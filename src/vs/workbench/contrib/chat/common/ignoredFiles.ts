/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 语言模型忽略文件服务模块
 *
 * 本文件定义了用于管理AI语言模型应忽略的文件的服务：
 * - ILanguageModelIgnoredFileProvider - 忽略文件提供者接口
 * - ILanguageModelIgnoredFilesService - 忽略文件服务接口
 * - LanguageModelIgnoredFilesService - 服务实现
 *
 * 用途：
 * - 防止敏感文件内容被发送到AI模型
 * - 支持.gitignore风格的文件排除
 * - 允许扩展注册自定义的忽略规则
 */

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';

/**
 * 语言模型忽略文件提供者接口
 * 由扩展实现，提供文件忽略判断逻辑
 */
export interface ILanguageModelIgnoredFileProvider {
	/**
	 * 检查文件是否应被忽略
	 * @param uri 文件URI
	 * @param token 取消令牌
	 * @returns 是否忽略该文件
	 */
	isFileIgnored(uri: URI, token: CancellationToken): Promise<boolean>;
}

/** 语言模型忽略文件服务的依赖注入标识符 */
export const ILanguageModelIgnoredFilesService = createDecorator<ILanguageModelIgnoredFilesService>('languageModelIgnoredFilesService');

/**
 * 语言模型忽略文件服务接口
 */
export interface ILanguageModelIgnoredFilesService {
	_serviceBrand: undefined;

	/** 检查文件是否被忽略 */
	fileIsIgnored(uri: URI, token: CancellationToken): Promise<boolean>;
	/** 注册忽略文件提供者 */
	registerIgnoredFileProvider(provider: ILanguageModelIgnoredFileProvider): IDisposable;
}

/**
 * 语言模型忽略文件服务实现
 * 管理已注册的提供者并协调文件忽略检查
 */
export class LanguageModelIgnoredFilesService implements ILanguageModelIgnoredFilesService {
	_serviceBrand: undefined;

	/** 已注册的提供者集合 */
	private readonly _providers = new Set<ILanguageModelIgnoredFileProvider>();

	/**
	 * 检查文件是否应被忽略
	 * 使用第一个可用的提供者进行检查
	 */
	async fileIsIgnored(uri: URI, token: CancellationToken): Promise<boolean> {
		// 使用第一个提供者
		const provider = this._providers.values().next().value;
		return provider ?
			provider.isFileIgnored(uri, token) :
			false;
	}

	/**
	 * 注册忽略文件提供者
	 * @param provider 提供者实例
	 * @returns 用于注销的Disposable
	 */
	registerIgnoredFileProvider(provider: ILanguageModelIgnoredFileProvider): IDisposable {
		this._providers.add(provider);
		return toDisposable(() => {
			this._providers.delete(provider);
		});
	}
}
