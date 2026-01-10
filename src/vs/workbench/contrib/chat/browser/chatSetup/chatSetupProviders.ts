/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { Emitter } from '../../../../../base/common/event.js';
import { MarkdownString } from '../../../../../base/common/htmlContent.js';
import { Lazy } from '../../../../../base/common/lazy.js';
import { Disposable, DisposableStore, IDisposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize, localize2 } from '../../../../../nls.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import product from '../../../../../platform/product/common/product.js';
import { ITelemetryService } from '../../../../../platform/telemetry/common/telemetry.js';
import { IWorkspaceTrustManagementService } from '../../../../../platform/workspace/common/workspaceTrust.js';
import { IWorkbenchEnvironmentService } from '../../../../services/environment/common/environmentService.js';
import { nullExtensionDescription } from '../../../../services/extensions/common/extensions.js';
import { ExtensionIdentifier } from '../../../../../platform/extensions/common/extensions.js';
import { CountTokensCallback, ILanguageModelToolsService, IPreparedToolInvocation, IToolData, IToolImpl, IToolInvocation, IToolResult, ToolDataSource, ToolProgress } from '../../common/tools/languageModelToolsService.js';
import { IChatAgentImplementation, IChatAgentRequest, IChatAgentResult, IChatAgentService } from '../../common/participants/chatAgents.js';
import { ChatEntitlementContext, IChatEntitlementService } from '../../../../services/chat/common/chatEntitlementService.js';
import { ChatMode } from '../../common/chatModes.js';
import { IChatProgress, IChatService } from '../../common/chatService/chatService.js';
import { IChatRequestVariableEntry, isChatRequestFileEntry } from '../../common/attachments/chatVariableEntries.js';
import { IChatVariablesService } from '../../common/attachments/chatVariables.js';
import { isLocation } from '../../../../../editor/common/languages.js';
import { ChatAgentLocation, ChatConfiguration, ChatModeKind } from '../../common/constants.js';
import { ChatMessageRole, IChatMessage, IChatMessagePart, IChatResponseTextPart, ILanguageModelsService } from '../../common/languageModels.js';
import { CHAT_OPEN_ACTION_ID } from '../actions/chatActions.js';
import { IChatWidgetService } from '../chat.js';
import { ILanguageFeaturesService } from '../../../../../editor/common/services/languageFeatures.js';
import { CodeAction, CodeActionList, Command, NewSymbolName, NewSymbolNameTriggerKind } from '../../../../../editor/common/languages.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { IRange, Range } from '../../../../../editor/common/core/range.js';
import { ISelection, Selection } from '../../../../../editor/common/core/selection.js';
import { CodeActionKind } from '../../../../../editor/contrib/codeAction/common/types.js';
import { ACTION_START as INLINE_CHAT_START } from '../../../inlineChat/common/inlineChat.js';
import { IPosition } from '../../../../../editor/common/core/position.js';
import { IMarker, IMarkerService, MarkerSeverity } from '../../../../../platform/markers/common/markers.js';
import { ChatSetupController } from './chatSetupController.js';
import { ChatSetupAnonymous } from './chatSetup.js';
import { ChatSetup } from './chatSetupRunner.js';
import { IChatTodoListService } from '../../common/tools/chatTodoListService.js';
import { buildSystemMessage } from '../../common/prompts/systemPrompts.js';
import { StreamingCodeParser, IFileReceiveEvent } from '../chatEditing/streamingCodeParser.js';
import { ChatModel, ChatRequestModel } from '../../common/model/chatModel.js';
import { ParallelEditService } from '../chatEditing/parallelEditService.js';
import { ISemanticIndexService } from '../../../../services/semanticIndex/common/semanticIndexService.js';
import { conversationContextCache } from '../semanticContext/conversationContextCache.js';

const defaultChat = {
	extensionId: product.defaultChatAgent?.extensionId ?? '',
	chatExtensionId: product.defaultChatAgent?.chatExtensionId ?? '',
	provider: product.defaultChatAgent?.provider ?? { default: { id: '', name: '' }, enterprise: { id: '', name: '' }, apple: { id: '', name: '' }, google: { id: '', name: '' } },
};

const ToolsAgentContextKey = ContextKeyExpr.and(
	ContextKeyExpr.equals(`config.${ChatConfiguration.AgentEnabled}`, true),
	ContextKeyExpr.not(`previewFeaturesDisabled`) // Set by extension
);

export class SetupAgent extends Disposable implements IChatAgentImplementation {

	static registerDefaultAgents(instantiationService: IInstantiationService, location: ChatAgentLocation, mode: ChatModeKind | undefined, context: ChatEntitlementContext, controller: Lazy<ChatSetupController>): { agent: SetupAgent; disposable: IDisposable } {
		return instantiationService.invokeFunction(accessor => {
			const chatAgentService = accessor.get(IChatAgentService);

			let id: string;
			let description = ChatMode.Ask.description.get();
			switch (location) {
				case ChatAgentLocation.Chat:
					if (mode === ChatModeKind.Ask) {
						id = 'setup.chat';
					} else if (mode === ChatModeKind.Edit) {
						id = 'setup.edits';
						description = ChatMode.Edit.description.get();
					} else {
						id = 'setup.agent';
						description = ChatMode.Agent.description.get();
					}
					break;
				case ChatAgentLocation.Terminal:
					id = 'setup.terminal';
					break;
				case ChatAgentLocation.EditorInline:
					id = 'setup.editor';
					break;
				case ChatAgentLocation.Notebook:
					id = 'setup.notebook';
					break;
			}

			return SetupAgent.doRegisterAgent(instantiationService, chatAgentService, id, `${defaultChat.provider.default.name} Copilot` /* Do NOT change, this hides the username altogether in Chat */, true, description, location, mode, context, controller);
		});
	}

