import {ChangeDetectionStrategy, Component, input} from '@angular/core';
import {DisclosureRowComponent} from '@lifekit-hq/ui';

import {type PipelineView} from './pipeline.model';

// The Queues group: the queue system as a whole, one table per stage, in order, (Capture to
// Learn), one row per item type and stage with the store as a detail, and its count, oldest age,
// threshold and stalled count. A row the publisher could not read shows `-` and its reason, never
// 0, and the group opens when one has stalled items. Read only.
@Component({
  selector: 'lkd-pipeline',
  imports: [DisclosureRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section id="fleet-queues" aria-label="Queues" class="flex flex-col gap-cmn-3">
      @if (pipeline(); as p) {
        <cmn-disclosure-row
          [open]="p.stalled > 0"
          [sublabel]="
            (p.stalled ? p.stalled + ' stalled' : 'none stalled') +
            (p.unread ? ' · ' + p.unread + ' not read' : '')
          "
          label="Queues"
        >
          <div class="flex flex-col gap-cmn-3 pb-cmn-2">
            @for (stage of p.stages; track stage.stage) {
              <div [attr.data-stage]="stage.stage" data-testid="pipeline-stage">
                <h3 class="pb-cmn-1 text-cmn-xs font-semibold text-text-secondary">
                  {{ stage.label }}
                </h3>
                @if (stage.rows.length) {
                  <!-- eslint-disable-next-line lifekit/no-raw-controls -- <cmn-data-table> pads every cell 16px, which makes five columns wider than a phone card (screen rule C10); this one is compact -->
                  <table class="w-full text-cmn-sm">
                    <thead>
                      <tr class="text-cmn-xs text-text-secondary">
                        <th class="px-cmn-1 py-cmn-1 text-left font-semibold" scope="col">Queue</th>
                        <th class="px-cmn-1 py-cmn-1 text-right font-semibold" scope="col">
                          Count
                        </th>
                        <th class="px-cmn-1 py-cmn-1 text-right font-semibold" scope="col">
                          Oldest
                        </th>
                        <th class="px-cmn-1 py-cmn-1 text-right font-semibold" scope="col">
                          Threshold
                        </th>
                        <th class="px-cmn-1 py-cmn-1 text-right font-semibold" scope="col">
                          Stalled
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (row of stage.rows; track row.key) {
                        <tr class="border-t border-border-default align-top text-text-primary">
                          <td class="min-w-0 px-cmn-1 py-cmn-2 break-words">
                            <span
                              [attr.data-flag]="row.flagged ? 'stalled' : null"
                              [attr.data-unread]="row.unread ? '' : null"
                              class="block"
                              data-testid="pipeline-row"
                            >
                              <span>{{ row.label }}</span>
                              @if (row.stores) {
                                <span class="block text-cmn-xs text-text-secondary">
                                  {{ row.stores }}
                                </span>
                              }
                              @if (row.unread) {
                                <span
                                  class="block text-cmn-xs text-text-secondary"
                                  data-testid="pipeline-reason"
                                >
                                  Not read: {{ row.unread }}
                                </span>
                              }
                            </span>
                          </td>
                          <td class="px-cmn-1 py-cmn-2 text-right tabular-nums">{{ row.count }}</td>
                          <td class="px-cmn-1 py-cmn-2 text-right tabular-nums">
                            {{ row.oldest }}
                          </td>
                          <td class="px-cmn-1 py-cmn-2 text-right tabular-nums">
                            {{ row.threshold }}
                          </td>
                          <td class="px-cmn-1 py-cmn-2 text-right tabular-nums">
                            {{ row.stalled }}
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                } @else {
                  <p class="text-cmn-xs text-text-secondary">No queue published for this stage.</p>
                }
              </div>
            }
          </div>
        </cmn-disclosure-row>
      } @else {
        <cmn-disclosure-row [open]="false" label="Queues" sublabel="-">
          <p class="pb-cmn-2 text-cmn-xs text-text-secondary" data-testid="unavailable">
            {{ unavailable() }}
          </p>
        </cmn-disclosure-row>
      }
    </section>
  `,
})
export class PipelineSectionComponent {
  public readonly pipeline = input.required<PipelineView | null>();
  public readonly unavailable = input('');
}
