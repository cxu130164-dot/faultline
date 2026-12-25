import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { LlmConfig } from "./types";

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

const DEFAULT_LLM_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_LLM_MODEL = "gpt-4o-mini";

/**
 * 判断单个 IPv4 / IPv6 地址是否属于禁止访问的环回、私网、链路本地、云元数据或保留地址段
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  const ipVersion = isIP(normalized);
  if (ipVersion === 4) {
    const parts = normalized.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (ipVersion === 6) {
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) {
      return true; // fe80::/10 link-local
    }
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) {
      return true; // fc00::/7 unique local
    }
    if (normalized.startsWith("ff")) {
      return true; // ff00::/8 multicast
    }
    // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 或 ::ffff:7f00:1)
    if (normalized.startsWith("::ffff:")) {
      const tail = normalized.slice("::ffff:".length);
      if (isIP(tail) === 4) {
        return isPrivateOrReservedIp(tail);
      }
      return true;
    }
    return false;
  }
  return true;
}

/**
 * 同步校验 LLM Base URL 安全性（防止 SSRF 与协议滥用）：
 * - 仅允许标准 HTTPS（端口为空或 443）
 * - 禁止携带内嵌账密、禁止查询串与片段
 * - 禁止 localhost、.local、.internal、.localhost 以及任何直接 IP 字面量
 */
export function validateSafeLlmBaseUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== "443") return null;
  if (parsed.search || parsed.hash) return null;

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || !host.includes(".")) return null;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".arpa") ||
    host.endsWith(".home") ||
    host.endsWith(".lan")
  ) {
    return null;
  }

  // 拒绝直接 IPv4 / IPv6 字面量（包含方括号包裹的 IPv6）
  const bareHost = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (isIP(bareHost) !== 0) return null;

  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${cleanPath}`;
}

async function isPublicRoutableHostname(hostname: string): Promise<boolean> {
  try {
    const records = await lookup(hostname, { all: true, verbatim: true });
    if (!records || records.length === 0) return false;
    return records.every((rec) => !isPrivateOrReservedIp(rec.address));
  } catch {
    return false;
  }
}

/**
 * 解析有效的 LLM 运行配置（严格隔离请求 BYOK 与服务端环境凭证）：
 * 1. 若请求传入了 BYOK `override.apiKey`：仅使用请求提供的 Key，且对请求 `baseUrl` 做严格 HTTPS/SSRF 校验；
 *    若 `baseUrl` 不合规直接返回 null，绝不发起出站请求。
 * 2. 若请求未传入 `override.apiKey`：仅使用服务端环境变量 `FAULTLINE_LLM_API_KEY`，
 *    并强制绑定服务端固定 `FAULTLINE_LLM_BASE_URL`（彻底忽略请求传入的 `override.baseUrl`），
 *    防止攻击者通过伪造 `baseUrl` 窃取服务端环境密钥或触发 SSRF。
 */
export function resolveLlmConfig(override?: LlmConfig): Required<LlmConfig> | null {
  const requestApiKey = (override?.apiKey ?? "").trim();

  if (requestApiKey) {
    const candidateUrl = (override?.baseUrl?.trim() || DEFAULT_LLM_BASE_URL);
    const safeUrl = validateSafeLlmBaseUrl(candidateUrl);
    if (!safeUrl) return null;
    const model = (override?.model?.trim() || DEFAULT_LLM_MODEL).slice(0, 128);
    return { apiKey: requestApiKey, baseUrl: safeUrl, model };
  }

  const envApiKey = (process.env.FAULTLINE_LLM_API_KEY ?? "").trim();
  if (!envApiKey) return null;

  const envBaseUrl = (process.env.FAULTLINE_LLM_BASE_URL ?? "").trim() || DEFAULT_LLM_BASE_URL;
  const safeEnvUrl = validateSafeLlmBaseUrl(envBaseUrl);
  if (!safeEnvUrl) return null;

  const envModel = (process.env.FAULTLINE_LLM_MODEL ?? "").trim() || DEFAULT_LLM_MODEL;
  return { apiKey: envApiKey, baseUrl: safeEnvUrl, model: envModel };
}

/**
 * 调用 OpenAI 兼容 Chat Completions 接口（兼容 OpenAI / OpenRouter / DeepSeek / Gemini OpenAI-compat）
 * - 出站前复核 DNS 解析结果，拦截指向环回/私网/云元数据 IP 的 DNS 重绑定与 SSRF
 * - 禁用 HTTP 重定向（redirect: "error"），防止通过 302 跳转绕过主机校验
 * - 内置 12 秒超时保护，失败自动返回 null 无缝降级为确定性内核
 */
export async function callOptionalLlm(
  messages: ChatMessage[],
  override?: LlmConfig,
  temperature = 0.35
): Promise<string | null> {
  const cfg = resolveLlmConfig(override);
  if (!cfg) return null;

  let hostname: string;
  try {
    hostname = new URL(cfg.baseUrl).hostname;
  } catch {
    return null;
  }

  const isPublic = await isPublicRoutableHostname(hostname);
  if (!isPublic) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      redirect: "error",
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