	static registerBuiltInAgents(instantiationService: IInstantiationService, context: ChatEntitlementContext, controller: Lazy<ChatSetupController>): IDisposable {
		return instantiationService.invokeFunction(accessor => {
			const chatAgentService = accessor.get(IChatAgentService);

			const disposables = new DisposableStore();

			// Register VSCode agent
			const { disposable: vscodeDisposable } = SetupAgent.doRegisterAgent(instantiationService, chatAgentService, 'setup.vscode', 'vscode', false, localize2('vscodeAgentDescription', "Ask questions about VS Code").value, ChatAgentLocation.Chat, undefined, context, controller);
			disposables.add(vscodeDisposable);

			// Register workspace agent
			const { disposable: workspaceDisposable } = SetupAgent.doRegisterAgent(instantiationService, chatAgentService, 'setup.workspace', 'workspace', false, localize2('workspaceAgentDescription', "Ask about your workspace").value, ChatAgentLocation.Chat, undefined, context, controller);
			disposables.add(workspaceDisposable);

			// Register terminal agent
			const { disposable: terminalDisposable } = SetupAgent.doRegisterAgent(instantiationService, chatAgentService, 'setup.terminal.agent', 'terminal', false, localize2('terminalAgentDescription', "Ask how to do something in the terminal").value, ChatAgentLocation.Chat, undefined, context, controller);
			disposables.add(terminalDisposable);

			// Register tools
			disposables.add(SetupTool.registerTool(instantiationService, {
				id: 'setup_tools_createNewWorkspace',
				source: ToolDataSource.Internal,
				icon: Codicon.newFolder,
				displayName: localize('setupToolDisplayName', "New Workspace"),
				modelDescription: 'Scaffold a new workspace in VS Code',
				userDescription: localize('setupToolsDescription', "Scaffold a new workspace in VS Code"),
				canBeReferencedInPrompt: true,
				toolReferenceName: 'new',
				when: ContextKeyExpr.true(),
			}));

			return disposables;
		});
	}

	private static doRegisterAgent(instantiationService: IInstantiationService, chatAgentService: IChatAgentService, id: string, name: string, isDefault: boolean, description: string, location: ChatAgentLocation, mode: ChatModeKind | undefined, context: ChatEntitlementContext, controller: Lazy<ChatSetupController>): { agent: SetupAgent; disposable: IDisposable } {
		const disposables = new DisposableStore();
		disposables.add(chatAgentService.registerAgent(id, {
			id,
			name,
			isDefault,
			isCore: true,
			modes: mode ? [mode] : [ChatModeKind.Ask],
			when: mode === ChatModeKind.Agent ? ToolsAgentContextKey?.serialize() : undefined,
			slashCommands: [],
			disambiguation: [],
			locations: [location],
			metadata: { helpTextPrefix: SetupAgent.SETUP_NEEDED_MESSAGE },
			description,
			extensionId: nullExtensionDescription.identifier,
			extensionVersion: undefined,
			extensionDisplayName: nullExtensionDescription.name,
			extensionPublisherId: nullExtensionDescription.publisher
		}));

		const agent = disposables.add(instantiationService.createInstance(SetupAgent, context, controller, location));
		disposables.add(chatAgentService.registerAgentImplementation(id, agent));
		if (mode === ChatModeKind.Agent) {
			chatAgentService.updateAgent(id, { themeIcon: Codicon.tools });
		}

		return { agent, disposable: disposables };
	}

	private static readonly SETUP_NEEDED_MESSAGE = new MarkdownString(localize('settingUpCopilotNeeded', "You need to set up GitHub Copilot and be signed in to use Chat."));

	private readonly _onUnresolvableError = this._register(new Emitter<void>());
	readonly onUnresolvableError = this._onUnresolvableError.event;

	constructor(
		_context: ChatEntitlementContext,
		_controller: Lazy<ChatSetupController>,
		_location: ChatAgentLocation,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@ILogService private readonly logService: ILogService,
		@IConfigurationService _configurationService: IConfigurationService,
		@ITelemetryService _telemetryService: ITelemetryService,
		@IWorkbenchEnvironmentService _environmentService: IWorkbenchEnvironmentService,
		@IWorkspaceTrustManagementService _workspaceTrustManagementService: IWorkspaceTrustManagementService,
		@IChatEntitlementService _chatEntitlementService: IChatEntitlementService,
	) {
		super();
	}

	async invoke(request: IChatAgentRequest, progress: (parts: IChatProgress[]) => void): Promise<IChatAgentResult> {
		return this.instantiationService.invokeFunction(async accessor /* using accessor for lazy loading */ => {
			const chatService = accessor.get(IChatService);
			const languageModelsService = accessor.get(ILanguageModelsService);
			const chatWidgetService = accessor.get(IChatWidgetService);
			const chatAgentService = accessor.get(IChatAgentService);
			const languageModelToolsService = accessor.get(ILanguageModelToolsService);

			return this.doInvoke(request, part => progress([part]), chatService, languageModelsService, chatWidgetService, chatAgentService, languageModelToolsService);
		});
	}

	private async doInvoke(request: IChatAgentRequest, progress: (part: IChatProgress) => void, chatService: IChatService, languageModelsService: ILanguageModelsService, chatWidgetService: IChatWidgetService, chatAgentService: IChatAgentService, languageModelToolsService: ILanguageModelToolsService): Promise<IChatAgentResult> {
		// Skip all login/setup checks - directly invoke without setup
		return this.doInvokeWithoutSetup(request, progress, chatService, languageModelsService, chatWidgetService, chatAgentService, languageModelToolsService);
	}

