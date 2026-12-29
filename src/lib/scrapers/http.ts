export const DEFAULT_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "cs-CZ,cs;q=0.9,en-US;q=0.8,en;q=0.7,de;q=0.6",
  "Cache-Control": "no-cache",
};

export async function fetchText(
  url: string,
  timeoutMs = 9500,
  extraHeaders?: Record<string, string>
): Promise<string> {
  const response = await fetch(url, {
    headers: {
      ...DEFAULT_HEADERS,
      ...extraHeaders,
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }

  return response.text();
}

export async function fetchJson<T>(
  url: string,
  timeoutMs = 9500,
  extraHeaders?: Record<string, string>
): Promise<T> {
  const response = await fetch(url, {
    headers: {
      ...DEFAULT_HEADERS,
      Accept: "application/json, text/plain, */*",
      ...extraHeaders,
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }

  return (await response.json()) as T;
}

export function cleanWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
