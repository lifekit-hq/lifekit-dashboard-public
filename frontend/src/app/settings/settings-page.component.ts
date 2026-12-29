import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {APP_SEEDS} from '@lifekit-hq/tokens/engine';
import {
  AppearanceSettingsComponent,
  type AppLayoutAccount,
  GATEWAY_ACCOUNT,
  SettingsPageComponent as KitSettingsPageComponent,
  type SettingsPageHidden,
  SettingsSectionComponent,
} from '@lifekit-hq/ui';

import {PushToggleComponent} from '../push/push-toggle.component';

/** No gate session (local dev, a lapsed cookie): the Account block then says "Not signed in". */
const NO_ACCOUNT: Pick<AppLayoutAccount, 'name' | 'email'> = {};
/** Without a session there is nothing to end, so the Session block is left out. */
const NO_SESSION: SettingsPageHidden = {session: 'There is no gate session to sign out of.'};
// The library's settings frame: Account (the gate's identity, read-only), then the app's own
// Appearance (applies at once and follows the account; the Design control is the library's) and
// Notifications (this device's push opt-in), then About (the version and What's new) and Session
// (Sign out, which reaches the layout's `(signOut)`).
@Component({
  selector: 'lkd-settings-page',
  imports: [
    AppearanceSettingsComponent,
    KitSettingsPageComponent,
    PushToggleComponent,
    SettingsSectionComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- eslint-disable-next-line lifekit/page-root -- cmn-settings-page is the library's ready-made settings page, rooted on cmn-page itself; the rule's list of page roots does not name it yet -->
    <cmn-settings-page
      [account]="account()"
      [hide]="hidden()"
      accountCaption="Signed in through the Lifekit gate"
      appName="Lifekit"
    >
      <cmn-settings-section heading="Appearance">
        <cmn-appearance-settings [appSeed]="appSeed" />
      </cmn-settings-section>

      <cmn-settings-section heading="Notifications" caption="On this device">
        <lkd-push-toggle />
      </cmn-settings-section>
    </cmn-settings-page>
  `,
})
export class SettingsPageComponent {
  private readonly gateway = inject(GATEWAY_ACCOUNT);

  protected readonly account = computed(() => this.gateway.user() ?? NO_ACCOUNT);
  protected readonly hidden = computed((): SettingsPageHidden =>
    this.gateway.user() ? {} : NO_SESSION
  );
  protected readonly appSeed = APP_SEEDS.lk.seed;
}
