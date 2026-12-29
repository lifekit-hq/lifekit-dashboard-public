import {ChangeDetectionStrategy, Component, computed, inject, signal} from '@angular/core';
import {PushSubscriptionService} from '@lifekit-hq/core/pwa';
import {SettingRowComponent, ToggleComponent} from '@lifekit-hq/ui';

import {fetchPublicKey, post} from './push-api';

// `unavailable`: no Push API (iOS Safari before the app is installed), no service worker, or push
// off on the server. `null` while the state is being read.
type PushState = 'off' | 'on' | 'denied' | 'unavailable';

// The notification switch, one setting row of Settings > Notifications. Where push cannot work
// the row says so and the switch stays off.
@Component({
  selector: 'lkd-push-toggle',
  imports: [SettingRowComponent, ToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <cmn-setting-row [description]="description()" label="Fleet alerts">
      <div class="flex items-center justify-end gap-cmn-2">
        @if (failed()) {
          <span class="text-cmn-xs text-text-secondary" role="alert">
            Couldn't change notifications.
          </span>
        }
        <cmn-toggle
          [checked]="state() === 'on'"
          [disabled]="
            busy() || state() === null || state() === 'denied' || state() === 'unavailable'
          "
          (toggled)="toggle()"
          label="Fleet alerts"
        />
      </div>
    </cmn-setting-row>
  `,
})
export class PushToggleComponent {
  private readonly push = inject(PushSubscriptionService);
  private key: string | null = null;
  protected readonly state = signal<PushState | null>(null);
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);
  protected readonly description = computed(() => {
    switch (this.state()) {
      case 'denied':
        return 'Notifications blocked in settings. Allow them for this site in the browser to turn this on.';
      case 'unavailable':
        return 'Not available here: push is off, or this browser cannot receive it until the app is installed.';
      default:
        return 'When a decision needs you, a task is blocked or lands, or the fleet goes idle.';
    }
  });

  constructor() {
    if (this.push.isSupported()) {
      void this.load();
    } else {
      this.state.set('unavailable');
    }
  }

  protected async toggle(): Promise<void> {
    const key = this.key;
    if (!key) {
      return;
    }
    this.busy.set(true);
    this.failed.set(false);
    try {
      this.state.set(await (this.state() === 'on' ? this.disable() : this.enable(key)));
    } catch {
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  // The state on load. A subscription made for a rotated VAPID key is dropped and shows as off.
  // Re-sending a live one to the server is resyncPushSubscription's, once per app load.
  private async load(): Promise<void> {
    try {
      const publicKey = await fetchPublicKey();
      if (!publicKey) {
        this.state.set('unavailable');
        return;
      }
      this.key = publicKey;
      this.state.set(await this.current(publicKey));
    } catch {
      // No backend or no push: the row says it is unavailable.
      this.state.set('unavailable');
    }
  }

  private async current(key: string): Promise<PushState> {
    if (this.push.permission() === 'denied') {
      return 'denied';
    }
    const matches = await this.push.matchesKey(key);
    const sub = this.push.subscription();
    if (!sub) {
      return 'off';
    }
    if (!matches) {
      await this.push.unsubscribe();
      return 'off';
    }
    return 'on';
  }

  // Runs from a user gesture (iOS asks for permission only then).
  private async enable(key: string): Promise<PushState> {
    let subscription: PushSubscriptionJSON;
    try {
      subscription = await this.push.subscribe(key);
    } catch (error) {
      // Refusing the permission prompt is an answer, not a failure.
      const permission = this.push.permission();
      if (permission === 'denied' || permission === 'default') {
        return permission === 'denied' ? 'denied' : 'off';
      }
      throw error;
    }
    await post('/api/push/subscribe', subscription);
    return 'on';
  }

  private async disable(): Promise<PushState> {
    const sub = this.push.subscription();
    if (sub) {
      await post('/api/push/unsubscribe', {endpoint: sub.endpoint});
      await this.push.unsubscribe();
    }
    return 'off';
  }
}
