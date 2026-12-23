// Only fixed URLs constructed by the adapters reach this transport. Never follow redirect responses.
export async function requestJson(fetcher, url, init, timeoutMs, maxBytes) {
  try {
    const res = await fetcher(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
    if (!res.ok || !res.body || Number(res.headers.get('content-length')) > maxBytes)
      throw new Error('Unexpected response');
    let length = 0;
    const parts = [];
    for await (const chunk of res.body) {
      length += chunk.byteLength;
      if (length > maxBytes) throw new Error('Response too large');
      parts.push(chunk);
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } catch {
    // Provider errors may contain request URLs, operator tokens, or wallet information.
    throw new Error('Provider response unavailable');
  }
}