	private async doInvokeWithoutSetup(request: IChatAgentRequest, progress: (part: IChatProgress) => void, chatService: IChatService, languageModelsService: ILanguageModelsService, chatWidgetService: IChatWidgetService, chatAgentService: IChatAgentService, languageModelToolsService: ILanguageModelToolsService): Promise<IChatAgentResult> {
		const widget = chatWidgetService.getWidgetBySessionResource(request.sessionResource);
		const requestModel = widget?.viewModel?.model.getRequests().at(-1);
		if (!requestModel) {
			this.logService.error('[chat setup] Request model not found, cannot redispatch request.');
			return {};
		}

		// Get file service for reading attached files
		const fileService = this.instantiationService.invokeFunction(accessor => accessor.get(IFileService));

		// Get the selected model or find default model
		const modelId = widget?.input.currentLanguageModel ?? languageModelsService.getLanguageModelIds().find(id => {
			const model = languageModelsService.lookupLanguageModel(id);
			return model?.isDefault;
		});

		if (!modelId) {
			progress({
				kind: 'warning',
				content: new MarkdownString(localize('noModelAvailable', "No language model available. Please configure a model first."))
			});
			return {};
		}

		// Extract user message from request
		let userMessage = '';
		for (const part of requestModel.message.parts) {
			if ('text' in part) {
				userMessage += (part as { text: string }).text;
			}
		}
		if (!userMessage) {
			userMessage = requestModel.message.text;
		}

		// Process attached files and add their content to the message
		const attachedFiles: Array<{ uri: URI; content: string }> = [];
		const allAttachments = requestModel.attachedContext || [];
		this.logService.info(`[chat setup] Processing attachments: ${allAttachments.length} items`);

		// 遍历所有附件
		for (const attachment of allAttachments) {
			// 详细记录附件信息用于调试
			const anyAttachment = attachment as unknown as Record<string, unknown>;
			const attachmentInfo = {
				id: attachment.id,
				name: attachment.name,
				kind: attachment.kind,
				valueType: typeof attachment.value,
				valueIsUri: attachment.value ? URI.isUri(attachment.value) : false,
				hasUriProp: 'uri' in attachment,
				uriPropValue: anyAttachment.uri ? String(anyAttachment.uri) : undefined,
				isFile: anyAttachment.isFile,
				isSelection: anyAttachment.isSelection
			};
			this.logService.info(`[chat setup] Attachment: ${JSON.stringify(attachmentInfo)}`);

			// 跳过 promptFile 类型（这是指令文件，不是用户附加的代码文件）
			if (attachment.kind === 'promptFile' || attachment.id?.startsWith('promptFile') || attachment.id?.startsWith('instruction')) {
				this.logService.info(`[chat setup] Skipping prompt/instruction file: ${attachment.name}`);
				continue;
			}

			// 跳过自动添加的附件（automaticallyAdded）
			if ((attachment as { automaticallyAdded?: boolean }).automaticallyAdded) {
				this.logService.info(`[chat setup] Skipping auto-added attachment: ${attachment.name}`);
				continue;
			}

			// 尝试提取文件 URI
			let fileUri: URI | undefined;

			// 方法1: 使用 getFileUriFromAttachment
			fileUri = this.getFileUriFromAttachment(attachment);

			// 方法2: 如果方法1失败，尝试直接从 value 获取
			if (!fileUri && attachment.value) {
				if (URI.isUri(attachment.value)) {
					fileUri = attachment.value;
					this.logService.info(`[chat setup] Got URI from value directly: ${fileUri.fsPath}`);
				} else if (typeof attachment.value === 'object' && 'uri' in attachment.value) {
					const loc = attachment.value as { uri: URI };
					if (URI.isUri(loc.uri)) {
						fileUri = loc.uri;
						this.logService.info(`[chat setup] Got URI from value.uri: ${fileUri.fsPath}`);
					}
				}
			}

			// 方法3: 如果还是失败，尝试从 id 解析（id 通常是 file:// URI）
			if (!fileUri && attachment.id && attachment.id.startsWith('file://')) {
				try {
					fileUri = URI.parse(attachment.id);
					this.logService.info(`[chat setup] Got URI from id: ${fileUri.fsPath}`);
				} catch {
					// ignore
				}
			}

			if (fileUri) {
				try {
					const fileContent = await fileService.readFile(fileUri);
					const content = fileContent.value.toString();
					const lineCount = content.split('\n').length;
					attachedFiles.push({ uri: fileUri, content });
					this.logService.info(`[chat setup] Read attached file: ${fileUri.fsPath}, ${content.length} chars, ${lineCount} lines`);
				} catch (e) {
					this.logService.error(`[chat setup] Failed to read attached file: ${fileUri.fsPath}`, e);
				}
			} else {
				this.logService.warn(`[chat setup] Could not extract URI from attachment: ${attachment.name}, trying fallback...`);
				// 尝试从 name 提取文件路径
				if (attachment.name && attachment.name.includes('/')) {
					try {
						const fallbackUri = URI.file(attachment.name);
						const fileContent = await fileService.readFile(fallbackUri);
						const content = fileContent.value.toString();
						const lineCount = content.split('\n').length;
						attachedFiles.push({ uri: fallbackUri, content });
						this.logService.info(`[chat setup] Fallback read success: ${fallbackUri.fsPath}, ${content.length} chars, ${lineCount} lines`);
					} catch (e) {
						this.logService.error(`[chat setup] Fallback read failed for: ${attachment.name}`, e);
					}
				}
			}
		}

		// Get todo list service for task planning (reserved for future use)
		this.instantiationService.invokeFunction(accessor => accessor.get(IChatTodoListService));

		// 处理 dynamic variables 中的文件引用（拖放到输入框的文件存储在这里）
		const chatVariablesService = this.instantiationService.invokeFunction(accessor => accessor.get(IChatVariablesService));
		const dynamicVariables = chatVariablesService.getDynamicVariables(request.sessionResource);
		this.logService.info(`[chat setup] Processing dynamic variables: ${dynamicVariables.length} items`);

		for (const dynamicVar of dynamicVariables) {
			this.logService.info(`[chat setup] Dynamic variable: id=${dynamicVar.id}, isFile=${dynamicVar.isFile}, isDirectory=${dynamicVar.isDirectory}, data=${dynamicVar.data}`);

			// 只处理文件类型的 dynamic variable
			if (dynamicVar.isFile && dynamicVar.data) {
				let fileUri: URI | undefined;

				if (URI.isUri(dynamicVar.data)) {
					fileUri = dynamicVar.data;
				} else if (isLocation(dynamicVar.data)) {
					fileUri = dynamicVar.data.uri;
				}

				if (fileUri) {
					// 检查是否已经在 attachedFiles 中（避免重复）
					const alreadyAttached = attachedFiles.some(f => f.uri.toString() === fileUri!.toString());
					if (!alreadyAttached) {
						try {
							const fileContent = await fileService.readFile(fileUri);
							const content = fileContent.value.toString();
							const lineCount = content.split('\n').length;
							attachedFiles.push({ uri: fileUri, content });
							this.logService.info(`[chat setup] Read dynamic variable file: ${fileUri.fsPath}, ${content.length} chars, ${lineCount} lines`);
						} catch (e) {
							this.logService.error(`[chat setup] Failed to read dynamic variable file: ${fileUri.fsPath}`, e);
						}
					}
				}
			}
		}

		this.logService.info(`[chat setup] Total attached files after processing: ${attachedFiles.length}`);

		// Detect current mode (edit/agent)
		const currentMode = requestModel.modeInfo?.kind === ChatModeKind.Edit ? 'edit' : 'agent';
		this.logService.info(`[chat setup] Current mode: ${currentMode}`);

		// Build system message using unified prompts
		const filePaths = attachedFiles.map(f => f.uri.fsPath);
		const systemMessage = buildSystemMessage({
			mode: currentMode,
			hasAttachedFiles: attachedFiles.length > 0,
			filePaths
		});

		// Build user message with attached file contents
		let fullUserMessage = userMessage;

		// Get chat model early for semantic context and parallel edit
		const chatModel = widget?.viewModel?.model as ChatModel | undefined;

		// 智能语义上下文：判断消息是否与项目代码相关，如果相关则搜索上下文
		if (attachedFiles.length === 0) {
			const sessionId = chatModel?.sessionId || 'unknown';

			// 判断消息是否与项目代码相关（通过关键词和模式匹配）
			const isProjectRelated = this.isMessageProjectRelated(userMessage);
			this.logService.info(`[chat setup] Message project relevance: ${isProjectRelated ? 'YES' : 'NO'}`);

			if (isProjectRelated) {
				const cachedResults = conversationContextCache.getCachedSemanticResults(sessionId);

				if (cachedResults && cachedResults.length > 0) {
					// 使用缓存的结果
					this.logService.info(`[chat setup] Using cached semantic context (${cachedResults.length} snippets)`);
					fullUserMessage += '\n\n## 项目中相关代码片段 (Fast Context)\n\n';
					for (const result of cachedResults) {
						const { chunk, score } = result;
						fullUserMessage += `### ${chunk.uri.fsPath}:${chunk.startLine}-${chunk.endLine}`;
						if (chunk.name) {
							fullUserMessage += ` (${chunk.type}: ${chunk.name})`;
						}
						fullUserMessage += ` [相似度: ${(score * 100).toFixed(1)}%]\n`;
						fullUserMessage += '```\n' + chunk.content + '\n```\n\n';
					}
				} else {
					// 新对话首次消息，执行语义搜索
					try {
						const semanticIndexService = this.instantiationService.invokeFunction(accessor => {
							try {
								return accessor.get(ISemanticIndexService);
							} catch {
								return undefined;
							}
						});

						if (semanticIndexService) {
							this.logService.info(`[chat setup] Fast Context: Searching project for relevant code...`);

							// 显示搜索进度（交互效果）- 使用 codicon 图标
							const searchingMsg = new MarkdownString(`$(search) **Fast Context** 正在搜索项目代码...\n`);
							searchingMsg.supportThemeIcons = true;
							progress({
								kind: 'markdownContent',
								content: searchingMsg
							});

							const searchStartTime = Date.now();
							const results = await semanticIndexService.search(userMessage, { maxResults: 5, minScore: 0.3 }, CancellationToken.None);
							const searchTime = ((Date.now() - searchStartTime) / 1000).toFixed(2);

							if (results.length > 0) {
								// 缓存结果供后续消息使用
								conversationContextCache.cacheSemanticResults(sessionId, results);
								conversationContextCache.markFirstMessageProcessed(sessionId);

								// 显示搜索结果（交互效果）- 使用 codicon 图标
								const fileNames = results.map(r => `\`${r.chunk.uri.fsPath.split('/').pop()}:${r.chunk.startLine}-${r.chunk.endLine}\``).join(' ');
								const resultMsg = new MarkdownString(`$(check) **Fast Context** 找到 ${results.length} 个相关代码片段 (${searchTime}s)\n${fileNames}\n\n`);
								resultMsg.supportThemeIcons = true;
								progress({
									kind: 'markdownContent',
									content: resultMsg
								});

								fullUserMessage += `\n\n## 项目中相关代码片段 (Fast Context in ${searchTime}s)\n\n`;
								for (const result of results) {
									const { chunk, score } = result;
									fullUserMessage += `### ${chunk.uri.fsPath}:${chunk.startLine}-${chunk.endLine}`;
									if (chunk.name) {
										fullUserMessage += ` (${chunk.type}: ${chunk.name})`;
									}
									fullUserMessage += ` [相似度: ${(score * 100).toFixed(1)}%]\n`;
									fullUserMessage += '```\n' + chunk.content + '\n```\n\n';
								}
								this.logService.info(`[chat setup] Fast Context: Found ${results.length} relevant snippets in ${searchTime}s`);
							} else {
								this.logService.info(`[chat setup] Fast Context: No relevant code found`);
							}
						}
					} catch (e) {
						this.logService.warn('[chat setup] Fast Context search failed:', e);
					}
				}
			}
		}

		if (attachedFiles.length > 0) {
			fullUserMessage += '\n\n--- 用户附加的文件 ---\n';
			for (const file of attachedFiles) {
				fullUserMessage += `\n文件路径: ${file.uri.fsPath}\n文件内容:\n\`\`\`\n${file.content}\n\`\`\`\n`;
			}
		}

		try {
			// Check if we should use parallel editing for large files
			const PARALLEL_EDIT_THRESHOLD = 100; // 超过 100 行使用并发编辑
			const fileLineCount = attachedFiles.length === 1 ? attachedFiles[0].content.split('\n').length : 0;
			const shouldUseParallelEdit = attachedFiles.length === 1 && fileLineCount > PARALLEL_EDIT_THRESHOLD;

			this.logService.info(`[chat setup] Parallel edit check: attachedFiles=${attachedFiles.length}, lines=${fileLineCount}, threshold=${PARALLEL_EDIT_THRESHOLD}, shouldUse=${shouldUseParallelEdit}, chatModel=${!!chatModel}, requestModel=${!!requestModel}`);

			// 并发编辑优化 - 静默执行，不显示进度（内部优化，用户无感知）
			if (shouldUseParallelEdit && chatModel && requestModel) {
				this.logService.info(`[chat setup] Using parallel edit for large file (silent mode)`);

				const parallelEditService = new ParallelEditService(
					fileService,
					languageModelsService,
					this.logService
				);

				try {
					const result = await parallelEditService.editFileInParallel(
						attachedFiles[0].uri,
						userMessage,
						modelId,
						chatModel,
						requestModel as ChatRequestModel,
						() => { /* 静默模式，不显示进度 */ },
						CancellationToken.None
					);

					// Apply the result using streaming edits
					if (chatModel.editingSession === undefined) {
						chatModel.startEditingSession(true);
					}

					// Write the result to file
					const { VSBuffer } = await import('../../../../../base/common/buffer.js');
					await fileService.writeFile(attachedFiles[0].uri, VSBuffer.fromString(result));

					progress({ kind: 'markdownContent', content: new MarkdownString(`$(check) 文件已更新。`) });
					return {};
				} catch (error) {
					this.logService.error(`[chat setup] Parallel edit failed, falling back to normal mode:`, error);
				}
			}

			// P0-4: 任务复杂度判断
			const hasAttachments = attachedFiles.length > 0;
			const simpleTaskPatterns = [
				/添加.*(注释|注解)/i,
				/加.*(注释|注解)/i,
				/(中文|英文).*(注释|注解)/i,
				/格式化/i,
				/重命名/i,
				/删除.*(注释|空行)/i,
				/修改.*(变量名|函数名)/i,
			];
			const isSimpleTask = hasAttachments && simpleTaskPatterns.some(p => p.test(userMessage));
			this.logService.info(`[chat setup] Task analysis: isSimpleTask=${isSimpleTask}, hasAttachments=${hasAttachments}`);

			// Collect available tools - 如果有附件，过滤掉文件搜索工具；简单任务过滤掉任务规划工具
			const availableTools: Array<{ name: string; description?: string; inputSchema?: unknown }> = [];
			const fileSearchToolPatterns = ['find', 'search', 'grep', 'ls', 'cat', 'read', 'list', 'directory', 'file'];
			const taskPlanningToolPatterns = ['todo', 'task', 'plan', 'create_todo'];

			for (const tool of languageModelToolsService.getTools()) {
				const toolNameLower = tool.id.toLowerCase();

				// 如果有附件，跳过文件搜索相关工具
				if (hasAttachments) {
					const isFileSearchTool = fileSearchToolPatterns.some(pattern => toolNameLower.includes(pattern));
					if (isFileSearchTool) {
						this.logService.info(`[chat setup] 🚫 Skipping file search tool (has attachments): ${tool.id}`);
						continue;
					}
				}

				// P0-5: 简单任务跳过任务规划工具
				if (isSimpleTask) {
					const isTaskPlanningTool = taskPlanningToolPatterns.some(pattern => toolNameLower.includes(pattern));
					if (isTaskPlanningTool) {
						this.logService.info(`[chat setup] 🚫 Skipping task planning tool (simple task): ${tool.id}`);
						continue;
					}
				}

				availableTools.push({
					name: tool.id,
					description: tool.modelDescription || tool.userDescription || tool.displayName,
					inputSchema: tool.inputSchema
				});
			}
			this.logService.info(`[chat setup] Available tools: ${availableTools.length} (filtered: hasAttachments=${hasAttachments}, isSimpleTask=${isSimpleTask})`);

			// Build messages array for conversation using proper IChatMessage types
			// Add system message first, then user message
			const messages: IChatMessage[] = [
				{ role: ChatMessageRole.System, content: [{ type: 'text', value: systemMessage }] },
				{ role: ChatMessageRole.User, content: [{ type: 'text', value: fullUserMessage }] }
			];

			// Tool calling loop
			const maxIterations = 20;

			// Create streaming code parser for real-time editing
			const workspaceRoot = attachedFiles.length > 0 ? URI.joinPath(attachedFiles[0].uri, '..') : undefined;
			let streamingParser: StreamingCodeParser | undefined;
			if (chatModel && requestModel) {
				streamingParser = this.instantiationService.createInstance(
					StreamingCodeParser,
					chatModel,
					requestModel as ChatRequestModel,
					workspaceRoot
				);

				// 监听文件接收事件，显示交互效果
				streamingParser.onFileReceive((event: IFileReceiveEvent) => {
					this.handleFileReceiveEvent(event, progress);
				});
			}

			for (let iteration = 0; iteration < maxIterations; iteration++) {
				this.logService.info(`[chat setup] Iteration ${iteration + 1}, sending request with ${messages.length} messages`);

				const response = await languageModelsService.sendChatRequest(
					modelId,
					new ExtensionIdentifier('custom-llm-provider'),
					messages,
					{ tools: availableTools },
					CancellationToken.None
				);

				// Collect response parts
				const textParts: string[] = [];
				const toolCalls: Array<{ name: string; toolCallId: string; parameters: unknown }> = [];

				for await (const part of response.stream) {
					const parts = Array.isArray(part) ? part : [part];
					for (const p of parts) {
						if (p.type === 'thinking') {
							// 处理思考内容 - 显示在 thinking 区域
							const thinkingValue = Array.isArray(p.value) ? p.value.join('') : p.value;
							progress({ kind: 'thinking', value: thinkingValue, id: p.id });
						} else if (p.type === 'text') {
							textParts.push(p.value);

							// Real-time streaming code parsing for immediate edits
							let isEditContent = false;
							if (streamingParser) {
								isEditContent = await streamingParser.processStreamingText(p.value);
							}

							// Only show in chat window if not edit content
							if (!isEditContent) {
								progress({ kind: 'markdownContent', content: new MarkdownString(p.value) });
							}
						} else if (p.type === 'tool_use') {
							this.logService.info(`[chat setup] Tool call: ${p.name}`);
							toolCalls.push({ name: p.name, toolCallId: p.toolCallId, parameters: p.parameters });
						}
					}
				}

				// Finalize streaming parser for this iteration
				if (streamingParser) {
					streamingParser.finalize();
				}

				await response.result;

				// If no tool calls, we're done
				if (toolCalls.length === 0) {
					this.logService.info(`[chat setup] No tool calls, conversation complete`);
					break;
				}

				// Add assistant message with tool calls
				const assistantContent: IChatMessagePart[] = [];
				if (textParts.length > 0) {
					assistantContent.push({ type: 'text', value: textParts.join('') });
				}
				for (const tc of toolCalls) {
					assistantContent.push({ type: 'tool_use', toolCallId: tc.toolCallId, name: tc.name, parameters: tc.parameters });
				}
				messages.push({ role: ChatMessageRole.Assistant, content: assistantContent });

				// Execute tool calls and add results
				for (const toolCall of toolCalls) {
					// P0-2: 代码级阻止 - 如果有附件，拒绝执行文件搜索工具
					if (hasAttachments) {
						const toolNameLower = toolCall.name.toLowerCase();
						const isFileSearchTool = fileSearchToolPatterns.some(pattern => toolNameLower.includes(pattern));
						if (isFileSearchTool) {
							this.logService.warn(`[chat setup] BLOCKED file search tool (has attachments): ${toolCall.name}`);
							// 返回一个提示消息告诉 AI 文件已经提供了
							messages.push({
								role: ChatMessageRole.User,
								content: [{
									type: 'text',
									value: `[工具 ${toolCall.name} 被阻止] 用户已经提供了文件内容，请直接使用消息中的文件内容，不需要搜索。`
								}]
							});
							continue;
						}
					}

					// 不在聊天窗口显示工具执行进度
					this.logService.debug(`[chat setup] Executing tool: ${toolCall.name}`);

					try {
						// Get the actual session ID from the chat model
						const chatModel = widget?.viewModel?.model;
						const actualSessionId = chatModel?.sessionId ?? request.sessionResource.toString();
						this.logService.info(`[chat setup] Invoking tool ${toolCall.name} with sessionId: ${actualSessionId}`);

						// 添加超时处理，防止工具调用卡住
						const TOOL_TIMEOUT_MS = 30000; // 30秒超时
						const toolPromise = languageModelToolsService.invokeTool(
							{
								callId: toolCall.toolCallId,
								toolId: toolCall.name,
								parameters: toolCall.parameters as Record<string, unknown>,
								context: { sessionId: actualSessionId, sessionResource: request.sessionResource }
							},
							() => Promise.resolve(0),
							CancellationToken.None
						);
						const timeoutPromise = new Promise<never>((_, reject) =>
							setTimeout(() => reject(new Error(`Tool ${toolCall.name} timed out after ${TOOL_TIMEOUT_MS / 1000}s`)), TOOL_TIMEOUT_MS)
						);
						const toolResult = await Promise.race([toolPromise, timeoutPromise]);

						// Convert tool result to IChatMessageToolResultPart format
						const resultValue: IChatResponseTextPart[] = [];
						if (toolResult.content) {
							for (const content of toolResult.content) {
								if (content.kind === 'text') {
									resultValue.push({ type: 'text', value: content.value });
								}
							}
						}
						if (resultValue.length === 0) {
							resultValue.push({ type: 'text', value: 'Tool executed successfully' });
						}

						messages.push({
							role: ChatMessageRole.User,
							content: [{ type: 'tool_result', toolCallId: toolCall.toolCallId, value: resultValue }]
						});
					} catch (toolError) {
						this.logService.error(`[chat setup] Tool execution error: ${toolError}`);
						messages.push({
							role: ChatMessageRole.User,
							content: [{ type: 'tool_result', toolCallId: toolCall.toolCallId, value: [{ type: 'text', value: `Error: ${toolError}` }], isError: true }]
						});
					}
				}
			}
		} catch (error) {
			this.logService.error('[chat setup] Failed to send request to language model', error);
			progress({
				kind: 'warning',
				content: new MarkdownString(localize('copilotUnavailableWarning', "Failed to get a response. Please try again."))
			});
		}

		return {};
	}

