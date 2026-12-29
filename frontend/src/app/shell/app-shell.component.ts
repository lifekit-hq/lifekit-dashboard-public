import {
  ChangeDetectionStrategy,
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  inject,
} from '@angular/core';
import {Router, RouterOutlet} from '@angular/router';
import {AppUpdateService} from '@lifekit-hq/core/pwa';
import {
  ACCOUNT_SIGN_OUT_ID,
  APPEARANCE_PALETTE_ITEMS,
  AppLayoutComponent,
  CmnPullRefreshService,
  CmnShellService,
  CmnWhatsNewService,
  type CommandPaletteItem,
  GATEWAY_ACCOUNT,
  layoutAccountFor,
  type MenuItem,
  type NavItem,
  WHATS_NEW_MENU_ID,
  whatsNewMenuItem,
} from '@lifekit-hq/ui';

import {GateSessionSettled, SETTINGS_ROUTE} from '../account/gate';
import {FleetStore} from '../fleet/fleet.store';
import {NoteDialogService} from '../note/note-dialog.service';
import {PeopleAvailabilityService} from '../people/people-availability.service';

const DECISIONS_ROUTE = '/decisions';
const PEOPLE_ROUTE = '/people';

/** The phone's tabs; More is the fourth, added by the layout. */
export const NAV_ITEMS: NavItem[] = [
  {label: 'Now', icon: 'Activity', route: '/fleet'},
  {label: 'Calls', icon: 'Inbox', route: DECISIONS_ROUTE},
  {label: 'Pace', icon: 'TrendingUp', route: '/pace'},
];

/**
 * The sidebar adds People and Links, which on a phone are the More page's rows (the kit lists the
 * items that are not tabs). Settings is in neither: it is the account menu's first item on a wide screen and
 * the More page's account row on a phone.
 */
export const SIDEBAR_ITEMS: NavItem[] = [
  ...NAV_ITEMS,
  {label: 'Overview', icon: 'LayoutDashboard', route: '/overview'},
  {label: 'People', icon: 'Users', route: PEOPLE_ROUTE},
  {label: 'Links', icon: 'Link', route: '/links'},
];

/** The items to offer: People only once the People service answers (see `PeopleAvailabilityService`). */
export const offeredItems = (peopleAvailable: boolean): NavItem[] =>
  SIDEBAR_ITEMS.filter(item => peopleAvailable || item.route !== PEOPLE_ROUTE);

/** The phone's More tab: the account surface, which replaces the top bar's avatar there. */
export const MORE_ROUTE = '/more';

const NOTE_ACTION_ID = '_note';
const RELOAD_ACTION_ID = '_reload';

const pageItems = (peopleAvailable: boolean): CommandPaletteItem[] => [
  ...offeredItems(peopleAvailable).map((item): CommandPaletteItem => ({
    id: item.route,
    label: item.label,
    icon: item.icon as string,
    group: 'Pages',
  })),
  {id: SETTINGS_ROUTE, label: 'Settings', icon: 'Settings', group: 'Pages'},
];
const SIGN_OUT_PALETTE_ITEM: CommandPaletteItem = {
  id: ACCOUNT_SIGN_OUT_ID,
  label: 'Sign out',
  icon: 'LogOut',
  group: 'Actions',
};

