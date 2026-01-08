/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ============================================================================
 * chatCollections.ts - 聊天集合工具模块
 * ============================================================================
 *
 * 【文件用途】
 * 本文件提供了聊天功能中使用的集合工具类。
 * 主要包含资源池（ResourcePool）实现，用于复用昂贵的 UI 组件。
 *
 * 【核心功能】
 * 1. ResourcePool<T> - 泛型资源池，管理可复用资源
 * 2. IDisposableReference<T> - 可释放引用接口
 *
 * 【设计模式】
 * 对象池模式（Object Pool Pattern）：
 * - 预先创建一组对象放入池中
 * - 需要时从池中获取，用完后归还
 * - 避免频繁创建和销毁对象的性能开销
 *
 * 【使用场景】
 * 聊天列表中的代码块编辑器、Markdown 渲染器等昂贵组件
 * 通过资源池复用，显著提升滚动性能
 *
 * 【学习要点】
 * 1. 对象池模式的实现
 * 2. TypeScript 泛型的使用
 * 3. 资源生命周期管理
 */

// ============================================================================
// 导入依赖 - Import Dependencies
// ============================================================================

// IDisposable: 可释放接口；Disposable: 资源释放基类
import { IDisposable, Disposable } from '../../../../../../base/common/lifecycle.js';

// ============================================================================
// 资源池类 - Resource Pool Class
// ============================================================================

/**
 * ResourcePool<T> - 泛型资源池
 *
 * 【功能说明】
 * 管理一组可复用的资源（如编辑器、渲染器等）。
 * 通过 get() 获取资源，通过 release() 归还资源。
 *
 * 【工作原理】
 * 1. 调用 get() 时，先检查池中是否有空闲资源
 * 2. 如果有，直接取出使用
 * 3. 如果没有，调用工厂函数创建新资源
 * 4. 使用完毕后，调用 release() 将资源放回池中
 *
 * 【泛型约束】
 * T 必须实现 IDisposable 接口，确保资源可以被正确释放
 */
export class ResourcePool<T extends IDisposable> extends Disposable {
	// 资源池 - 存储空闲资源
	private readonly pool: T[] = [];

	// 正在使用的资源集合
	private _inUse = new Set<T>;
	public get inUse(): ReadonlySet<T> {
		return this._inUse;
	}

	/**
	 * 构造函数
	 *
	 * @param _itemFactory - 资源工厂函数，用于创建新资源
	 */
	constructor(
		private readonly _itemFactory: () => T,
	) {
		super();
	}

	/**
	 * get() - 从池中获取资源
	 *
	 * 【算法】
	 * 1. 检查池中是否有空闲资源
	 * 2. 如果有，弹出并返回
	 * 3. 如果没有，创建新资源
	 * 4. 标记资源为"使用中"
	 *
	 * @returns 可用的资源实例
	 */
	get(): T {
		if (this.pool.length > 0) {
			// 从池中取出空闲资源
			const item = this.pool.pop()!;
			this._inUse.add(item);
			return item;
		}

		// 池为空，创建新资源
		const item = this._register(this._itemFactory());
		this._inUse.add(item);
		return item;
	}

	/**
	 * release() - 将资源归还到池中
	 *
	 * @param item - 要归还的资源
	 */
	release(item: T): void {
		// 从"使用中"集合移除
		this._inUse.delete(item);
		// 放回池中以便复用
		this.pool.push(item);
	}
}

// ============================================================================
// 接口定义 - Interface Definitions
// ============================================================================

/**
 * IDisposableReference<T> - 可释放引用接口
 *
 * 表示对某个对象的引用，该引用本身是可释放的。
 * 包含一个 isStale() 方法用于检查引用是否已过期。
 */
export interface IDisposableReference<T> extends IDisposable {
	// 被引用的对象
	object: T;
	// 检查引用是否已过期
	isStale: () => boolean;
}