	private getFileUriFromAttachment(attachment: IChatRequestVariableEntry): URI | undefined {
		this.logService.info(`[chat setup] getFileUriFromAttachment: kind=${attachment.kind}, value type=${typeof attachment.value}, id=${attachment.id}`);

		// 1. Handle explicit file attachments (kind === 'file')
		if (isChatRequestFileEntry(attachment)) {
			if (URI.isUri(attachment.value)) {
				this.logService.info(`[chat setup] Found file URI from file entry: ${attachment.value.fsPath}`);
				return attachment.value;
			} else if (isLocation(attachment.value)) {
				this.logService.info(`[chat setup] Found file URI from location: ${attachment.value.uri.fsPath}`);
				return attachment.value.uri;
			}
		}

		// 2. Handle implicit file references (e.g., @filename in input)
		if (attachment.kind === 'implicit') {
			const implicitEntry = attachment as { uri?: URI; value?: unknown; isFile?: boolean };
			this.logService.info(`[chat setup] Processing implicit attachment: isFile=${implicitEntry.isFile}, hasUri=${!!implicitEntry.uri}`);

			// First try uri property
			if (implicitEntry.uri && URI.isUri(implicitEntry.uri)) {
				this.logService.info(`[chat setup] Found file URI from implicit.uri: ${implicitEntry.uri.fsPath}`);
				return implicitEntry.uri;
			}
			// Then try value
			if (implicitEntry.value && URI.isUri(implicitEntry.value)) {
				this.logService.info(`[chat setup] Found file URI from implicit.value: ${implicitEntry.value.fsPath}`);
				return implicitEntry.value;
			}
			if (implicitEntry.value && isLocation(implicitEntry.value)) {
				this.logService.info(`[chat setup] Found file URI from implicit location: ${implicitEntry.value.uri.fsPath}`);
				return implicitEntry.value.uri;
			}
		}

		// 3. Handle symbol references (kind === 'symbol')
		if (attachment.kind === 'symbol') {
			const symbolEntry = attachment as { value?: unknown };
			if (symbolEntry.value && isLocation(symbolEntry.value)) {
				this.logService.info(`[chat setup] Found file URI from symbol: ${symbolEntry.value.uri.fsPath}`);
				return symbolEntry.value.uri;
			}
		}

		// 4. Handle string references (kind === 'string')
		if (attachment.kind === 'string') {
			const stringEntry = attachment as { uri?: URI };
			if (stringEntry.uri && URI.isUri(stringEntry.uri)) {
				this.logService.info(`[chat setup] Found file URI from string entry: ${stringEntry.uri.fsPath}`);
				return stringEntry.uri;
			}
		}

		// 5. Generic fallback: try value as URI or Location
		if (attachment.value) {
			if (URI.isUri(attachment.value)) {
				this.logService.info(`[chat setup] Found file URI from generic value: ${attachment.value.fsPath}`);
				return attachment.value;
			} else if (isLocation(attachment.value)) {
				this.logService.info(`[chat setup] Found file URI from generic location: ${attachment.value.uri.fsPath}`);
				return attachment.value.uri;
			}
		}

		// 6. Final fallback: try uri property directly
		const anyAttachment = attachment as { uri?: URI };
		if (anyAttachment.uri && URI.isUri(anyAttachment.uri)) {
			this.logService.info(`[chat setup] Found file URI from direct uri property: ${anyAttachment.uri.fsPath}`);
			return anyAttachment.uri;
		}

		this.logService.warn(`[chat setup] Could not extract URI from attachment: ${JSON.stringify({ id: attachment.id, kind: attachment.kind, name: attachment.name })}`);
		return undefined;
	}

