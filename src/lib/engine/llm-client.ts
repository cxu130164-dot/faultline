import { lookup } from "node:dns/promises";
import https from "node:https";
import { isIP } from "node:net";
import type { LookupAddress } from "node:dns";
import type { LlmConfig } from "./types";

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

const DEFAULT_LLM_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_LLM_MODEL = "gpt-4o-mini";
const MAX_LLM_RESPONSE_BYTES = 131_072; // 128 KB

/**
 * 判断单个 IPv4 / IPv6 地址是否属于禁止访问的环回、私网、链路本地、云元数据或保留地址段
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  const ipVersion = isIP(normalized);
  if (ipVersion === 4) {
    const parts = normalized.split(".").map((n) => Number(n));
    if (
      parts.length !== 4 ||
      parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
    ) {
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
    if (
      normalized.startsWith("fe8") ||
      normalized.startsWith("fe9") ||
      normalized.startsWith("fea") ||
      normalized.startsWith("feb")
    ) {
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
  const bareHost =
    host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (isIP(bareHost) !== 0) return null;

  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${cleanPath}`;
}

/**
 * 解析并校验主机名返回的所有 DNS 记录均为公网可路由 IP；
 * 该结果将直接绑定给底层 TLS socket 连接，消除校验与连接之间的 DNS 重绑定 TOCTOU（V2-01）。
 */
export async function resolvePinnedPublicAddresses(
  hostname: string,
  resolver: (
    host: string,
    opts: { all: true; verbatim: true }
  ) => Promise<LookupAddress[]> = lookup
): Promise<LookupAddress[] | null> {
  try {
    const records = await resolver(hostname, { all: true, verbatim: true });
    if (!records || records.length === 0) return null;
    if (records.some((rec) => isPrivateOrReservedIp(rec.address))) {
      return null;
    }
    return records;
  } catch {
    return null;
  }
}

/**
 * 构造绑定到已验证公网地址集合的自定义 socket lookup 回调，
 * 阻止底层网络栈发起二次 DNS 解析从而彻底封堵 DNS rebinding SSRF。
 */
export function createPinnedPublicLookup(
  pinnedRecords: LookupAddress[]
): (
  hostname: string,
  options: { all?: boolean; family?: number },
  callback: (
    err: NodeJS.ErrnoException | null,
    address: string | LookupAddress[],
    family?: number
  ) => void
) => void {
  const valid = pinnedRecords.filter((rec) => !isPrivateOrReservedIp(rec.address));
  return (_hostname, options, callback) => {
    if (valid.length === 0) {
      callback(
        Object.assign(new Error("SSRF_BLOCKED_IP"), { code: "EACCES" }),
        ""
      );
      return;
    }
    if (options && options.all) {
      callback(null, valid);
      return;
    }
    const preferred =
      options?.family === 4 || options?.family === 6
        ? valid.find((r) => r.family === options.family) ?? valid[0]
        : valid[0];
    callback(null, preferred.address, preferred.family);
  };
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
    const candidateUrl = override?.baseUrl?.trim() || DEFAULT_LLM_BASE_URL;
    const safeUrl = validateSafeLlmBaseUrl(candidateUrl);
    if (!safeUrl) return null;
    const model = (override?.model?.trim() || DEFAULT_LLM_MODEL).slice(0, 128);
    return { apiKey: requestApiKey, baseUrl: safeUrl, model };
  }

  const envApiKey = (process.env.FAULTLINE_LLM_API_KEY ?? "").trim();
  if (!envApiKey) return null;

  const envBaseUrl =
    (process.env.FAULTLINE_LLM_BASE_URL ?? "").trim() || DEFAULT_LLM_BASE_URL;
  const safeEnvUrl = validateSafeLlmBaseUrl(envBaseUrl);
  if (!safeEnvUrl) return null;

  const envModel = (process.env.FAULTLINE_LLM_MODEL ?? "").trim() || DEFAULT_LLM_MODEL;
  return { apiKey: envApiKey, baseUrl: safeEnvUrl, model: envModel };
}

