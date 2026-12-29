import {inject, Injectable, signal} from '@angular/core';

import {PeopleService} from './people.service';

/**
 * Whether the People entry is offered. The page is a half-finished feature while people-serve is
 * not running, so the nav shows it only once `/api/people/rights` answers something other than
 * not-enabled (a refusal or an unreachable service still counts as an answer). It is read once at
 * start and stays hidden until then; the route itself is always there.
 */
@Injectable({providedIn: 'root'})
export class PeopleAvailabilityService {
  private readonly people = inject(PeopleService);
  private readonly offered = signal(false);

  public readonly available = this.offered.asReadonly();

  constructor() {
    this.people.rights().subscribe(result => this.offered.set(result.kind !== 'not-enabled'));
  }
}
