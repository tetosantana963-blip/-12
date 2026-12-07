export interface ApiRetryStatus {
  attempt: number;
  maxAttempts: number;
  waitSeconds: number;
  message: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchApiJson<T>(
  url: string,
  init: RequestInit,
  options?: {
    maxRetries?: number;
    onRetry?: (status: ApiRetryStatus) => void;
  }
): Promise<T> {
  const maxRetries = options?.maxRetries ?? 2;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(url, init);
    const rawText = await res.text();

    type ErrorShape = { error?: string; retryAfterSeconds?: number };
    let parsed: (T & ErrorShape) | null = null;
    try {
      parsed = (rawText ? JSON.parse(rawText) : {}) as T & ErrorShape;
    } catch {
      parsed = null;
    }

    if (res.ok && parsed !== null) {
      return parsed;
    }

    const isRetryable = res.status === 429 || res.status === 503 || res.status === 502 || res.status === 504;
    if (isRetryable && attempt < maxRetries) {
      const headerRetry = Number(res.headers.get('Retry-After') || '0');
      const bodyRetry = Number(parsed?.retryAfterSeconds || 0);
      const rawSeconds = bodyRetry || headerRetry || (attempt + 1) * 4;
      const waitSeconds = Math.min(Math.max(rawSeconds, 2), 12);

      options?.onRetry?.({
        attempt: attempt + 1,
        maxAttempts: maxRetries,
        waitSeconds,
        message: `تم رصد ضغط مؤقت على خادم الذكاء الاصطناعي، جارٍ إعادة المحاولة تلقائياً خلال ${waitSeconds} ثوانٍ...`,
      });

      await sleep(waitSeconds * 1000);
      continue;
    }

    if (parsed?.error) {
      throw new Error(parsed.error);
    }

    if (res.status === 429) {
      throw new Error('تم بلوغ الحد الأقصى للطلبات مؤقتاً، يرجى المحاولة بعد لحظات.');
    }

    throw new Error(`تعذر إتمام الطلب من الخادم (رمز الحالة ${res.status}).`);
  }

  throw new Error('تعذر إتمام الطلب بعد عدة محاولات، يرجى المحاولة بعد لحظات.');
}