/**
 * 使用绑定已验证公网 IP 的原生 HTTPS 连接发送 JSON POST（不跟随任何重定向、复核对端地址、限制响应体积）
 */
function postJsonPinnedHttps(params: {
  url: URL;
  pinnedRecords: LookupAddress[];
  apiKey: string;
  body: string;
  timeoutMs: number;
}): Promise<string | null> {
  const { url, pinnedRecords, apiKey, body, timeoutMs } = params;
  const pinnedLookup = createPinnedPublicLookup(pinnedRecords);
  const payloadBytes = Buffer.byteLength(body, "utf-8");

  return new Promise((resolve) => {
    let settled = false;
    const done = (val: string | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const req = https.request(
      {
        protocol: "https:",
        hostname: url.hostname,
        port: 443,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        agent: false,
        servername: url.hostname,
        rejectUnauthorized: true,
        lookup: pinnedLookup as never,
        headers: {
          Host: url.hostname,
          "Content-Type": "application/json",
          "Content-Length": String(payloadBytes),
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        // 禁止跟随任何 3xx 重定向，仅接受 2xx
        if (status < 200 || status >= 300) {
          res.resume();
          done(null);
          return;
        }
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        res.on("data", (chunk: Buffer) => {
          totalBytes += chunk.byteLength;
          if (totalBytes > MAX_LLM_RESPONSE_BYTES) {
            req.destroy();
            done(null);
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          done(Buffer.concat(chunks).toString("utf-8"));
        });
        res.on("error", () => done(null));
      }
    );

    req.on("socket", (socket) => {
      const verifyPeer = () => {
        const peer = socket.remoteAddress;
        if (!peer || isPrivateOrReservedIp(peer)) {
          req.destroy(new Error("SSRF_BLOCKED_PEER"));
          done(null);
        }
      };
      if (socket.remoteAddress) {
        verifyPeer();
      } else {
        socket.once("connect", verifyPeer);
      }
    });

    req.on("timeout", () => {
      req.destroy(new Error("LLM_REQUEST_TIMEOUT"));
      done(null);
    });
    req.on("error", () => done(null));

    req.write(body);
    req.end();
  });
}

/**
 * 调用 OpenAI 兼容 Chat Completions 接口（兼容 OpenAI / OpenRouter / DeepSeek / MaaS 等）
 * - DNS 解析结果直接绑定给原生 TLS socket（杜绝 DNS rebinding TOCTOU）
 * - socket 连接建立时二次复核 remoteAddress 绝非私网/环回/云元数据地址
 * - 严格保留原始 hostname 的 TLS SNI 证书校验且禁止任何 3xx 重定向
 * - 内置超时保护，失败自动返回 null 无缝降级为确定性内核
 */
export async function callOptionalLlm(
  messages: ChatMessage[],
  override?: LlmConfig,
  temperature = 0.35,
  options?: { timeoutMs?: number; maxTokens?: number }
): Promise<string | null> {
  const cfg = resolveLlmConfig(override);
  if (!cfg) return null;

  let endpoint: URL;
  try {
    endpoint = new URL(`${cfg.baseUrl}/chat/completions`);
  } catch {
    return null;
  }

  const pinnedRecords = await resolvePinnedPublicAddresses(endpoint.hostname);
  if (!pinnedRecords) return null;

  const timeoutMs = options?.timeoutMs ?? 12_000;
  const maxTokens = options?.maxTokens ?? 320;
  const body = JSON.stringify({
    model: cfg.model,
    temperature,
    max_tokens: maxTokens,
    messages,
  });

  const rawText = await postJsonPinnedHttps({
    url: endpoint,
    pinnedRecords,
    apiKey: cfg.apiKey,
    body,
    timeoutMs,
  });
  if (!rawText) return null;

  try {
    const data = JSON.parse(rawText) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content?.trim();
    return content && content.length > 0 ? content : null;
  } catch {
    return null;
  }
}