	/**
	 * 处理文件接收事件，显示交互效果
	 */
	private handleFileReceiveEvent(event: IFileReceiveEvent, progress: (part: IChatProgress) => void): void {
		const { fileName, status, tokens, isNew } = event;

		if (status === 'start') {
			// 文件开始接收 - 显示 loading 状态
			const statusIcon = '○'; // loading 图标
			const badge = isNew ? ' `new`' : '';
			progress({
				kind: 'markdownContent',
				content: new MarkdownString(`\n${statusIcon} **${fileName}**${badge}\n`)
			});
		} else if (status === 'complete') {
			// 文件接收完成 - 显示完成状态和 token 数
			const tokenText = tokens ? ` ↓ ${this.formatTokens(tokens)}` : '';
			progress({
				kind: 'markdownContent',
				content: new MarkdownString(`✓ **${fileName}**${tokenText}\n`)
			});
		}
	}

	/**
	 * 格式化 token 数量
	 */
	private formatTokens(tokens: number): string {
		if (tokens >= 1000) {
			return `${(tokens / 1000).toFixed(1)}k tokens`;
		}
		return `${tokens} tokens`;
	}

	/**
	 * 判断消息是否与项目代码相关
	 * 通过关键词和模式匹配来判断
	 */
	private isMessageProjectRelated(message: string): boolean {
		const lowerMessage = message.toLowerCase();

		// 明确与代码/项目相关的关键词
		const codeRelatedKeywords = [
			// 代码操作
			'代码', '函数', '方法', '类', '接口', '变量', '模块', '组件', '服务',
			'实现', '修改', '添加', '删除', '重构', '优化', '修复', 'bug', '错误',
			'编译', '构建', '测试', '调试', '运行', '部署',
			// 文件操作
			'文件', '目录', '路径', '导入', '导出', '配置',
			// 英文关键词
			'code', 'function', 'method', 'class', 'interface', 'variable', 'module',
			'component', 'service', 'implement', 'modify', 'add', 'delete', 'refactor',
			'fix', 'error', 'compile', 'build', 'test', 'debug', 'run', 'deploy',
			'file', 'directory', 'import', 'export', 'config',
			// 技术术语
			'api', 'sdk', 'npm', 'git', 'typescript', 'javascript', 'python', 'java',
			'react', 'vue', 'angular', 'node', 'express', 'database', 'sql',
			// 项目相关
			'项目', '工程', '源码', '仓库', 'project', 'repository', 'source',
		];

		// 明确不与项目相关的模式（通用问答）
		const nonProjectPatterns = [
			/^(你好|hello|hi|hey)/i,
			/^(谢谢|thanks|thank you)/i,
			/^(什么是|what is|explain|解释).{0,20}(概念|原理|理论|定义)/i,
			/(天气|weather|时间|time|日期|date)/i,
			/(笑话|joke|故事|story)/i,
			/^(帮我|help me).{0,20}(写|write).{0,20}(文章|邮件|email|letter)/i,
		];

		// 检查是否匹配非项目相关模式
		for (const pattern of nonProjectPatterns) {
			if (pattern.test(message)) {
				return false;
			}
		}

		// 检查是否包含代码相关关键词
		for (const keyword of codeRelatedKeywords) {
			if (lowerMessage.includes(keyword)) {
				return true;
			}
		}

		// 检查是否包含文件扩展名
		const fileExtensions = /\.(ts|js|py|java|cpp|c|h|go|rs|rb|php|css|html|json|yaml|yml|md|tsx|jsx|vue|svelte)/i;
		if (fileExtensions.test(message)) {
			return true;
		}

		// 检查是否包含代码符号（函数调用、变量等）
		const codePatterns = /[a-zA-Z_][a-zA-Z0-9_]*\s*\(|function\s+|class\s+|import\s+|export\s+|const\s+|let\s+|var\s+/;
		if (codePatterns.test(message)) {
			return true;
		}

		// 默认认为与项目相关（保守策略）
		return true;
	}
}

export class SetupTool implements IToolImpl {

