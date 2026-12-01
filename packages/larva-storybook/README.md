# Larva Storybook (prototype)

Previews a theme's existing Larva Twig patterns in Storybook 10 (`@storybook/html-vite`). Each story is one pattern variant rendered with its existing fixture data. Templates, fixtures and compiled assets are used as they are; nothing is duplicated or converted.

This is a prototype. It is not a replacement for WordPress rendering.

## How it works

- `lib/render-server.cjs` runs with the theme's `assets/` directory as its working directory, like `larva server`. It loads Larva, Twing and Express from the theme's installed `@penskemediacorp/larva`, rebuilds the same Twing environment (project-first lookup, `@larva`/`@project` namespaces, `markdown`/`markup` filters, empty `wp_action`), and renders `templates/document.html`. That template extends the theme's `base.html`, so the theme's stylesheet and script blocks are used unchanged.
- `bin/larva-storybook.mjs` starts one render server per brand, generates one CSF file per pattern from the same inventory the existing preview navigation uses, then starts Storybook. Storybook proxies each brand's server at `/__brands/<id>/`, so a story only requests the selected brand's templates, fixtures and assets.
- Stories render the document in an iframe, so theme scripts initialize on a fresh page as they do in the existing preview.

## Prerequisites

- Node `>=22.13` (tested with 22.22.3) and npm 10.
- A theme checkout with installed dependencies and committed or built `assets/build` output.
- This repository's dependencies installed from the root.

## Setup

```sh
# In pmc-larva (root workspace)
npm ci --ignore-scripts

# In the theme, for example pmc-variety-2020
cd pmc-variety-2020/assets
PUPPETEER_SKIP_DOWNLOAD=1 npm ci --ignore-scripts
```

`--ignore-scripts` skips Larva's `postinstall`, which writes a `pre-push` hook into `.git/hooks`. In worktrees, that directory is shared with the main checkout. `PUPPETEER_SKIP_DOWNLOAD=1` skips a browser download the preview does not need.

## Run

From this package, with one `--brand <id>=<theme assets dir>` per brand (the first is the default):

```sh
node bin/larva-storybook.mjs \
  --brand variety=<path>/pmc-variety-2020/assets \
  --brand sheknows=<path>/pmc-sheknows-2020/assets
```

Without `--brand`, the theme is `--theme <assets dir>` (default: current directory). Other options: `--port 6006`, `--render-port 6007` (brands use consecutive ports), `--host 127.0.0.1`.

- Storybook: <http://127.0.0.1:6006/>
- Render server: <http://127.0.0.1:6007/__larva/index.json> (inventory) and `/__larva/render?source=project&type=modules&name=<name>&variant=<variant>`

The render servers restart when theme patterns, fixtures or this package's `lib/` or `templates/` change. Restart the command to pick up new patterns or variants, or changes to `.storybook/manager.js`.

## Toolbar and panels

The toolbar has **Brand**, **Styles** and Storybook's **Viewport** (presets at Larva breakpoints). Styles are theme stylesheets applied (default) or Larva shared CSS + brand tokens + fonts with theme stylesheets removed; the base layer is not an isolated brand-override view, because markup, theme JS and the selected shell still apply.

The **Tokens** panel imports a token proposal by file drop or paste:

- Supported formats: Larva token JSON (a flat object keyed `COLOR_BRAND_PRIMARY`, `color-brand-primary` or `--color-brand-primary`) and a subset of the Design Tokens Community Group format (nested groups, `$value`, in-file `{group.token}` references). Other JSON, including Tokens Studio exports, is rejected.
- Names map to the selected brand's token set; unknown names are listed with suggestions and skipped. Values are validated for the token's type (color, length, font family, weight or number), and any invalid value blocks Apply.
- **Current tokens** and **Proposed tokens** switch the view; Reset clears the proposal. The proposal is in the URL (`larvaProposal`), so a link reproduces it, and it is revalidated when read.
- Proposed values apply as CSS custom properties only. Theme CSS compiled from Sass keeps the old values, so for each changed token the panel shows how many compiled declarations keep the current value. The counts come from rebuilding the theme's Sass once per token; the first load of a brand takes a few minutes. The effect report counts elements whose computed styles changed against the current-tokens baseline.

The **Theme styles** panel lists the theme's CSS rules by source group (token file, Larva CSS compiled into the theme, theme rules on Larva selectors, theme-only selectors), with switches per group, rule and declaration (`larvaOff` in the URL). "All theme rules off" is the shared-structure baseline: Larva rules and tokens stay, theme rules go. The effect report compares against the page with every rule on.

The **Diagnostics** panel has the render options:

