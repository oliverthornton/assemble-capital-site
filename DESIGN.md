# DESIGN.md: Assemble Capital

Rules for any chart, figure, stat or motion on this site. Short on purpose. If a visual breaks one of these, change the visual.

This site is static HTML, CSS and JavaScript, so there is no shadcn, Recharts or Motion here. Build visuals with plain inline SVG and CSS that follow the rules below.

## Tone

Conservative. The site reads like a document from a careful fiduciary, not a pitch. Visuals inform; they never sell, hype or create urgency.

## Five rules

1. **One accent color.** Bronze (`--bronze` `#8f7351`). It marks the one thing a visual is about. Everything else is neutral: `--ink`, `--muted`, `--line`. Bronze on the page background is about 4.2:1, which is enough for chart marks and large text but not for small body text. Use `--ink` or `--muted` for small text.
2. **Two typefaces at most.** Cormorant Garamond (`--serif`) for display and Archivo (`--sans`) for text. The site also uses Special Elite (`--type`) for a few typewriter labels. Do not use it in visuals.
3. **One idea per visual.** The title is a sentence that states the takeaway. If a visual needs two takeaways, make two.
4. **No chartjunk.** No 3D, gradients, drop shadows, icons, background fills or decorative gridlines. No legend for a single series. Label values directly where that removes an axis.
5. **Generous whitespace.** Give a visual room and let it stand alone.

## Motion

None. No decorative animation of any kind: no count-ups, no fade-ins on scroll, no animated charts. Existing hover and focus transitions stay as they are. `css/style.css` already turns animation and transitions off under `prefers-reduced-motion`; keep that.

## Data

- **No performance claims.** No returns, IRR, yields, multiples, distributions, track-record statistics or projections in a chart or anywhere else, unless Oliver supplies counsel-approved wording and the wording goes in with it. This applies to `track-record.html`, `portfolio.html` and any new page. If a figure could be read as a promise of performance, leave it out and ask.
- No urgency language and no comparisons to other firms.
- Every figure needs a source Oliver provided or confirmed, and a stated period. Never infer, estimate or round a figure into a claim. Placeholder numbers never ship.
- Keep the disclosures the pages already carry. See `docs/506B-COUNSEL-REVIEW.md` before changing investor-facing language.

## How to build one (no build step)

- Inline `<svg>` with `role="img"` and an `aria-label` that states the title and the data, wrapped in `<figure>` with a `<figcaption>` for the title sentence and a source line underneath.
- Colors and fonts only through the CSS variables in `css/style.css`. No new hex values.
- A new bar chart: neutral bars, one bronze bar for the point, values labelled on the bars, no y-axis.
- A new line chart: one bronze line, zero-based axis, horizontal hairlines only, no dots, no fill.
- Check the result in a browser before calling it done.

## If you later move to Next.js

The toolkit used on the other Thornton sites (shadcn/ui, Recharts, Motion, `components/visuals`) is documented in the `thornton-visual-toolkit` skill. Map its chart colors to bronze and a neutral, drop the page transition (this brand allows no decorative motion), keep Cormorant Garamond and Archivo, and keep these rules.
