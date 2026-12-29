import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {
  CmnWhatsNewService,
  type MenuItem,
  MorePageComponent as KitMorePageComponent,
  WHATS_NEW_MENU_ID,
} from '@lifekit-hq/ui';

import {PeopleAvailabilityService} from '../people/people-availability.service';
import {NAV_ITEMS, offeredItems} from './app-shell.component';

/**
 * The phone's More tab: the account (identity, Settings, Sign out) and the version, both read from
 * the enclosing layout. The sidebar never lists it; on a wide screen the same items are in the
 * avatar menu.
 */
@Component({
  selector: 'lkd-more-page',
  imports: [KitMorePageComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <cmn-more-page
      [items]="navItems()"
      [tabRoutes]="tabRoutes"
      [versionLabel]="whatsNew.versionLabel"
      (itemSelect)="select($event)"
    />
  `,
})
export class MorePageComponent {
  private readonly people = inject(PeopleAvailabilityService);

  protected readonly navItems = computed(() => offeredItems(this.people.available()));
  protected readonly tabRoutes = NAV_ITEMS.map(item => item.route);
  protected readonly whatsNew = inject(CmnWhatsNewService);

  /** Settings is a link the kit follows itself, and Sign out reaches the layout; What's new is the app's. */
  protected select(item: MenuItem): void {
    if (item.id === WHATS_NEW_MENU_ID) {
      this.whatsNew.open();
    }
  }
}
