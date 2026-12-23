/** Gọi API nền tảng: có hạn thời gian, lỗi đổi sang thông báo tiếng Việt, không lộ khoá. */

export type SourceErrorKind = 'auth' | 'quota' | 'not_found' | 'invalid_metric' | 'network' | 'other';

export class SourceError extends Error {
  constructor(message: string, readonly kind: SourceErrorKind) {
    super(message);
    this.name = 'SourceError';
  }
}

const TIMEOUT_MS = 15_000;

// Phòng xa: nền tảng có lỡ lặp lại token / khoá trong thông báo lỗi thì cũng che đi
export const redact = (text: string) =>
  text.replace(/EA[A-Za-z0-9]{20,}/g, '[token]').replace(/AIza[0-9A-Za-z_-]{20,}/g, '[khoá]').slice(0, 300);

export const fetchJson = async (url: URL, headers: Record<string, string>): Promise<{ status: number; body: unknown }> => {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new SourceError('Không kết nối được tới máy chủ của nền tảng (mất mạng hoặc quá thời gian chờ).', 'network');
  }
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
};

/** Chạy `fn` cho từng phần tử, tối đa `limit` việc cùng lúc, giữ đúng thứ tự kết quả. */
export const mapLimit = async <T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> => {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
};
