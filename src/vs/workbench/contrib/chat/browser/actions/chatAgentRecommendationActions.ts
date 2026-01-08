/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ============================================================================
 * chatAgentRecommendationActions.ts - 聊天代理推荐操作模块
 * ============================================================================
 *
 * 【文件用途】
 * 本文件实现了聊天代理（扩展）的推荐系统。
 * 当用户使用聊天功能时，系统会根据产品配置推荐相关的聊天扩展。
 *
 * 【核心功能】
 * 1. ChatAgentRecommendation - 聊天代理推荐的工作台贡献
 *    - 读取产品配置中的聊天会话推荐
 *    - 为每个推荐创建安装操作
 *    - 监听扩展的安装/卸载事件，动态更新推荐状态
 *
 * 2. 动态菜单注册
 *    - 根据推荐配置动态创建安装命令
 *    - 只在扩展未安装时显示推荐
 *
 * 【工作台贡献（Workbench Contribution）】
 * IWorkbenchContribution 是 VS Code 的扩展点机制
 * 实现此接口的类会在工作台启动时自动实例化
 * 用于注册功能、监听事件、初始化状态等
 *
 * 【学习要点】
 * 1. 如何实现 IWorkbenchContribution
 * 2. 如何动态注册和管理 Action
 * 3. 如何使用 ContextKey 控制菜单项的显示
 * 4. 如何监听扩展安装/卸载事件
 */

// ============================================================================
// 导入依赖 - Import Dependencies
// ============================================================================

// Codicon: VS Code 图标库
import { Codicon } from '../../../../../base/common/codicons.js';

// TimeoutTimer: 超时定时器，用于延时操作
import { TimeoutTimer } from '../../../../../base/common/async.js';

// Disposable: 资源释放基类，用于管理订阅和清理资源
import { Disposable } from '../../../../../base/common/lifecycle.js';

// localize2: 国际化函数，返回包含原文的对象
import { localize2 } from '../../../../../nls.js';

// Action2: 操作基类；MenuId: 菜单标识；registerAction2: 注册操作
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';

// ContextKeyExpr: 上下文键表达式
// IContextKey: 上下文键接口
// IContextKeyService: 上下文键服务
// RawContextKey: 原始上下文键（用于创建新的上下文键）
import { ContextKeyExpr, IContextKey, IContextKeyService, RawContextKey } from '../../../../../platform/contextkey/common/contextkey.js';

// IExtensionGalleryService: 扩展市场服务，用于查询扩展信息
import { IExtensionGalleryService } from '../../../../../platform/extensionManagement/common/extensionManagement.js';

// ICommandService: 命令服务；CommandsRegistry: 命令注册表
import { ICommandService, CommandsRegistry } from '../../../../../platform/commands/common/commands.js';

// IProductService: 产品服务，提供产品配置信息
import { IProductService } from '../../../../../platform/product/common/productService.js';

// IWorkbenchContribution: 工作台贡献点接口
import { IWorkbenchContribution } from '../../../../common/contributions.js';

// ServicesAccessor: 服务访问器
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';

// IWorkbenchExtensionManagementService: 扩展管理服务
import { IWorkbenchExtensionManagementService } from '../../../../services/extensionManagement/common/extensionManagement.js';

// CHAT_CATEGORY: 聊天命令分类
import { CHAT_CATEGORY } from './chatActions.js';

// IChatSessionRecommendation: 聊天会话推荐接口（来自产品配置）
import { IChatSessionRecommendation } from '../../../../../base/common/product.js';

// ExtensionIdentifier: 扩展标识符工具类
import { ExtensionIdentifier } from '../../../../../platform/extensions/common/extensions.js';

// ChatAgentLocation: 聊天代理位置枚举
import { ChatAgentLocation } from '../../common/constants.js';

// IChatService: 聊天服务接口
import { IChatService } from '../../common/chatService/chatService.js';

// ============================================================================
// 常量定义 - Constants
// ============================================================================

/**
 * INSTALL_CONTEXT_PREFIX - 安装推荐上下文键前缀
 *
 * 用于为每个推荐的扩展创建唯一的上下文键
 * 格式：chat.installRecommendationAvailable.<extensionId>
 * 当值为 true 时，表示该扩展未安装，应显示安装推荐
 */
const INSTALL_CONTEXT_PREFIX = 'chat.installRecommendationAvailable';

// ============================================================================
// 工作台贡献类 - Workbench Contribution Class
// ============================================================================

/**
 * ChatAgentRecommendation - 聊天代理推荐贡献
 *
 * 【功能说明】
 * 这是一个工作台贡献（Workbench Contribution），在 VS Code 启动时自动初始化。
 * 它负责：
 * 1. 读取产品配置中的聊天扩展推荐
 * 2. 为每个推荐动态注册安装命令
 * 3. 监听扩展的安装/卸载，更新推荐的可见性
 *
 * 【设计模式】
 * - 继承 Disposable：确保资源（事件监听器等）能被正确清理
 * - 实现 IWorkbenchContribution：集成到 VS Code 的生命周期管理
 *
 * 【依赖注入】
 * 使用 @装饰器 语法注入服务，这是 VS Code 的依赖注入机制
 */
