# Multi-agent coordination

Several assistants work on Motion Studio in parallel. Stay in your lane; do not force-push `main`.

## Active lanes

| Lane | Branch / area | Focus |
|------|---------------|--------|
| Mobile redesign | `redesign/mobile-workstation-v2` (PR #1) | Phone workstation chrome, home, editor layout |
| Timeline / viewer | `fix/mobile-timeline-viewer` (PR #2) | Touch drag, clip trim, viewer fit |
| Engine / quality | `main` | interpolator, effects, bridge, CI green, polish that does not stomp UI redesign |

## Do not

- Reintroduce auto-seeded sample projects on home.
- Replace large UI files with stubs or placeholders.
- Rewrite `EditorShell.tsx` / `TimelinePanel.tsx` / `StarterHome.tsx` on `main` while redesign PRs are open — prefer the redesign branch or surgical one-line fixes.
- Force-push or delete branches other agents use.

## Safe high-value work on `main`

- CI green (Vite/JSX, native tests).
- `src/engine/*` (effects, interpolator, export, expressions) with tests.
- Android bridge / Kotlin export-share path.
- Docs: GETTING_STARTED, AGENT_COORD, NEXT_STEPS.

## Verify before leaving

```bash
npm run lint && npm test
# APK: Actions → Android APK → green build job
```
