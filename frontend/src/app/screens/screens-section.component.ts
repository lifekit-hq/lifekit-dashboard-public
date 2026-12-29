import {NgOptimizedImage} from '@angular/common';
import {ChangeDetectionStrategy, Component, computed, inject, signal} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {ButtonComponent, CardComponent} from '@lifekit-hq/ui';

import {
  imageUrl,
  metaLine,
  prRef,
  type ScreenChange,
  type ScreenImage,
  screenLabel,
} from './screens.model';
import {type ScreensLoad, ScreensService} from './screens.service';

const SCREENS_PREVIEW = 2;
const MS = 1000;

const STATUS_WORD: Record<ScreenImage['status'], string> = {
  changed: 'changed',
  added: 'new screen',
  removed: 'removed',
};

interface Pane {
  label: 'Before' | 'After';
  src: string | null;
  alt: string;
}

interface ScreenView {
  /** The baseline's own name, for test ids. */
  key: string;
  name: string;
  status: string;
  phone: boolean;
  panes: Pane[];
}

interface ItemView {
  item: ScreenChange;
  key: string;
  ref: string;
  meta: string;
  screens: ScreenView[];
  hidden: number;
}

function viewOf(item: ScreenChange, s: ScreenImage): ScreenView {
  const label = screenLabel(s.name);
  const src = (file: string | null) => (file ? imageUrl(item.id, file) : null);
  return {
    key: s.name,
    name: label,
    status: STATUS_WORD[s.status],
    phone: s.name.includes('phone'),
    panes: [
      {label: 'Before', src: src(s.before), alt: `${label} before`},
      {label: 'After', src: src(s.after), alt: `${label} after`},
    ],
  };
}

// The screen-change pull feed (docs/SCREEN-CHANGES.md): one card per open pull request that changes
// a screen baseline, with each changed screen before and after. It is read when the owner looks:
// no push, no badge, no count anywhere else. With nothing to look at the section is not there; a
// failed read says so in one line and never reads as "nothing".
@Component({
  selector: 'lkd-screens',
  imports: [ButtonComponent, CardComponent, NgOptimizedImage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (items().length || unavailable()) {
      <section id="fleet-screens" aria-label="Screen changes" class="flex flex-col gap-cmn-3">
        <h2 class="font-headline text-cmn-sm font-semibold text-text-secondary">Screen changes</h2>
        @if (unavailable()) {
          <p
            class="text-cmn-sm text-text-secondary"
            data-testid="screens-unavailable"
            role="status"
          >
            Screen changes unavailable right now.
          </p>
        }
        <ul class="flex flex-col gap-cmn-3">
          @for (view of items(); track view.key) {
            <li [attr.data-testid]="'screen-change-' + view.item.id">
              <cmn-card>
                <article [attr.aria-label]="view.ref" class="flex flex-col gap-cmn-3">
                  <header class="flex flex-col gap-cmn-1">
                    <h3 class="min-w-0 break-words text-cmn-sm font-semibold text-text-primary">
                      @if (view.item.url; as url) {
                        <a
                          [href]="url"
                          class="hover:underline"
                          rel="noopener noreferrer"
                          target="_blank"
                          >{{ view.ref }}</a
                        >
                      } @else {
                        {{ view.ref }}
                      }
                      {{ ' '
                      }}<span class="font-normal text-text-secondary">· {{ view.item.title }}</span>
                    </h3>
                    <p class="text-cmn-xs text-text-secondary">{{ view.meta }}</p>
                  </header>

                  <ul class="flex flex-col gap-cmn-3">
                    @for (screen of view.screens; track screen.key) {
                      <li
                        [attr.data-testid]="'screen-' + screen.key"
                        class="flex flex-col gap-cmn-2"
                      >
                        <p class="flex items-baseline justify-between gap-cmn-3 text-cmn-xs">
                          <span class="min-w-0 break-words text-text-primary">{{
                            screen.name
                          }}</span>
                          <span class="shrink-0 text-text-secondary">{{ screen.status }}</span>
                        </p>
                        <div class="grid grid-cols-2 gap-cmn-2">
                          @for (pane of screen.panes; track pane.label) {
                            <figure class="m-0 flex min-w-0 flex-col gap-cmn-1">
                              <figcaption class="text-cmn-xs text-text-secondary">
                                {{ pane.label }}
                              </figcaption>
                              @if (pane.src; as src) {
                                <a [href]="src" rel="noopener noreferrer" target="_blank">
                                  <img
                                    [alt]="pane.alt"
                                    [height]="screen.phone ? 844 : 800"
                                    [ngSrc]="src"
                                    [width]="screen.phone ? 390 : 1280"
                                    class="h-auto w-full rounded-cmn-sm border border-border-default bg-surface-raised"
                                  />
                                </a>
                              } @else {
                                <p
                                  [class]="screen.phone ? 'aspect-[390/844]' : 'aspect-[1280/800]'"
                                  class="flex items-center justify-center rounded-cmn-sm border border-dashed border-border-default text-cmn-xs text-text-secondary"
                                >
                                  {{ pane.label === 'Before' ? 'Not there before' : 'Removed' }}
                                </p>
                              }
                            </figure>
                          }
                        </div>
                      </li>
                    }
                  </ul>
                  @if (view.hidden > 0) {
                    <cmn-button
                      [attr.data-testid]="'show-all-' + view.item.id"
                      (clicked)="expand(view.key)"
                      variant="secondary"
                    >
                      Show all {{ view.screens.length + view.hidden }} screens
                    </cmn-button>
                  }
                </article>
              </cmn-card>
            </li>
          }
        </ul>
      </section>
    }
  `,
})
export class ScreensSectionComponent {
  private readonly service = inject(ScreensService);
  private readonly load = toSignal<ScreensLoad, ScreensLoad>(this.service.poll(), {
    initialValue: {kind: 'loading'},
  });
  private readonly expanded = signal<ReadonlySet<string>>(new Set());

  /** A failed read, with nothing good to show instead. */
  protected readonly unavailable = computed(() => {
    const load = this.load();
    return (
      load.kind === 'error' || (load.kind === 'ok' && load.failed && !load.payload.items.length)
    );
  });

  protected readonly items = computed((): ItemView[] => {
    const load = this.load();
    if (load.kind !== 'ok') {
      return [];
    }
    const now = Date.now() / MS;
    const open = this.expanded();
    return load.payload.items.map(item => {
      const key = ScreensService.key(item);
      const all = item.screens.map((s): ScreenView => viewOf(item, s));
      const shown = open.has(key) ? all : all.slice(0, SCREENS_PREVIEW);
      return {
        item,
        key,
        ref: prRef(item),
        meta: metaLine(item, now),
        screens: shown,
        hidden: all.length - shown.length,
      };
    });
  });

  protected expand(key: string): void {
    this.expanded.update(set => new Set(set).add(key));
  }
}
