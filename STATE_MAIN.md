# Main lane session log — 2026-12-14

## Scope

Engine quality and procedural depth on `main` while UI redesign lives on PR branches.
Goal direction: Houdini/Nuke-class **node + expression + NLE** core (not a full DCC rewrite in one day).

## Done this session (batched)

### Timeline / NLE
- `quantizeTimeToFrame`, `splitLayerAtTime`, `trimLayerEdges`, `rollEdit`, `slipLayer`
- `closeTimelineGaps`, `findNearestEditPoint`, ripple delete + tests

### Expressions
- ease, pingpong, posterizeTime, radians/degrees, asin/acos/atan2, exp/log

### Scripting
- removeLayer, listEffects, setEffectParam, setWorkArea, setLayerTiming
- **applyGraphRecipe** + listGraphRecipes
- Neon / glitch / grade-stack / glow-merge script presets

### Node graph (procedural)
- `src/engine/nodeGraph.ts` — operator catalog, topo sort, upstream collect
- Recipes: grade stack, chroma key chain, glow merge, transform cascade
- Unit tests for operators, cycles, recipes

### Safety
- No auto-seeded samples on home
- Avoid `EditorShell` / `TimelinePanel` / `StarterHome` / `CompositionViewer` while PR #1/#2 open
- `AGENT_COORD.md` documents lanes

## Verify

```bash
npm run lint && npm test
# Actions → Android APK on main must be green
```

## Next on main

- Wire recipe picker into Nodes UI after redesign merge
- Device export/share smoke
- More native C++ effect parity if catalogue gaps appear
- Nested comps / GPU path (larger milestones)

## Mobile lane (freebuff, 2026-12-14)

- First bundle split: three.js / nodes / exporter load on demand (1.09 MB → 524 kB JS).
- Phone `⋯` menu exposes save, composition settings, snapshots, palette, shortcuts and settings.
- Light / high-contrast themes fixed: unlayered `:root` tokens were overriding every theme; hard-coded dark chrome replaced with tokens.
- Landscape: desktop tool rail hidden below 1024 px, timeline auto-folds under 520 px height and can expand again with a capped height.
- Storage quota failure now shows a warning instead of silently losing edits.
- APK workflow: version 2026.1.6 (code 8), debug + release artifacts.
