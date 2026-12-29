import type {PushSubscriptionService} from '@lifekit-hq/core/pwa';

import {fetchPublicKey, post} from './push-api';

/**
 * Re-sends a push subscription the browser already holds (an upsert), so a lost or restored server
 * store heals on the next load instead of silently going without pushes. It never prompts and
 * never subscribes: no granted permission, no subscription, a subscription made for a rotated VAPID
 * key, push off on the server or a failed call all do nothing.
 */
export async function resyncPushSubscription(push: PushSubscriptionService): Promise<void> {
  try {
    if (!push.isSupported() || push.permission() !== 'granted') {
      return;
    }
    const key = await fetchPublicKey();
    if (!key) {
      return;
    }
    const matches = await push.matchesKey(key);
    const sub = push.subscription();
    if (sub && matches) {
      await post('/api/push/subscribe', sub.toJSON());
    }
  } catch {
    // Silent by design: the Settings switch is where push state is shown and changed.
  }
}
