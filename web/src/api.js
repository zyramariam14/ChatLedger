// Sends JSON and turns a failure into a readable message
export async function api(url, method = 'GET', body) {
  const res = await fetch(url, method === 'GET' ? undefined
    : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? 'That did not work. Is the backend running?');
  return data;
}
