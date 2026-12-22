# Guided Test Automation Setup

## Goal

Help a new TestPilot user move from generated scenarios to a runnable Playwright suite with clear setup status, previewable files and actionable guidance. Review this plan before implementation.

## Current evidence

- ScenarioGeneratorService creates scenarios from a page model, using an LLM with a heuristic fallback on errors.
- TestCodeGeneratorService produces Playwright specs and page objects. A deterministic fallback exists.
- SuiteBundleDialog already previews specs, page objects, fixtures and configuration.
- PlaywrightConfigGeneratorService and DryRunValidationService provide configuration generation and virtual checks.
- Four focused unit-test files passed locally, 21 tests total. These use mocks and do not prove a live model or deployed run works.
- Virtual validation checks TypeScript syntax and heuristic test discovery. It does not execute Playwright or fully type-check a project.
- An empty LLM scenario response returns no scenarios. Fallback occurs on an exception. A template may match with score zero, so generated content still needs review.

## Proposed user journey

1. From Scenarios, select **Set up test automation** for a project.
2. Show prerequisites and current generated scenario/spec counts. Link back to generation if missing.
3. Let the user choose a target URL, suite directory and browser projects. Reuse project defaults where available.
4. Generate a proposed bundle containing specs, page objects, fixtures, Playwright config, package manifest, lockfile when available, and a regression workflow.
5. Display a file tree, file preview, and a summary of new, changed and unchanged files.
6. Run available checks and show each result with a plain-language explanation and a way to fix it.
7. Let the user download the bundle for review. Preserve existing files and show conflicts explicitly.
8. Enable the existing run action only when its prerequisites are confirmed. Show a clear reason while setup is incomplete.

## Phase 1 — Inventory and contracts

- Map existing scenario, code generation, bundle and dry-run endpoints and reuse their responses where possible.
- Define a versioned setup report with file path, purpose, change state, diagnostics and readiness status.
- Distinguish missing scenarios, missing files, invalid syntax, zero discovered tests and unavailable validation.
- Record whether output came from the model or fallback so users can review it appropriately.

Acceptance criteria
- A project with no scenarios receives a clear next step.
- Reopening the wizard preserves the project selection and generated bundle.
- Existing generation behavior remains compatible.

## Phase 2 — Bundle generation

- Generate a minimal npm manifest with Playwright dependencies and test scripts for new TypeScript suites.
- Generate a Playwright configuration with selected browser projects and the project base URL.
- Generate a regression workflow with matching dispatch inputs, test command and report artifacts.
- Preserve existing manifests and workflows. Show proposed changes before any replacement.
- Do not invent a lockfile. Generate it using the package manager in an appropriate validation environment or explain how to create it.
- Detect unsupported or unknown project layouts and let the user choose the suite folder.

Acceptance criteria
- A new bundle contains consistent paths and commands.
- Existing user files are never silently overwritten.
- Workflow inputs match the values TestPilot expects to pass.
- A downloadable bundle includes setup instructions.

## Phase 3 — Validation

- Keep fast syntax and discovery checks for immediate feedback.
- Add a separate isolated validation stage for dependency installation, TypeScript checking and Playwright test discovery.
- Make browser execution an explicit optional step with a target URL and clear time limit.
- Report status, duration and actionable diagnostics for each stage.
- Distinguish checks that were skipped or unavailable from successful checks.

Acceptance criteria
- Missing package manifest produces a specific message.
- Invalid imports and zero discovered tests produce actionable failures.
- A passing virtual check is labeled accurately.
- A failed test preserves its report and does not appear as a successful run.

## Phase 4 — Guided UI

- Build a stepper for prerequisites, bundle preview, validation and export.
- Show file-level diagnostics and a concise summary near the next action.
- Add clear empty, loading, retry and partial-failure states.
- Explain where each generated file belongs using copyable paths.
- Support keyboard navigation and narrow screens.

Acceptance criteria
- A first-time user can identify the next action without reading logs.
- Failed checks link to the relevant file or step.
- Download and copy actions preserve the exact reviewed content.

## Phase 5 — Run results and operational feedback

