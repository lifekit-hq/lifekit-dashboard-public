import {DialogRef} from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormControl, ReactiveFormsModule} from '@angular/forms';
import {
  ButtonComponent,
  CheckboxComponent,
  CMN_DIALOG_DATA,
  DialogActionsComponent,
  FormFieldComponent,
  InputComponent,
  SettingRowComponent,
  ToggleComponent,
} from '@lifekit-hq/ui';

import {COPIED_MS, copyLines, describe, type Outcome} from './outcome';
import {looksLikeEmail, type Right, validInviteLink} from './people.model';
import {PeopleService} from './people.service';

export interface InviteSheetData {
  rights: Right[];
  /** Runs once an invite went through, so the list behind the sheet reads again. */
  invited: () => void;
}

// The Invite sheet (HIG Sheets; PHONE-CONTRACT "Sheet or page": a short task, a few fields): email,
// the rights, whether to send the mail, an optional Tailscale link. After an invite the sheet stays
// open on the result, so the draft email can be copied, and Close dismisses it.
@Component({
  selector: 'lkd-invite-sheet',
  imports: [
    ButtonComponent,
    CheckboxComponent,
    DialogActionsComponent,
    FormFieldComponent,
    InputComponent,
    ReactiveFormsModule,
    SettingRowComponent,
    ToggleComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form (submit)="invite($event)" class="grid gap-cmn-4" novalidate>
      <cmn-form-field [errorMessage]="emailError()" label="Email">
        <cmn-input
          [formControl]="email"
          autocomplete="off"
          enterkeyhint="next"
          inputmode="email"
          placeholder="friend@example.com"
          type="email"
        />
      </cmn-form-field>
      <fieldset class="grid gap-cmn-2">
        <legend class="pb-cmn-1 text-cmn-sm font-medium text-text-primary">Can open</legend>
        @for (right of data.rights; track right.id) {
          <cmn-checkbox
            [checked]="chosen().has(right.id)"
            [label]="right.name"
            (changed)="choose(right.id, $event)"
            >{{ right.name }}</cmn-checkbox
          >
        }
        @if (data.rights.length === 0) {
          <p class="text-cmn-sm text-text-secondary">The service lists no rights yet.</p>
        }
      </fieldset>
      <cmn-setting-row
        description="Off: you get the draft email to send yourself."
        label="Send the email"
      >
        <cmn-toggle [checked]="send()" (toggled)="send.set($event)" label="Send the email" />
      </cmn-setting-row>
      <cmn-form-field
        [errorMessage]="linkError()"
        hint="Optional. Paste a Tailscale invite link to put in the email."
        label="Invite link"
      >
        <cmn-input
          [formControl]="inviteLink"
          autocomplete="off"
          enterkeyhint="send"
          inputmode="url"
          placeholder="https://"
        />
      </cmn-form-field>
      @if (invited(); as o) {
        <div class="grid gap-cmn-2" data-testid="invite-result">
          <p
            [class]="o.ok ? 'text-text-secondary' : 'text-status-error'"
            class="text-cmn-sm"
            role="status"
          >
            {{ o.message }}
          </p>
          @if (o.output.length > 0) {
            <pre
              class="overflow-x-auto whitespace-pre-wrap break-words rounded-cmn-md border border-border-default bg-surface-bg p-cmn-3 font-mono text-cmn-xs text-text-primary"
              >{{ o.output.join('\\n') }}</pre>
            <div>
              <cmn-button (clicked)="copy(o.output)" size="md" variant="secondary">
                {{ copied() ? 'Copied' : 'Copy' }}
              </cmn-button>
            </div>
          }
        </div>
      }
      <cmn-dialog-actions>
        <cmn-button (clicked)="close()" variant="secondary">Close</cmn-button>
        <cmn-button [disabled]="!canInvite()" [loading]="inviting()" type="submit">
          {{ send() ? 'Invite and send' : 'Invite' }}
        </cmn-button>
      </cmn-dialog-actions>
    </form>
  `,
})
export class InviteSheetComponent {
  private readonly ref = inject<DialogRef<void>>(DialogRef);
  private readonly service = inject(PeopleService);
  private readonly destroyRef = inject(DestroyRef);
  private copiedTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly emailText = signal('');
  private readonly linkText = signal('');

  protected readonly data = inject<InviteSheetData>(CMN_DIALOG_DATA);
  protected readonly email = new FormControl('', {nonNullable: true});
  protected readonly inviteLink = new FormControl('', {nonNullable: true});
  protected readonly chosen = signal<ReadonlySet<string>>(new Set());
  protected readonly send = signal(false);
  protected readonly inviting = signal(false);
  protected readonly invited = signal<Outcome | null>(null);
  protected readonly copied = signal(false);

  protected readonly emailError = computed(() =>
    this.emailText().trim() === '' || looksLikeEmail(this.emailText())
      ? ''
      : 'Enter a full email address.'
  );
  protected readonly linkError = computed(() =>
    validInviteLink(this.linkText()) ? '' : 'The link must start with https://'
  );
  protected readonly canInvite = computed(
    () =>
      !this.inviting() &&
      looksLikeEmail(this.emailText()) &&
      this.chosen().size > 0 &&
      validInviteLink(this.linkText())
  );

  constructor() {
    this.email.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => this.emailText.set(value));
    this.inviteLink.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => this.linkText.set(value));
    this.destroyRef.onDestroy(() => clearTimeout(this.copiedTimer));
  }

  protected choose(id: string, on: boolean): void {
    const next = new Set(this.chosen());
    if (on) {
      next.add(id);
    } else {
      next.delete(id);
    }
    this.chosen.set(next);
  }

  protected invite(event?: Event): void {
    event?.preventDefault();
    if (!this.canInvite()) {
      return;
    }
    this.inviting.set(true);
    this.invited.set(null);
    this.service
      .invite({
        email: this.email.value,
        rights: this.data.rights.map(r => r.id).filter(id => this.chosen().has(id)),
        send: this.send(),
        inviteUrl: this.inviteLink.value,
      })
      .subscribe(result => {
        this.inviting.set(false);
        this.invited.set(
          describe(
            result,
            this.send() ? 'Invited. The email was requested.' : 'Invited. The draft email is below.'
          )
        );
        if (result.kind === 'ok') {
          // Keep the email so the result reads against it; clear the rest for the next one.
          this.chosen.set(new Set());
          this.inviteLink.setValue('');
          this.data.invited();
        }
      });
  }

  protected copy(output: string[]): void {
    void copyLines(output).then(done => {
      this.copied.set(done);
      clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => this.copied.set(false), COPIED_MS);
    });
  }

  protected close(): void {
    this.ref.close();
  }
}
