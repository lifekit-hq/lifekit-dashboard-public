import {inject, Injectable} from '@angular/core';
import {CmnDialogService} from '@lifekit-hq/ui';

import {NoteDialogComponent} from './note-dialog.component';

@Injectable({providedIn: 'root'})
export class NoteDialogService {
  private readonly dialog = inject(CmnDialogService);

  public open(): void {
    this.dialog.open(NoteDialogComponent, {title: 'Note for the fleet', size: 'md'});
  }
}
