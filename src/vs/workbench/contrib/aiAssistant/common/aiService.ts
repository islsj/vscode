/*---------------------------------------------------------------------------------------------
 *  AI Code Editor - AI Service Interface
 *  AI服务接口定义
 *
 *  本文件定义了AI服务的核心接口和数据类型：
 *  1. IAIService - AI服务的主接口，提供聊天、内联编辑、代码补全功能
 *  2. 各种请求/响应数据结构
 *
 *  这是AI功能的核心抽象层，具体实现可以对接不同的AI后端（如OpenAI、Claude等）
 *--------------------------------------------------------------------------------------------*/

import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { Event } from '../../../../base/common/event.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';

/**
 * AI服务的依赖注入标识符
 * 使用VS Code的依赖注入系统，通过此标识符获取AI服务实例
 */
export const IAIService = createDecorator<IAIService>('aiService');

/**
 * 聊天消息接口
 * 表示对话中的单条消息
 */
export interface ChatMessage {
	/** 消息唯一标识符 */
	id: string;
	/** 消息角色：user=用户发送，assistant=AI回复 */
	role: 'user' | 'assistant';
	/** 消息文本内容 */
	content: string;
	/** 消息时间戳 */
	timestamp: Date;
	/** 附件列表（可选） */
	attachments?: Attachment[];
}

/**
 * 附件接口
 * 用户可以在聊天中附加文件、代码片段等上下文
 */
export interface Attachment {
	/** 附件类型：文件/文件夹/代码/图片/终端输出 */
	type: 'file' | 'folder' | 'code' | 'image' | 'terminal';
	/** 文件或文件夹路径（可选） */
	path?: string;
	/** 内容文本（可选） */
	content?: string;
	/** MIME类型，用于图片等二进制文件（可选） */
	mimeType?: string;
}

/**
 * 聊天请求接口
 * 发送给AI服务的聊天请求
 */
export interface ChatRequest {
	/** 用户输入的消息 */
	message: string;
	/** 模式：ask=问答模式，code=代码生成模式 */
	mode: 'ask' | 'code';
	/** 附件列表（可选） */
	attachments?: Attachment[];
	/** 会话ID，用于维持对话上下文（可选） */
	conversationId?: string;
}

/**
 * 聊天响应接口
 * AI服务返回的响应，支持流式输出
 */
export interface ChatResponse {
	/** 响应唯一标识符 */
	id: string;
	/** AI回复的文本内容 */
	content: string;
	/** 工具调用列表，AI可能需要执行某些操作（可选） */
	toolCalls?: ToolCall[];
	/** 是否已完成响应 */
	done: boolean;
}

/**
 * 工具调用接口
 * AI可以调用各种工具来完成任务（如读取文件、执行命令等）
 */
export interface ToolCall {
	/** 工具调用唯一标识符 */
	id: string;
	/** 工具名称（如readFile、runCommand等） */
	name: string;
	/** 工具参数 */
	arguments: Record<string, unknown>;
	/** 执行状态：pending=等待/running=执行中/completed=完成/error=错误 */
	status: 'pending' | 'running' | 'completed' | 'error';
	/** 执行结果（可选） */
	result?: unknown;
}

/**
 * 内联编辑请求接口
 * 用于Cmd+K内联编辑功能
 */
export interface InlineEditRequest {
	/** 选中的代码 */
	selectedCode: string;
	/** 用户的编辑指令 */
	instruction: string;
	/** 文件路径 */
	filePath: string;
	/** 选中代码的起始行号 */
	startLine: number;
	/** 选中代码的结束行号 */
	endLine: number;
}

/**
 * 内联编辑结果接口
 * 包含原代码、新代码和差异信息
 */
export interface InlineEditResult {
	/** 原始代码 */
	originalCode: string;
	/** AI生成的新代码 */
	newCode: string;
	/** 差异行列表，用于显示代码变更 */
	diff: DiffLine[];
}

/**
 * 差异行接口
 * 表示代码差异的单行
 */
export interface DiffLine {
	/** 行类型：add=新增/remove=删除/context=上下文（未变） */
	type: 'add' | 'remove' | 'context';
	/** 行内容 */
	content: string;
	/** 行号 */
	lineNumber: number;
}

/**
 * 代码补全请求接口
 * 用于Tab键代码补全功能
 */
export interface CompletionRequest {
	/** 光标前的代码 */
	prefix: string;
	/** 光标后的代码 */
	suffix: string;
	/** 文件路径 */
	filePath: string;
	/** 编程语言 */
	language: string;
	/** 光标位置 */
	position: { line: number; character: number };
}

/**
 * 代码补全结果接口
 */
export interface CompletionResult {
	/** 补全的文本 */
	text: string;
	/** 补全文本应用的范围 */
	range: { start: { line: number; character: number }; end: { line: number; character: number } };
}

/**
 * AI服务主接口
 * 定义了AI助手的所有核心功能
 */
export interface IAIService {
	/** 服务品牌标识，用于依赖注入系统 */
	readonly _serviceBrand: undefined;

	/**
	 * 发送聊天请求
	 * 返回异步迭代器，支持流式响应
	 * @param request 聊天请求
	 * @param token 取消令牌
	 */
	chat(request: ChatRequest, token: CancellationToken): AsyncIterable<ChatResponse>;

	/**
	 * 取消正在进行的聊天
	 * @param conversationId 会话ID
	 */
	cancelChat(conversationId: string): void;

	/**
	 * 执行内联编辑
	 * @param request 内联编辑请求
	 * @param token 取消令牌
	 */
	inlineEdit(request: InlineEditRequest, token: CancellationToken): Promise<InlineEditResult>;

	/**
	 * 获取代码补全建议
	 * @param request 补全请求
	 * @param token 取消令牌
	 * @returns 补全结果，如果没有建议则返回null
	 */
	getCompletion(request: CompletionRequest, token: CancellationToken): Promise<CompletionResult | null>;

	/**
	 * 接收到AI消息时触发的事件
	 * 用于监听流式响应
	 */
	readonly onDidReceiveMessage: Event<ChatResponse>;
}
