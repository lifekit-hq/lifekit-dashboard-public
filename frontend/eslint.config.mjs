import {createEslintConfig} from '@lifekit-hq/config/eslint';

// The guardrail `lifekit/page-root` (a routed page is rooted on `cmn-page` and sets no spacing of
// its own) recognises a page by where it lives, and the preset's globs are the other apps'
// (`*.page.ts`, `pages/`). This repo keeps a routed page at `src/app/<feature>/<name>-page.component.ts`,
// so name those files instead — `-page.component.ts` and the virtual HTML of its inline template.
// An error, not the preset's warning: the pages are on the template as of #207, so a page that
// leaves it is a regression, and `npm run lint` runs with `--max-warnings 0` either way.
const PAGE_FILES = [
  'src/app/**/*-page.component.ts',
  'src/app/**/*-page.component.ts/*.html',
  'src/app/**/*-page.component.html',
];

export default createEslintConfig({
  selectorPrefix: 'lkd',
  extraConfigs: [
    {
      files: PAGE_FILES,
      rules: {'lifekit/page-root': 'error'},
    },
    // The preset's `allowNgStyle`/`allowBindToStyle: 'dynamic'` needs angular-eslint 22.5+, which
    // needs Angular 22; on this repo's Angular 21 (angular-eslint 21.3.1) ESLint refuses the value
    // and stops. Until the app moves to Angular 22, keep the same rule with the options 21 reads: a
    // `style="..."` attribute and `ngStyle` are errors, a `[style.x]` binding is allowed (the one
    // here, the quota card's five-hour bar width, is a run-time value).
    {
      files: ['**/*.html'],
      rules: {
        '@angular-eslint/template/no-inline-styles': [
          'error',
          {allowNgStyle: false, allowBindToStyle: true},
        ],
      },
    },
  ],
});