export class ChatAgentRecommendation extends Disposable implements IWorkbenchContribution {
	// 贡献的唯一标识符，用于在贡献注册表中查找
	static readonly ID = 'workbench.contrib.chatAgentRecommendation';

	// 存储每个扩展的可用性上下文键
	// Key: 扩展 ID（小写）
	// Value: 上下文键（boolean 类型，true 表示可以安装/推荐）
	private readonly availabilityContextKeys = new Map<string, IContextKey<boolean>>();

	// 刷新请求 ID，用于防止并发刷新导致的竞态条件
	// 每次刷新时递增，只有最新的请求才会更新状态
	private refreshRequestId = 0;

	/**
	 * 构造函数 - 使用依赖注入获取所需服务
	 *
	 * @param productService - 产品服务，提供产品配置（包含推荐列表）
	 * @param extensionGalleryService - 扩展市场服务，检查市场是否可用
	 * @param extensionManagementService - 扩展管理服务，管理扩展安装
	 * @param contextKeyService - 上下文键服务，管理上下文状态
	 */
	constructor(
		@IProductService private readonly productService: IProductService,
		@IExtensionGalleryService private readonly extensionGalleryService: IExtensionGalleryService,
		@IWorkbenchExtensionManagementService private readonly extensionManagementService: IWorkbenchExtensionManagementService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
	) {
		// 调用父类构造函数（Disposable）
		super();

		// 从产品配置中获取聊天会话推荐列表
		const recommendations = this.productService.chatSessionRecommendations;

		// 如果没有推荐或扩展市场不可用，直接返回
		if (!recommendations?.length || !this.extensionGalleryService.isEnabled()) {
			return;
		}

		// 为每个推荐注册安装命令
		for (const recommendation of recommendations) {
			this.registerRecommendation(recommendation);
		}

		// 定义刷新函数
		const refresh = () => this.refreshInstallAvailability();

		// 监听扩展安装事件 - 当用户安装扩展时刷新可用性
		this._register(this.extensionManagementService.onProfileAwareDidInstallExtensions(refresh));
		// 监听扩展卸载事件 - 当用户卸载扩展时刷新可用性
		this._register(this.extensionManagementService.onProfileAwareDidUninstallExtension(refresh));
		// 监听配置文件更改事件 - 当用户切换配置文件时刷新可用性
		this._register(this.extensionManagementService.onDidChangeProfile(refresh));

		// 初始刷新一次可用性状态
		this.refreshInstallAvailability();
	}

	/**
	 * registerRecommendation() - 注册单个推荐的安装命令
	 *
	 * 【工作流程】
	 * 1. 生成唯一的命令 ID 和上下文键 ID
	 * 2. 创建并绑定上下文键
	 * 3. 动态创建并注册 Action2 类
	 *
	 * @param recommendation - 推荐配置对象
	 */
	private registerRecommendation(recommendation: IChatSessionRecommendation): void {
		// 将扩展 ID 转换为标准化的键（小写）
		const extensionKey = ExtensionIdentifier.toKey(recommendation.extensionId);

		// 生成唯一的命令 ID
		// 格式：chat.installRecommendation.<extensionKey>.<name>
		const commandId = `chat.installRecommendation.${extensionKey}.${recommendation.name}`;

		// 生成上下文键 ID
		// 格式：chat.installRecommendationAvailable.<extensionKey>
		const availabilityContextId = `${INSTALL_CONTEXT_PREFIX}.${extensionKey}`;

		// 创建上下文键并绑定到上下文服务
		// 初始值为 false，稍后会根据安装状态更新
		const availabilityContext = new RawContextKey<boolean>(availabilityContextId, false).bindTo(this.contextKeyService);

		// 保存上下文键引用，用于后续更新
		this.availabilityContextKeys.set(extensionKey, availabilityContext);

		// 创建命令标题（本地化）
		const title = localize2('chat.installRecommendation', "New {0}", recommendation.displayName);

		// 动态创建并注册 Action2 类
		// 使用匿名类继承 Action2
		this._register(registerAction2(class extends Action2 {
			constructor() {
				super({
					// 命令 ID
					id: commandId,
					// 命令标题
					title,
					// 工具提示（显示描述）
					tooltip: recommendation.description,
					// 不在命令面板中显示
					f1: false,
					// 命令分类
					category: CHAT_CATEGORY,
					// 使用扩展图标
					icon: Codicon.extensions,
					// 菜单配置
					menu: [
						{
							// 添加到"新建聊天"菜单
							id: MenuId.ChatNewMenu,
							// 放在推荐分组
							group: '4_recommendations',
							// 只在扩展未安装时显示（上下文键为 true）
							when: ContextKeyExpr.equals(availabilityContextId, true)
						}
					]
				});
			}

			/**
			 * run() - 执行安装推荐扩展
			 */
			override async run(accessor: ServicesAccessor): Promise<void> {
				const commandService = accessor.get(ICommandService);
				const productService = accessor.get(IProductService);
				const chatService = accessor.get(IChatService);

				// 判断是否安装预发布版本
				// 非 stable 版本（如 Insiders）会安装预发布版本
				const installPreReleaseVersion = productService.quality !== 'stable';

				// 执行扩展安装命令
				await commandService.executeCommand('workbench.extensions.installExtension', recommendation.extensionId, {
					installPreReleaseVersion
				});

				// 运行安装后命令（如果配置了）
				await runPostInstallCommand(commandService, chatService, recommendation.postInstallCommand);
			}
		}));
	}

