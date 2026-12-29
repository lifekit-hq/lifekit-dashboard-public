import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';
import {ButtonComponent, CardComponent, TagComponent} from '@lifekit-hq/ui';

import {type AskView} from '../fleet/fleet.model';
import {LinkedTextComponent} from './linked-text.component';

const DEFAULT_LEVEL = 3;

// One real question: the ask, its options with the recommended one marked, and the board when
// there is one. It is the body of the decision page, which the Now and Calls rows open. It is
// read-only: the call is answered on its board or where it was asked.
@Component({
  selector: 'lkd-ask-card',
  imports: [ButtonComponent, CardComponent, LinkedTextComponent, TagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <cmn-card>
      <article [attr.aria-label]="ask().title" class="flex flex-col gap-cmn-3">
        <header>
          @if (ask().meta) {
            <p class="text-cmn-xs text-text-secondary">{{ ask().meta }}</p>
          }
          <div
            [attr.aria-level]="level()"
            class="font-headline text-cmn-md font-semibold text-text-primary"
            role="heading"
          >
            <lkd-linked-text [text]="ask().question" />
          </div>
          @if (ask().title !== ask().question) {
            <p class="text-cmn-sm text-text-secondary">
              <lkd-linked-text [text]="ask().title" />
            </p>
          }
          @if (ask().reason; as why) {
            <p class="text-cmn-sm text-text-secondary" data-testid="ask-reason">
              <lkd-linked-text [text]="why" />
            </p>
          }
          @if (ask().emergency || ask().owed || ask().ageDays !== null) {
            <p class="mt-cmn-1 flex flex-wrap items-center gap-cmn-2">
              @if (ask().emergency) {
                <cmn-tag variant="error">Emergency</cmn-tag>
              }
              @if (ask().owed) {
                <cmn-tag variant="info">Needs your words</cmn-tag>
              }
              @if (ask().ageDays !== null) {
                <span class="text-cmn-xs text-text-secondary" data-testid="ask-age">{{
                  ageText()
                }}</span>
              }
            </p>
          }
        </header>

        <!-- The call in full, above the options. A long one scrolls inside its own box, so the
               options stay in reach on a phone. -->
        @if (ask().detail; as detail) {
          <div
            class="max-h-[40vh] overflow-y-auto text-cmn-sm text-text-primary"
            aria-label="The call in full"
            data-testid="ask-detail"
            role="region"
            tabindex="0"
          >
            <lkd-linked-text
              [text]="detail"
              class="block whitespace-pre-wrap [overflow-wrap:anywhere]"
            />
          </div>
        }
        @if (ask().link; as link) {
          <p class="text-cmn-sm" data-testid="ask-link">
            <a
              [href]="link"
              class="text-accent-default underline [overflow-wrap:anywhere] hover:no-underline"
              rel="noopener noreferrer"
              target="_blank"
              >{{ link }}</a
            >
          </p>
        }

        @if (ask().boardUrl; as board) {
          <div data-testid="board-row">
            <cmn-button
              [attr.title]="board"
              (clicked)="openBoard(board)"
              data-testid="open-board"
              icon="ExternalLink"
              iconPosition="suffix"
              variant="secondary"
            >
              Open board
            </cmn-button>
          </div>
        }

        @if (ask().options.length) {
          <ul
            class="flex list-disc flex-col gap-cmn-2 pl-cmn-4 text-text-secondary"
            aria-label="Options"
            data-testid="ask-options"
          >
            @for (option of ask().options; track option.label) {
              <li class="text-cmn-sm">
                <span class="mr-cmn-2 text-text-primary [overflow-wrap:anywhere]">{{
                  option.label
                }}</span>
                @if (option.recommended) {
                  <cmn-tag variant="neutral">Recommended</cmn-tag>
                }
              </li>
            }
          </ul>
        }
        <p class="text-cmn-sm text-text-secondary" data-testid="answer-elsewhere">
          This page does not send answers, so answer this call
          {{ ask().boardUrl ? 'on its board' : 'where it was asked' }}.
        </p>
      </article>
    </cmn-card>
  `,
})
export class AskCardComponent {
  public readonly ask = input.required<AskView>();
  /** The heading level the card sits at: 2 on a page with no section heading above it. */
  public readonly level = input<number>(DEFAULT_LEVEL);

  protected readonly ageText = computed(() => {
    const days = this.ask().ageDays;
    if (days === null) {
      return '';
    }
    const whole = Math.floor(days);
    return whole < 1 ? 'Raised today' : `Waiting ${whole} ${whole === 1 ? 'day' : 'days'}`;
  });

  protected openBoard(url: string): void {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