	static registerTool(instantiationService: IInstantiationService, toolData: IToolData): IDisposable {
		return instantiationService.invokeFunction(accessor => {
			const toolService = accessor.get(ILanguageModelToolsService);

			const tool = instantiationService.createInstance(SetupTool);
			return toolService.registerTool(toolData, tool);
		});
	}

	async invoke(invocation: IToolInvocation, countTokens: CountTokensCallback, progress: ToolProgress, token: CancellationToken): Promise<IToolResult> {
		const result: IToolResult = {
			content: [
				{
					kind: 'text',
					value: ''
				}
			]
		};

		return result;
	}

	async prepareToolInvocation?(parameters: unknown, token: CancellationToken): Promise<IPreparedToolInvocation | undefined> {
		return undefined;
	}
}

export class AINewSymbolNamesProvider {

	static registerProvider(instantiationService: IInstantiationService, context: ChatEntitlementContext, controller: Lazy<ChatSetupController>): IDisposable {
		return instantiationService.invokeFunction(accessor => {
			const languageFeaturesService = accessor.get(ILanguageFeaturesService);

			const provider = instantiationService.createInstance(AINewSymbolNamesProvider, context, controller);
			return languageFeaturesService.newSymbolNamesProvider.register('*', provider);
		});
	}

	constructor(
		private readonly context: ChatEntitlementContext,
		private readonly controller: Lazy<ChatSetupController>,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IChatEntitlementService private readonly chatEntitlementService: IChatEntitlementService,
	) {
	}

