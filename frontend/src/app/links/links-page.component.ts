import {ChangeDetectionStrategy, Component} from '@angular/core';
import {CardComponent, PageComponent} from '@lifekit-hq/ui';

import {type Link, LINK_GROUPS} from './links';

// Every link is on the same tailnet host, so the port + path is what tells them apart at a glance.
export function shortTarget(link: Link): string {
  const url = new URL(link.href);
  return `${url.port ? `:${url.port}` : url.host}${url.pathname.replace(/\/$/, '')}`;
}

@Component({
  selector: 'lkd-links-page',
  imports: [CardComponent, PageComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <cmn-page kind="overview">
      <div class="grid gap-cmn-4 md:grid-cols-2">
        @for (group of groups; track group.title) {
          <cmn-card padding="sm">
            <section [attr.aria-labelledby]="'links-' + $index">
              <h2
                [id]="'links-' + $index"
                class="px-cmn-3 pb-cmn-2 font-headline text-cmn-sm font-semibold text-text-secondary"
              >
                {{ group.title }}
              </h2>
              <ul>
                @for (link of group.links; track link.href) {
                  <li>
                    <a
                      [href]="link.href"
                      class="flex items-baseline justify-between gap-cmn-3 rounded-cmn-md px-cmn-3 py-cmn-2 hover:bg-surface-raised"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span class="font-medium text-text-primary">
                        {{ link.label }}
                        @if (link.note) {
                          <span class="ml-cmn-2 text-cmn-xs text-text-secondary">{{
                            link.note
                          }}</span>
                        }
                      </span>
                      <span class="truncate font-mono text-cmn-xs text-text-secondary">{{
                        target(link)
                      }}</span>
                    </a>
                  </li>
                }
              </ul>
            </section>
          </cmn-card>
        }
      </div>
    </cmn-page>
  `,
})
export class LinksPageComponent {
  protected readonly groups = LINK_GROUPS;
  protected readonly target = shortTarget;
}