| Option | Choices |
|---|---|
| Tokens | Token custom-properties file (default: the theme's brand). |
| Assets | Theme build assets (default): `/assets/build` from the theme's own build first, then Larva. Existing preview mapping: `larva server` behavior, which for Variety returns empty theme async CSS and Larva's `common.js`. |
| Shell | Theme blocks only (default): theme `base.html` blocks without the Larva preview's `wf-active` class, Larva UI or Larva `common.js`; `larva.css` only with base styles. Larva preview shell: as the existing preview. |
| Images | Local placeholders (default): remote image URLs in `<img>`/`<source>` image attributes, and lazy `data:` sources, become same-size local SVGs from `/__larva-storybook/image/<W>x<H>.svg`. Fixture image URLs as written: unchanged. |

**Reproduce existing preview** selects the Larva preview shell, existing preview mapping and fixture image URLs. The render endpoint takes the same choices as `styles=base`, `tokens=<set>`, `assets=theme-build`, `shell=theme` and `images=local`; without them it behaves like the existing preview.

## Static export

```sh
node bin/larva-storybook-export.mjs \
  --brand variety=<path>/pmc-variety-2020/assets \
  --brand sheknows=<path>/pmc-sheknows-2020/assets \
  --out storybook-static/export
```

This renders every variant of every brand in both style layers, copies the referenced theme assets and builds Storybook in static mode into `<out>/site`. Every URL is relative, so the site works under any path prefix, with no render server. `<out>/export-manifest.json` records the build id, git revisions, render errors, missing and external assets, a credential and local-path scan (blocking findings exit non-zero) and a SHA-256 per file. The same sources produce the same build id and files.

In the static site:

- Brand, Styles, Viewport, Tokens and Theme styles work as in dev. The Diagnostics options are not available, because they need a render server; the panel still lists preview fixture patches.
- Storybook shows stories in a same-origin iframe, so the host must allow same-origin framing (`X-Frame-Options: SAMEORIGIN` or `frame-ancestors 'self'`). `documents.html` links every rendered document for hosts that deny all framing.
- Fonts and some fixture media load from their original hosts (for example Typekit and Google Fonts), which may restrict the domains they serve.

## Preview fixture patches

Some theme page fixtures no longer match their templates. Themes commit their fixture data built to JSON, and theme PHP loads it as page data, so fixing those fixtures is a theme change. `lib/fixture-patches.cjs` instead lists opt-in patches per theme (by the assets `package.json` name). Each patch targets one fixture file and the exact variants it repairs, and only adds data that is missing.

- A patched variant gets a sibling story labeled "(preview fixture patch)", tagged only for the brand that has the patch. The original story is unchanged and still shows the fixture's own result. The patched story shows a caption naming the patch and stating it is not in theme source. Brands without a patch for that story show a notice instead. The story docs and the Diagnostics panel list each patch, with its reason and the commit that introduced the drift.
- The render endpoint applies patches only with `fixtures=patched`, and returns 404 for variants without a patch. It sends `X-Larva-Storybook-Fixture-Patch` with each patch and whether it changed the fixture. Fixture modules are cleared, patched and loaded in one synchronous step at the start of the request, so a patched render cannot reach a later unpatched one.
- The static export adds `…--patched--<styles>.html` documents and leaves the unpatched file names unchanged. `documents.html` lists them separately, and the manifest lists patch definitions and results per brand.
- Current patches: SheKnows `buy-now-price-span`, for the three `single*` pages. No Variety patch: the header fixture gaps lead to a Twig syntax error in `header-sticky.twig`, which fixture data cannot fix.
- A patch with `disableLiveComments` also replaces the Spot.IM launcher script in its patched renders with a visible notice, keeping the surrounding markup. The SheKnows pages reach a fixture whose launcher uses the production spot and a real post id. The render endpoint sends `X-Larva-Storybook-Live-Comments-Removed`; the caption, docs, Diagnostics panel and manifest say live comments are disabled. Other embeds, such as Instagram and Twitter/X, still load from their hosts.

## Compare with the existing preview

Run the existing preview (`npm run larva` in the theme's `assets/`, port 3000) and this render server, then:

```sh
node <path-to-pmc-larva>/packages/larva-storybook/scripts/compare-with-preview.mjs \
  --preview http://localhost:3000 --render http://127.0.0.1:6007 --out receipt.json
```

For every pattern variant, it compares the normalized document head, the pattern markup and the trailing scripts, using the existing preview mapping and Larva shell. It treats matching render errors as matches and exits non-zero on any difference.

## Tests

From the repository root: `npx jest packages/larva-storybook`. Tests cover the image substitution rules, the placeholder route, theme-build rewriting, the inventory guard, the style-layer split, navigation, fixture isolation, token import, rule keys shared with the browser, the URL prefix, the static story config, and preview fixture patches (the SheKnows patch against its page fixture, isolation in both request orders, patched sibling stories). The render-server tests use Larva's fixture project (`packages/larva/__tests__/fixtures`). That fixture has no project `base.html`, so the theme shell is verified against a real theme, not in unit tests.

## Known limits

- Fixture previews, not WordPress pages: PHP controllers, real content, plugins and hooks are absent. Plugin globals such as Piano's `window.pmcPiano` are not stubbed, so dependent theme scripts log errors.
- The base style layer removes all theme stylesheet rules except `@font-face`. Theme bundles include compiled copies of shared Larva utilities, so this also removes layout rules. Theme scripts and the selected shell still apply.
- Local placeholder images keep fixture dimensions, not fixture content. Where a fixture has no size, 630 × 420 is assumed and the theme's crop containers decide the rendered shape.
- Token proposals do not rebuild Sass. Values the theme compiled to literals, and values derived from tokens at build time, keep their current values; the Tokens panel lists them rather than showing them as changed.
- Theme-style switches disable rules in the rendered document; they do not edit or rebuild theme source. Rules are attributed to theme files by matching the built CSS, and a rule that cannot be matched is shown as unattributed.
- The theme shell applies only when the theme's `base.html` extends `@larva/base.html`.
- `.cjs`/`.mjs` sources are not covered by the repository's `lint:js` file globs.

## Reader documentation

Fresh visits open **Docs / Start Here**, ahead of pattern examples. Five supporting guides cover exploration, theme-style experiments, token import, fixtures/issues, and validation limits. Existing About docs URLs redirect to Start Here; explicit story links still open their selected story. Docs links retain the nested hosting prefix and current globals, with named example links explicitly choosing their brand.

Documentation source is `.storybook/introduction.mdx` and `.storybook/guides/*.mdx`; `docs-link.js` handles manager navigation from the docs iframe. When source controls or fixture repairs change, update the relevant guide and Start Here's high-level caveats together. Validation statements are dated checkpoints, not automatic certification of a new build.
