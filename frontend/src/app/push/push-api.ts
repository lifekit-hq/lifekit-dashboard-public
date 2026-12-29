// The page's half of the push contract: the backend owns the VAPID key (GET /api/push/key, 404
// when push is off) and the subscription store (POST /api/push/subscribe, /api/push/unsubscribe);
// PushSubscriptionService owns the browser subscription and public/push-sw.js shows the pushes.

export async function post(path: string, body: unknown): Promise<void> {
  const resp = await fetch(path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    throw new Error(`${path} answered ${resp.status}`);
  }
}

/** The server's VAPID public key, or undefined when push is off. Rejects when there is no backend. */
export async function fetchPublicKey(): Promise<string | undefined> {
  const resp = await fetch('/api/push/key', {cache: 'no-store'});
  const {publicKey} = resp.ok ? ((await resp.json()) as {publicKey?: string}) : {};
  return publicKey || undefined;
}
