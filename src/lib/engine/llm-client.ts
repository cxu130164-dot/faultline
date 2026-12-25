import type { LlmConfig } from "./types";

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * 解析有效的 LLM 运行配置：优先采用请求透传的 BYOK，其次读取服务端环境变量。
 * 若均未配置则返回 null，由调用方无缝回落至 100% 确定性本地引擎。
 */
export function resolveLlmConfig(override?: LlmConfig): Required<LlmConfig> | null {
  const apiKey = (override?.apiKey ?? process.env.FAULTLINE_LLM_API_KEY ?? "").trim();
  if (!apiKey) return null;
  const baseUrl = (
    override?.baseUrl ||
    process.env.FAULTLINE_LLM_BASE_URL ||
    "https://api.openai.com/v1"
  )
    .trim()
    .replace(/\/+$/, "");
  const model = (
    override?.model ||
    process.env.FAULTLINE_LLM_MODEL ||
    "gpt-4o-mini"
  ).trim();
  return { apiKey, baseUrl, model };
}

/**
 * 调用 OpenAI 兼容 Chat Completions 接口（兼容 OpenAI / OpenRouter / DeepSeek / Gemini OpenAI-compat）
 * 内置 12 秒超时保护，失败自动返回 null 以便无缝降级为确定性内核，保障评委体验永不崩溃。
 */
export async function callOptionalLlm(
  messages: ChatMessage[],
  override?: LlmConfig,
  temperature = 0.35
): Promise<string | null> {
  const cfg = resolveLlmConfig(override);
  if (!cfg) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature,
        max_tokens: 320,
        messages,
      }),
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content?.trim();
    return content && content.length > 0 ? content : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