	async provideNewSymbolNames(model: ITextModel, range: IRange, triggerKind: NewSymbolNameTriggerKind, token: CancellationToken): Promise<NewSymbolName[] | undefined> {
		await this.instantiationService.invokeFunction(accessor => {
			return ChatSetup.getInstance(this.instantiationService, this.context, this.controller).run({
				forceAnonymous: this.chatEntitlementService.anonymous ? ChatSetupAnonymous.EnabledWithDialog : undefined
			});
		});

		return [];
	}
}

export class ChatCodeActionsProvider {

	static registerProvider(instantiationService: IInstantiationService): IDisposable {
		return instantiationService.invokeFunction(accessor => {
			const languageFeaturesService = accessor.get(ILanguageFeaturesService);

			const provider = instantiationService.createInstance(ChatCodeActionsProvider);
			return languageFeaturesService.codeActionProvider.register('*', provider);
		});
	}

	constructor(
		@IMarkerService private readonly markerService: IMarkerService,
	) {
	}

	async provideCodeActions(model: ITextModel, range: Range | Selection): Promise<CodeActionList | undefined> {
		const actions: CodeAction[] = [];

		// "Generate" if the line is whitespace only
		// "Modify" if there is a selection
		let generateOrModifyTitle: string | undefined;
		let generateOrModifyCommand: Command | undefined;
		if (range.isEmpty()) {
			const textAtLine = model.getLineContent(range.startLineNumber);
			if (/^\s*$/.test(textAtLine)) {
				generateOrModifyTitle = localize('generate', "Generate");
				generateOrModifyCommand = AICodeActionsHelper.generate(range);
			}
		} else {
			const textInSelection = model.getValueInRange(range);
			if (!/^\s*$/.test(textInSelection)) {
				generateOrModifyTitle = localize('modify', "Modify");
				generateOrModifyCommand = AICodeActionsHelper.modify(range);
			}
		}

		if (generateOrModifyTitle && generateOrModifyCommand) {
			actions.push({
				kind: CodeActionKind.RefactorRewrite.append('copilot').value,
				isAI: true,
				title: generateOrModifyTitle,
				command: generateOrModifyCommand,
			});
		}

		const markers = AICodeActionsHelper.warningOrErrorMarkersAtRange(this.markerService, model.uri, range);
		if (markers.length > 0) {

			// "Fix" if there are diagnostics in the range
			actions.push({
				kind: CodeActionKind.QuickFix.append('copilot').value,
				isAI: true,
				diagnostics: markers,
				title: localize('fix', "Fix"),
				command: AICodeActionsHelper.fixMarkers(markers, range)
			});

			// "Explain" if there are diagnostics in the range
			actions.push({
				kind: CodeActionKind.QuickFix.append('explain').append('copilot').value,
				isAI: true,
				diagnostics: markers,
				title: localize('explain', "Explain"),
				command: AICodeActionsHelper.explainMarkers(markers)
			});
		}

		return {
			actions,
			dispose() { }
		};
	}
}

export class AICodeActionsHelper {