- Show a run as awaiting results until actual reports arrive.
- Display job status and report availability separately.
- Surface missing reports and invalid links with clear recovery options.
- Refresh displayed results after a successful import and avoid presenting zero tests as a pass.
- Treat external publishing and workflow execution as separate actions with explicit user intent.

Acceptance criteria
- Failed jobs retain a useful failure explanation.
- Missing reports show a distinct state.
- Run details and list counts refresh consistently after results are available.

## Phase 6 — Test and rollout

- Unit-test bundle paths, input defaults, diagnostics and conflict handling.
- Add UI tests for a new project, an existing suite, invalid files and an unavailable validator.
- Verify a sample suite through a complete local run and report import.
- Release the wizard behind a feature toggle, then review feedback before enabling it by default.

## Review decisions

1. Start with TypeScript and npm, or include other package managers in the first release?
2. Should setup default to downloadable files, with external publishing as a later phase?
3. Should browser execution be optional after dependency and discovery checks?
4. Should existing files always require an explicit review before replacement?

Recommended starting scope is TypeScript with npm, downloadable bundles, optional browser execution and explicit conflict review.

## Out of scope for the first release

Automatic changes to existing repositories, support for every language framework and claims of successful execution from syntax checks alone.

## Implementation status

The first release adds **Set up test automation** in Scenarios. The wizard uses the existing suite bundle, lets users select a target URL and default browser, previews files, compares a selected local folder, runs virtual checks and exports a ZIP. The ZIP includes a manifest, TypeScript configuration, regression workflow and setup instructions.

The wizard does not publish to a repository or run browser tests on the API server. Run the exported checks locally or use the exported workflow after reviewing and adding the files to the intended repository. The lockfile is created by npm during local setup.

Run details now distinguish filtered results, pending results and completed runs without imported reports. They briefly refresh after a terminal status to allow delayed results to appear.

The API checks the exact proposed files for TypeScript syntax, relative imports, JSON and estimated test discovery. The exported `validate:setup` script runs TypeScript and Playwright discovery locally after dependency installation. Browser execution is optional and requires installed browsers and an accessible target.

The generated workflow includes the TestPilot run ID in its run name and uploads separate JSON and report artifacts for the API importer. Existing workflows need to be updated with the reviewed exported workflow to use run correlation and result import.

The wizard is enabled by default in development. To enable it in a production web build, set `NEXT_PUBLIC_TEST_AUTOMATION_SETUP=true` in Vercel and redeploy. Set it to `false` to disable it in development as well. This flag is evaluated at build time.

### Local integration smoke test

Run `node scripts/setup-bundle-smoke.cjs` to export a sample suite into a new temporary directory, install its npm dependencies, run TypeScript and Playwright discovery, execute a browser test, and pass its JSON report through the result importer with a mocked database.

Set `TESTPILOT_SMOKE_CHROME` to a local Chrome executable if the Playwright Chromium browser is unavailable. Otherwise install the matching Playwright browser before running the smoke test. The script leaves its temporary directory in place for inspection. It requires npm registry access and the workspace dependencies.

This smoke test does not dispatch a live GitHub Actions workflow or verify a deployed database.

## GitHub publishing

The setup wizard uses the existing GitHub OAuth login. It lists repositories where the signed-in user has write access, checks the base branch, previews new and changed files, and creates a pull request on a separate branch after review. It never commits directly to the base branch. Matching repositories can be connected without a pull request.

GitHub may require the user or organization owner to approve the OAuth application. The login requests `repo` and `workflow` scopes. If an older session lacks workflow permission, use the sign-in action in the wizard. Organization OAuth restrictions, branch rules and GitHub Actions policies still apply.

After publishing, the wizard checks the pull request's merge status while it remains open. Once merged, it links to the test-run dialog for the selected project. Dispatch remains an explicit user action. The current flow uses the signed-in user's OAuth session. Scheduled execution without that session requires a separately configured server credential or GitHub App installation integration.

The production wizard is enabled with `NEXT_PUBLIC_TEST_AUTOMATION_SETUP=true` in the web build environment. Both web and API changes must be deployed. GitHub OAuth requires matching `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `APP_BASE_URL` and shared `AUTH_SECRET` configuration for the existing login flow.
