import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {
  AlertComponent,
  ButtonComponent,
  CardComponent,
  CmnDialogService,
  EmptyStateComponent,
  PageComponent,
  TagComponent,
} from '@lifekit-hq/ui';
import {finalize, forkJoin, type Subscription} from 'rxjs';

import {InviteSheetComponent, type InviteSheetData} from './invite-sheet.component';
import {COPIED_MS, copyLines, describe, type Outcome} from './outcome';
import {PEOPLE_RUNBOOK, type PeopleList, type Person, type Right} from './people.model';
import {PeopleService} from './people.service';

type Phase = 'loading' | 'ready' | 'not-enabled' | 'error';

// People: see who holds what, mail an invite again, and invite from a sheet the Invite action opens. The
// page only talks to the dashboard's /api/people proxy, which holds the service secret.
@Component({
  selector: 'lkd-people-page',
  imports: [
    AlertComponent,
    ButtonComponent,
    CardComponent,
    EmptyStateComponent,
    PageComponent,
    TagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <cmn-page [reload]="reload" [reloading]="reading()" kind="overview">
      @if (phase() === 'not-enabled') {
        <cmn-card>
          <div class="grid gap-cmn-2 p-cmn-4" role="status">
            <h2 class="font-headline text-cmn-md font-semibold text-text-primary">
              People service not enabled
            </h2>
            <p class="text-cmn-sm text-text-secondary">
              Inviting from here needs the People service switched on and joined to the dashboard.
              The steps are in {{ runbook }}.
            </p>
          </div>
        </cmn-card>
      } @else if (phase() === 'loading') {
        <p class="text-cmn-sm text-text-secondary" role="status">Loading people...</p>
      } @else if (phase() === 'error') {
        <cmn-alert variant="error" title="People are unavailable right now">
          The People service did not answer.
          <cmn-button (clicked)="load()" size="md" variant="secondary">Retry</cmn-button>
        </cmn-alert>
      } @else {
        <div class="grid gap-cmn-4 lg:max-w-2xl">
          <cmn-card>
            <section class="grid gap-cmn-1 py-cmn-2" aria-labelledby="people-list">
              <div class="flex items-center justify-between gap-cmn-3 px-cmn-4 py-cmn-2">
                <h2
                  id="people-list"
                  class="font-headline text-cmn-md font-semibold text-text-primary"
                >
                  People
                </h2>
                @if (list()?.people?.length) {
                  <cmn-button (clicked)="openInvite()" size="md">Invite</cmn-button>
                }
              </div>
              @for (note of notes(); track note) {
                <p class="px-cmn-4 text-cmn-xs text-text-secondary">{{ note }}</p>
              }
              @if (list(); as l) {
                @for (problem of l.drift; track problem) {
                  <p class="px-cmn-4 text-cmn-xs text-status-warning">{{ problem }}</p>
                }
                @if (l.people.length === 0) {
                  <cmn-empty-state
                    (action)="openInvite()"
                    actionLabel="Invite someone"
                    icon="Users"
                    message="Nobody here yet"
                    subMessage="Invite the first person and choose what they can open."
                    variant="bare"
                  />
                }
                <ul>
                  @for (person of l.people; track $index) {
                    <li
                      class="grid gap-cmn-2 border-t border-border-default px-cmn-4 py-cmn-3"
                      data-testid="person"
                    >
                      <div class="flex items-start justify-between gap-cmn-3">
                        <div class="min-w-0">
                          <p class="truncate font-medium text-text-primary">
                            {{ person.email ?? person.name ?? 'No email' }}
                          </p>
                          @if (person.email && person.name) {
                            <p class="truncate text-cmn-xs text-text-secondary">
                              {{ person.name }}
                            </p>
                          }
                        </div>
                        @if (person.email) {
                          <cmn-button
                            [disabled]="person.rights.length === 0 || resending() !== null"
                            [loading]="resending() === person.email"
                            (clicked)="resend(person)"
                            size="md"
                            variant="secondary"
                          >
                            Resend
                          </cmn-button>
                        }
                      </div>
                      <div class="flex flex-wrap gap-cmn-1">
                        @for (id of person.rights; track id) {
                          <cmn-tag variant="neutral">{{ rightName(id) }}</cmn-tag>
                        }
                        @if (person.rights.length === 0) {
                          <cmn-tag variant="neutral">No rights</cmn-tag>
                        }
                        @if (person.suspended) {
                          <cmn-tag variant="error">Suspended</cmn-tag>
                        }
                      </div>
                      @if (person.tailnet) {
                        <p class="text-cmn-xs text-text-secondary">Tailnet: {{ person.tailnet }}</p>
                      }
                      @for (problem of person.drift; track problem) {
                        <p class="text-cmn-xs text-status-warning">{{ problem }}</p>
                      }
                      @if (resent()[person.email ?? '']; as o) {
                        <div class="grid gap-cmn-2" data-testid="resend-result">
                          <p
                            [class]="o.ok ? 'text-text-secondary' : 'text-status-error'"
                            class="text-cmn-xs"
                            role="status"
                          >
                            {{ o.message }}
                          </p>
                          @if (o.output.length > 0) {
                            <pre
                              class="overflow-x-auto whitespace-pre-wrap break-words rounded-cmn-md border border-border-default bg-surface-bg p-cmn-3 font-mono text-cmn-xs text-text-primary"
                              >{{ o.output.join('\\n') }}</pre>
                            <div>
                              <cmn-button
                                (clicked)="copy(person.email ?? '', o.output)"
                                size="md"
                                variant="secondary"
                              >
                                {{ copied() === person.email ? 'Copied' : 'Copy' }}
                              </cmn-button>
                            </div>
                          }
                        </div>
                      }
                    </li>
                  }
                </ul>
              }
            </section>
          </cmn-card>
        </div>
      }
    </cmn-page>
  `,
})
export class PeoplePageComponent {
  private readonly service = inject(PeopleService);
  private readonly dialog = inject(CmnDialogService);
  private readonly destroyRef = inject(DestroyRef);
  private copiedTimer: ReturnType<typeof setTimeout> | undefined;
  private inflight: Subscription | undefined;

  protected readonly runbook = PEOPLE_RUNBOOK;
  protected readonly phase = signal<Phase>('loading');
  protected readonly rights = signal<Right[]>([]);
  protected readonly list = signal<PeopleList | null>(null);
  protected readonly reading = signal(false);

  protected readonly resending = signal<string | null>(null);
  protected readonly resent = signal<Record<string, Outcome>>({});
  protected readonly copied = signal<string | null>(null);

  protected readonly notes = computed(() => {
    const l = this.list();
    return l && l.tailnetConfigured ? l.tailnetNotes : [];
  });

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.copiedTimer));
    this.load();
  }

  protected rightName(id: string): string {
    return this.rights().find(r => r.id === id)?.name ?? id;
  }

  /** Pull to refresh: reads again, and a failed read leaves the page as it was. */
  protected readonly reload = (): Promise<void> => this.read();

  protected load(): void {
    this.phase.set('loading');
    void this.read();
  }

  /** Reads the rights and the list; a newer read drops an older one, so a stale reply never lands. */
  private read(): Promise<void> {
    this.inflight?.unsubscribe();
    this.reading.set(true);
    return new Promise<void>(resolve => {
      this.inflight = forkJoin([this.service.rights(), this.service.people()])
        .pipe(
          takeUntilDestroyed(this.destroyRef),
          finalize(() => {
            this.reading.set(false);
            resolve();
          })
        )
        .subscribe(([rights, people]) => {
          if (rights.kind === 'not-enabled' || people.kind === 'not-enabled') {
            this.phase.set('not-enabled');
          } else if (rights.kind === 'ok' && people.kind === 'ok') {
            this.rights.set(rights.data);
            this.list.set(people.data);
            this.phase.set('ready');
          } else if (this.phase() === 'loading') {
            this.phase.set('error');
          }
        });
    });
  }

  /** Reads the list again after a change, quietly: a failed read keeps the last one on screen. */
  private refreshList(): void {
    this.service
      .people()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(result => {
        if (result.kind === 'ok') {
          this.list.set(result.data);
        }
      });
  }

  protected openInvite(): void {
    const data: InviteSheetData = {rights: this.rights(), invited: () => this.refreshList()};
    this.dialog.open(InviteSheetComponent, {
      title: 'Invite',
      ariaLabel: 'Invite',
      size: 'md',
      data,
    });
  }

  protected resend(person: Person): void {
    if (!person.email) {
      return;
    }
    const email = person.email;
    this.resending.set(email);
    this.service
      .resend({email, rights: person.rights})
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(result => {
        this.resending.set(null);
        this.resent.update(all => ({
          ...all,
          [email]: describe(result, 'Invite sent again.'),
        }));
      });
  }

  protected copy(key: string, output: string[]): void {
    void copyLines(output).then(done => {
      // No clipboard (insecure origin, denied): the output stays on screen for a long-press.
      this.copied.set(done ? key : null);
      clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => this.copied.set(null), COPIED_MS);
    });
  }
}