/** The lifekit shell: a tab bar and a More page on a phone, a sidebar on a wide screen. */
@Component({
  selector: 'lkd-app-shell',
  imports: [AppLayoutComponent, RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <cmn-app-layout
      [navItems]="navItems()"
      [paletteItems]="paletteItems()"
      [account]="accountPending() ? undefined : layoutAccount()"
      [accountPending]="accountPending()"
      [tabRoutes]="tabRoutes"
      [moreRoute]="moreRoute"
      [versionLabel]="whatsNew.versionLabel"
      [versionDot]="whatsNew.hasUnread()"
      [phoneOverlay]="true"
      (navClick)="navigate($event)"
      (paletteAction)="onPaletteAction($event)"
      (versionClick)="whatsNew.open()"
      (avatarMenuSelect)="onAccountItem($event)"
      (signOut)="gateway.signOut()"
      brand="Lifekit"
    >
      <div cmnAppLayoutNotice>
        <lk-offline-banner />
        <lk-update-prompt
          [ready]="update.updateReady()"
          (lk-update-prompt-reload)="update.reload()"
        />
        <div class="min-w-0 px-cmn-4 pt-cmn-3">
          <lk-install-hint />
        </div>
      </div>
      <router-outlet />
    </cmn-app-layout>
  `,
})
export class AppShellComponent {
  private readonly router = inject(Router);
  private readonly note = inject(NoteDialogService);
  private readonly fleet = inject(FleetStore);
  private readonly shell = inject(CmnShellService);
  private readonly pullRefresh = inject(CmnPullRefreshService);
  private readonly people = inject(PeopleAvailabilityService);
  private readonly session = inject(GateSessionSettled);

  /**
   * The gate's account as the layout takes it (identity header, Settings, What's new, Sign out).
   * Built here rather than with the gateway's `extras`, which runs outside injection and so cannot
   * reach What's new's unread state. The More page and Settings read it from the layout.
   */
  public readonly layoutAccount = computed(() =>
    layoutAccountFor(this.gateway.user(), SETTINGS_ROUTE, [
      whatsNewMenuItem(this.whatsNew.hasUnread()),
    ])
  );
  /** The account's place holds a placeholder disc until the gate's session call answers. */
  public readonly accountPending = computed(() => !this.session.settled());
  public readonly tabRoutes = NAV_ITEMS.map(item => item.route);
  public readonly moreRoute = MORE_ROUTE;
  /** Sign out is offered in the palette only for a signed-in account. */
  public readonly paletteItems = computed((): CommandPaletteItem[] => [
    ...pageItems(this.people.available()),
    {id: NOTE_ACTION_ID, label: 'New note', icon: 'Plus', group: 'Actions'},
    // The pull is a touch gesture; this is the reload a keyboard or a screen reader reaches, on
    // the pages that registered one.
    ...(this.pullRefresh.available()
      ? [{id: RELOAD_ACTION_ID, label: 'Reload this page', icon: 'RefreshCw', group: 'Actions'}]
      : []),
    ...APPEARANCE_PALETTE_ITEMS,
    ...(this.gateway.user() ? [SIGN_OUT_PALETTE_ITEM] : []),
  ]);
  /** Calls carries the number of open calls, any day. */
  public readonly navItems = computed((): NavItem[] =>
    offeredItems(this.people.available()).map((item): NavItem =>
      item.route === DECISIONS_ROUTE ? {...item, badge: () => this.fleet.badge()} : item
    )
  );

  protected readonly update = inject(AppUpdateService);
  protected readonly gateway = inject(GATEWAY_ACCOUNT);
  protected readonly whatsNew = inject(CmnWhatsNewService);

  // On the phone tab bar the shell does the navigating (last screen, scroll, pop to root on a
  // re-tap); navigating here too would fight it. The sidebar leaves navigation to the app.
  public navigate(item: NavItem): void {
    if (this.shell.isPhone()) {
      return;
    }
    void this.router.navigateByUrl(item.route);
  }

  // The layout navigates to a page entry and applies the appearance entries itself; Sign out
  // reaches its `(signOut)`.
  public onPaletteAction(id: string): void {
    if (id === NOTE_ACTION_ID) {
      this.note.open();
    } else if (id === RELOAD_ACTION_ID) {
      void this.pullRefresh.refresh();
    }
  }

  // The layout navigates to Settings itself and raises `(signOut)` for Sign out, from this menu,
  // the palette, the More page and Settings alike; What's new is the app's.
  public onAccountItem(item: MenuItem): void {
    if (item.id === WHATS_NEW_MENU_ID) {
      this.whatsNew.open();
    }
  }
}