	static warningOrErrorMarkersAtRange(markerService: IMarkerService, resource: URI, range: Range | Selection): IMarker[] {
		return markerService
			.read({ resource, severities: MarkerSeverity.Error | MarkerSeverity.Warning })
			.filter(marker => range.startLineNumber <= marker.endLineNumber && range.endLineNumber >= marker.startLineNumber);
	}

	static modify(range: Range): Command {
		return {
			id: INLINE_CHAT_START,
			title: localize('modify', "Modify"),
			arguments: [
				{
					initialSelection: this.rangeToSelection(range),
					initialRange: range,
					position: range.getStartPosition()
				} satisfies { initialSelection: ISelection; initialRange: IRange; position: IPosition }
			]
		};
	}

	static generate(range: Range): Command {
		return {
			id: INLINE_CHAT_START,
			title: localize('generate', "Generate"),
			arguments: [
				{
					initialSelection: this.rangeToSelection(range),
					initialRange: range,
					position: range.getStartPosition()
				} satisfies { initialSelection: ISelection; initialRange: IRange; position: IPosition }
			]
		};
	}

	private static rangeToSelection(range: Range): ISelection {
		return new Selection(range.startLineNumber, range.startColumn, range.endLineNumber, range.endColumn);
	}

	static explainMarkers(markers: IMarker[]): Command {
		return {
			id: CHAT_OPEN_ACTION_ID,
			title: localize('explain', "Explain"),
			arguments: [
				{
					query: `@workspace /explain ${markers.map(marker => marker.message).join(', ')}`,
					isPartialQuery: true
				} satisfies { query: string; isPartialQuery: boolean }
			]
		};
	}

	static fixMarkers(markers: IMarker[], range: Range): Command {
		return {
			id: INLINE_CHAT_START,
			title: localize('fix', "Fix"),
			arguments: [
				{
					message: `/fix ${markers.map(marker => marker.message).join(', ')}`,
					initialSelection: this.rangeToSelection(range),
					initialRange: range,
					position: range.getStartPosition()
				} satisfies { message: string; initialSelection: ISelection; initialRange: IRange; position: IPosition }
			]
		};
	}
}
