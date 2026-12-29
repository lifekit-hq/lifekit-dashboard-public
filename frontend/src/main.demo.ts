// The hosted demo's entry (`ng build --configuration production,demo`): the same app, with a backend that
// answers every HttpClient read from the invented showcase data and refuses every write except the appearance save, which it answers and stores nowhere.
import '@lifekit-hq/elements';

import {bootstrapApplication} from '@angular/platform-browser';

import {AppComponent} from './app/app.component';
import {createAppConfig} from './app/app.config';
import {demoInterceptor} from './app/demo/demo.interceptor';

bootstrapApplication(
  AppComponent,
  createAppConfig({interceptors: [demoInterceptor], whatsNewUrl: 'whats-new.json'})
).catch(err => console.error(err));
