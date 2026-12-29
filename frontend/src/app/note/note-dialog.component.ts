import {DialogRef} from '@angular/cdk/dialog';
import {ChangeDetectionStrategy, Component, computed, inject, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ButtonComponent, DialogActionsComponent, TextareaComponent} from '@lifekit-hq/ui';

import {type NoteKind, type NoteReceipt, NoteService} from './note.service';

// One text field, two buttons: a task or a proposal for the fleet, waiting for the captain when
// the quota is back.
@Component({
  selector: 'lkd-note-dialog',
  imports: [ButtonComponent, DialogActionsComponent, FormsModule, TextareaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <cmn-textarea
      [ngModel]="text()"
      [rows]="4"
      (ngModelChange)="text.set($event)"
      aria-label="Note for the fleet inbox"
      placeholder="A task or a proposal for the fleet, waiting for you when the quota is back"
    />
    @if (receipt(); as r) {
      <p
        [class]="r.ok ? 'text-text-secondary' : 'text-status-error'"
        class="mt-cmn-2 text-cmn-xs"
        role="status"
      >
        {{ r.message }}
      </p>
    }
    <cmn-dialog-actions>
      <cmn-button (clicked)="close()" variant="secondary">Close</cmn-button>
      <cmn-button [disabled]="!canSend()" (clicked)="submit('task')" variant="secondary">
        Task
      </cmn-button>
      <cmn-button [disabled]="!canSend()" (clicked)="submit('proposal')">Proposal</cmn-button>
    </cmn-dialog-actions>
  `,
})
export class NoteDialogComponent {
  private readonly ref = inject<DialogRef<void>>(DialogRef);
  private readonly notes = inject(NoteService);

  protected readonly text = signal('');
  protected readonly busy = signal(false);
  protected readonly receipt = signal<NoteReceipt | null>(null);
  protected readonly canSend = computed(() => !this.busy() && this.text().trim() !== '');

  protected submit(kind: NoteKind): void {
    this.busy.set(true);
    this.receipt.set(null);
    this.notes.send(kind, this.text()).subscribe(result => {
      this.busy.set(false);
      this.receipt.set(result);
      // Keep the text on failure so nothing typed is lost.
      if (result.ok) {
        this.text.set('');
      }
    });
  }

  protected close(): void {
    this.ref.close();
  }
}
