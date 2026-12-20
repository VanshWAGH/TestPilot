# TestPilot QA verification

## Results

- Production build passed. Next.js reported existing image optimization warnings.
- The full test suite passed 536 tests across API, web and shared packages.
- The isolated component preview rendered overview, projects, project setup, crawler, scenarios, runs, run detail, defects, healing, schedules and settings at desktop and mobile widths. Browser checks cover overflow and failed requests.
- Project creation and scenario generation dialogs passed with simulated API responses. The public SauceDemo cart and checkout journey passed in the earlier browser check.
- A live OpenRouter smoke test generated TypeScript with zero syntax errors using `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`. The generated code was syntax-checked and was not executed.
- A separate probe of the previously configured free models found mixed results including rate limits, unavailable models and malformed JSON. Availability can change.

## Changes

- Refined account screen presentation and settings navigation. Desktop settings use a section list and mobile uses a selector. Section URLs support direct links.
- Corrected model-specific cache isolation and cache bypass. Structured generation now validates responses and tries alternative models after malformed responses or provider failures.
- Adjusted the default model order based on the live probe and added regression tests for cache and structured fallback behavior.

## Scope and limitations

The component preview uses simulated API responses and lightweight navigation and socket adapters. It does not establish a complete authenticated application, database, queue or repository integration journey. Live Google and GitHub account sign-in and sign-up were not implemented or verified in this work. The live AI smoke test covers a synthetic prompt and syntax validation only.

## Repeat the checks

Start the component preview with `node scripts/qa-ui/server.cjs`, then run `node scripts/workspace-ui-smoke.cjs` in another terminal. Screenshots and results are written to `docs/qa-preview`. Set CHROME_PATH if Chrome is installed elsewhere.

Run `pnpm build` and `pnpm test` for the project checks. With a configured OpenRouter credential, run `node scripts/ai-provider-smoke.cjs nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` for a live generation check.
