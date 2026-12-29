import {type Routes} from '@angular/router';
import {type PageChromeData} from '@lifekit-hq/ui';

import {AppShellComponent} from './shell/app-shell.component';

// What each page declares for the shell's top bar (title, back target, actions); the pages render
// no header or back link of their own.
const chrome = (data: PageChromeData): PageChromeData => data;

export const APP_ROUTES: Routes = [
  {
    path: '',
    component: AppShellComponent,
    children: [
      {path: '', pathMatch: 'full', redirectTo: 'fleet'},
      {
        path: 'fleet',
        title: 'Now',
        data: chrome({title: 'Now', actions: [{id: 'note', label: 'Note', icon: 'Plus'}]}),
        loadComponent: () => import('./fleet/fleet-page.component').then(m => m.FleetPageComponent),
      },
      {
        path: 'overview',
        title: 'Overview',
        data: chrome({title: 'Overview'}),
        loadComponent: () =>
          import('./overview/overview-page.component').then(m => m.OverviewPageComponent),
      },
      {
        path: 'pace',
        title: 'Pace',
        data: chrome({title: 'Pace'}),
        loadComponent: () =>
          import('./health/health-page.component').then(m => m.HealthPageComponent),
      },
      // The old Fleet health bookmark.
      {path: 'fleet/health', redirectTo: 'pace'},
      {
        path: 'decisions',
        title: 'Calls',
        data: chrome({title: 'Calls'}),
        loadComponent: () =>
          import('./decisions/decisions-page.component').then(m => m.DecisionsPageComponent),
      },
      // A decision is (home, id); /decisions/:id is the legacy single-home summary's.
      {
        path: 'decisions/:home/:id',
        title: 'Call',
        data: chrome({title: 'Call', parent: '/decisions'}),
        loadComponent: () =>
          import('./decisions/decision-page.component').then(m => m.DecisionPageComponent),
      },
      {
        path: 'decisions/:id',
        title: 'Call',
        data: chrome({title: 'Call', parent: '/decisions'}),
        loadComponent: () =>
          import('./decisions/decision-page.component').then(m => m.DecisionPageComponent),
      },
      {
        path: 'links',
        title: 'Links',
        data: chrome({title: 'Links'}),
        loadComponent: () => import('./links/links-page.component').then(m => m.LinksPageComponent),
      },
      {
        path: 'people',
        title: 'People',
        data: chrome({title: 'People'}),
        loadComponent: () =>
          import('./people/people-page.component').then(m => m.PeoplePageComponent),
      },
      // Runway retired into Pace: the allowance card sits at the top of that page.
      {path: 'runway', redirectTo: 'pace'},
      {
        path: 'more',
        title: 'More',
        data: chrome({title: 'More'}),
        loadComponent: () => import('./shell/more-page.component').then(m => m.MorePageComponent),
      },
      {
        path: 'settings',
        title: 'Settings',
        data: chrome({title: 'Settings', parent: '/fleet'}),
        loadComponent: () =>
          import('./settings/settings-page.component').then(m => m.SettingsPageComponent),
      },
      // Old bookmarks and push taps (/inbox, /#fleet) still land on a page.
      {path: '**', redirectTo: 'fleet'},
    ],
  },
];
