/**
 * API 请求体流式字节上限与 JSON 嵌套深度防护工具（V2-04）
 * 严格按 UTF-8 实际字节流式累计，一旦超限立即 cancel 流并返回 413，
 * 避免超大请求在检查前完整缓冲占满内存。
 */

export type ReadJsonBodyResult<T> =
  | { ok: true; data: T; byteLength: number }
  | { ok: false; status: 400 | 413; error: string };

export async function readJsonBodyWithByteLimit<T>(
  request: Request,
  maxBytes: number
): Promise<ReadJsonBodyResult<T>> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: `Request payload exceeds ${maxBytes} bytes.`,
      };
    }
  }

  let rawUtf8: string;
  let byteLength = 0;

  try {
    if (request.body && typeof request.body.getReader === "function") {
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = [];
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          byteLength += value.byteLength;
          if (byteLength > maxBytes) {
            await reader.cancel().catch(() => {});
            return {
              ok: false,
              status: 413,
              error: `Request payload exceeds ${maxBytes} bytes.`,
            };
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      const merged = new Uint8Array(byteLength);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      rawUtf8 = new TextDecoder("utf-8", { fatal: false }).decode(merged);
    } else {
      const buf = new Uint8Array(await request.arrayBuffer());
      byteLength = buf.byteLength;
      if (byteLength > maxBytes) {
        return {
          ok: false,
          status: 413,
          error: `Request payload exceeds ${maxBytes} bytes.`,
        };
      }
      rawUtf8 = new TextDecoder("utf-8", { fatal: false }).decode(buf);
    }
  } catch {
    return {
      ok: false,
      status: 400,
      error: "Unable to read request body.",
    };
  }

  try {
    const parsed = JSON.parse(rawUtf8) as T;
    return { ok: true, data: parsed, byteLength };
  } catch {
    return {
      ok: false,
      status: 400,
      error: "Invalid JSON request body.",
    };
  }
}

export function exceedsJsonNestingDepth(
  value: unknown,
  maxDepth: number,
  currentDepth = 0
): boolean {
  if (currentDepth > maxDepth) return true;
  if (Array.isArray(value)) {
    return value.some((item) =>
      exceedsJsonNestingDepth(item, maxDepth, currentDepth + 1)
    );
  }
  if (value && typeof value === "object") {
    return Object.values(value).some((v) =>
      exceedsJsonNestingDepth(v, maxDepth, currentDepth + 1)
    );
  }
  return false;
}
