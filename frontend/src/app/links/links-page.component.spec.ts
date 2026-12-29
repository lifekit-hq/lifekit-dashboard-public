import {provideZonelessChangeDetection} from '@angular/core';
import {TestBed} from '@angular/core/testing';

import {LINK_GROUPS} from './links';
import {LinksPageComponent} from './links-page.component';

describe('LinksPageComponent', () => {
  it('lists every group as a named region of new-tab links', async () => {
    TestBed.configureTestingModule({providers: [provideZonelessChangeDetection()]});
    const view = TestBed.createComponent(LinksPageComponent);
    await view.whenStable();
    const root = view.nativeElement as HTMLElement;

    const regions = Array.from(root.querySelectorAll('section[aria-labelledby]'));
    expect(regions.map(r => r.querySelector('h2')?.textContent?.trim())).toEqual(
      LINK_GROUPS.map(g => g.title)
    );
    const links = Array.from(root.querySelectorAll('a'));
    expect(links.map(a => a.getAttribute('href'))).toEqual(
      LINK_GROUPS.flatMap(g => g.links.map(l => l.href))
    );
    for (const a of links) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    }
    // The dashboard does not link to the page you are on (blocked), the other apps stay (allowed).
    const apps = LINK_GROUPS.find(g => g.title === 'Apps')?.links.map(l => l.label);
    expect(apps).not.toContain('LifeKit dashboard');
    expect(apps).toContain('Basket');
    expect(LINK_GROUPS.flatMap(g => g.links.map(l => l.href))).not.toContain(
      'https://dashboard-host.example.ts.net:18790'
    );
    // The title is the shell's (route data), never repeated in the page.
    expect(root.querySelector('h1')).toBeNull();
  });
});