	/**
	 * refreshInstallAvailability() - 刷新推荐的可用性状态
	 *
	 * 【功能说明】
	 * 检查每个推荐的扩展是否已安装
	 * 如果未安装，设置上下文键为 true（显示推荐）
	 * 如果已安装，设置上下文键为 false（隐藏推荐）
	 *
	 * 【并发控制】
	 * 使用 refreshRequestId 防止并发请求导致的状态不一致
	 * 只有最新的请求才会更新状态
	 */
	private refreshInstallAvailability(): void {
		// 如果没有上下文键，直接返回
		if (!this.availabilityContextKeys.size) {
			return;
		}

		// 递增请求 ID，标记这是最新的请求
		const currentRequest = ++this.refreshRequestId;

		// 异步获取已安装的扩展列表
		this.extensionManagementService.getInstalled().then(installedExtensions => {
			// 检查是否仍是最新请求
			if (currentRequest !== this.refreshRequestId) {
				return; // 已有更新的请求，放弃此次更新
			}

			// 创建已安装扩展的 Set（用于快速查找）
			const installed = new Set(installedExtensions.map(ext => ExtensionIdentifier.toKey(ext.identifier.id)));

			// 更新每个推荐的上下文键
			for (const [extensionKey, context] of this.availabilityContextKeys) {
				// 如果未安装，设置为 true（显示推荐）
				// 如果已安装，设置为 false（隐藏推荐）
				context.set(!installed.has(extensionKey));
			}
		}, () => {
			// 获取扩展列表失败时的处理
			if (currentRequest !== this.refreshRequestId) {
				return;
			}

			// 出错时隐藏所有推荐
			for (const [, context] of this.availabilityContextKeys) {
				context.set(false);
			}
		});
	}
}

// ============================================================================
// 辅助函数 - Helper Functions
// ============================================================================

/**
 * runPostInstallCommand() - 运行安装后命令
 *
 * 【功能说明】
 * 某些扩展在安装后需要执行特定命令来完成初始化
 * 例如：打开欢迎页面、激活功能等
 *
 * @param commandService - 命令服务
 * @param chatService - 聊天服务
 * @param commandId - 要执行的命令 ID（可选）
 */
async function runPostInstallCommand(commandService: ICommandService, chatService: IChatService, commandId: string | undefined): Promise<void> {
	// 如果没有配置安装后命令，直接返回
	if (!commandId) {
		return;
	}

	// 等待命令注册完成（扩展可能还在加载）
	await waitForCommandRegistration(commandId);

	// 激活默认的聊天代理
	await chatService.activateDefaultAgent(ChatAgentLocation.Chat);

	try {
		// 执行安装后命令
		await commandService.executeCommand(commandId);
	} catch {
		// 命令执行失败或被取消时忽略错误
		// 这是预期的行为，不需要向用户报告
	}
}

/**
 * waitForCommandRegistration() - 等待命令注册
 *
 * 【功能说明】
 * 扩展安装后，其命令可能还没有注册到系统中
 * 此函数会等待指定命令注册完成，或超时后返回
 *
 * 【实现细节】
 * - 如果命令已注册，立即返回
 * - 否则监听命令注册事件
 * - 设置 10 秒超时，防止无限等待
 *
 * @param commandId - 要等待的命令 ID
 * @returns Promise，在命令注册或超时后 resolve
 */
function waitForCommandRegistration(commandId: string): Promise<void> {
	// 检查命令是否已注册
	if (CommandsRegistry.getCommands().has(commandId)) {
		return Promise.resolve(); // 已注册，立即返回
	}

	// 创建 Promise 等待命令注册
	return new Promise<void>(resolve => {
		// 创建超时定时器
		const timer = new TimeoutTimer();

		// 监听命令注册事件
		const listener = CommandsRegistry.onDidRegisterCommand((id: string) => {
			if (id === commandId) {
				// 命令已注册，清理资源并 resolve
				listener.dispose();
				timer.dispose();
				resolve();
			}
		});

		// 设置 10 秒超时
		timer.cancelAndSet(() => {
			// 超时后清理资源并 resolve（即使命令未注册也继续）
			listener.dispose();
			resolve();
		}, 10_000); // 10 秒超时
	});
}
