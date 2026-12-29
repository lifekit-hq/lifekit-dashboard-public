import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';

import {linkSegments} from '../fleet/fleet.model';

// A call's words with every http(s) address in them as a link: the full address, wrapped rather
// than cut, opening in a new tab.
@Component({
  selector: 'lkd-linked-text',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Block bodies hug their braces: whitespace there would show as a space before the
  // punctuation that follows an address.
  // prettier-ignore
  template: '@for (part of parts(); track $index) {@if (part.href; as href) {<a [href]="href" class="text-accent-default underline [overflow-wrap:anywhere] hover:no-underline" rel="noopener noreferrer" target="_blank">{{ part.text }}</a>} @else {{{ part.text }}}}',
})
export class LinkedTextComponent {
  public readonly text = input<string | null | undefined>('');
  protected readonly parts = computed(() => linkSegments(this.text()));
}
