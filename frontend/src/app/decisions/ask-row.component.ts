import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';
import {RouterLink} from '@angular/router';
import {IconComponent, ListItemRowComponent, TagComponent} from '@lifekit-hq/ui';

import {askRoute, askVerb, type AskView, askWaited} from '../fleet/fleet.model';

// One call as one row: its verb, the question and how long it has waited. The row reads the
// question's label (no web addresses or report paths; the card links them). The row is a link to
// the call's own page (/decisions/<home>/<id>), where the options and the board live.
@Component({
  selector: 'lkd-ask-row',
  imports: [IconComponent, ListItemRowComponent, RouterLink, TagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a
      [routerLink]="link()"
      class="block outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-default"
      data-testid="ask-row"
    >
      <cmn-list-item-row [label]="ask().label" [sublabel]="ask().meta">
        <cmn-tag [variant]="verb().variant" avatar class="shrink-0" data-testid="ask-verb">{{
          verb().label
        }}</cmn-tag>
        @if (waited()) {
          <span amount class="shrink-0 text-cmn-xs text-text-secondary" data-testid="ask-waited">{{
            waited()
          }}</span>
        }
        <cmn-icon actions aria-hidden="true" name="ChevronRight" size="sm" />
      </cmn-list-item-row>
    </a>
  `,
})
export class AskRowComponent {
  public readonly ask = input.required<AskView>();

  protected readonly link = computed(() => askRoute(this.ask()));
  protected readonly verb = computed(() => askVerb(this.ask()));
  protected readonly waited = computed(() => askWaited(this.ask().ageDays));
}
