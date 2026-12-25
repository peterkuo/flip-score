# Flip Score

[Open Flip Score](https://peterkuo.github.io/flip-score/) · [More apps by TaiOne](https://peterkuo.github.io/webApps/)

A tactile, offline-first mechanical split-flap scoreboard built for **Badminton**, **Table Tennis**, **Volleyball**, **Basketball**, and **Custom** play.

## Features

- **Realistic Split-Flap Plates**: Dual-half gravity drop animation with crisp CSS mechanical hinge pins and tabular digits that never jitter.
- **Crisp Flip Sound**: Synthesized in real time via Web Audio (no external audio files; zero silent keep-alive audio).
- **Sport Presets**:
  - **Badminton**: 21 pts, win by 2, cap at 30, best of 3, rally scoring serve.
  - **Table Tennis**: 11 pts, win by 2, best of 5, alternate serve every 2 pts (every 1 pt at deuce).
  - **Volleyball**: 25 pts (15 in deciding set), win by 2, best of 5, rally scoring serve.
  - **Basketball**: Unlimited points, `+1 / +2 / +3` quick buttons, manual serve indicator.
  - **Custom**: Set any target points and match format.
- **Full Court Controls**: Sets counter, serve indicator dot, one-tap **Swap Sides** (swaps scores, sets, team names, colors, and serve), 50-step **Undo**, inline team renaming, **Warm Studio / Arena Dark** themes, and **Screen Wake Lock**.
- **Responsive Portrait & Landscape**: Stacked large plates in portrait; side-by-side plates with central mechanical bridge in landscape and desktop.
- **Keyboard Shortcuts**: `A / Q / ↑` left +1 (`Z` −1), `L / P / ↓` right +1 (`M` −1), `S` swap, `U / Ctrl+Z` undo, `Space` toggle serve, `?` help & settings, `Ctrl+S / ⌘S` download offline HTML.
- **18 Languages & Offline HTML**: Supports `en`, `zh-TW`, `zh-CN`, `ja`, `ko`, `es`, `pt`, `fr`, `de`, `it`, `ru`, `tr`, `ar` (RTL), `hi`, `bn`, `id`, `vi`, and `th`. Export a standalone single-file `offline.html` anytime.

## Privacy & Analytics

- All scores, team names, and preferences stay exclusively in your browser's `localStorage`.
- On the official GitHub Pages URL (`https://peterkuo.github.io/flip-score/`), one anonymous online page view is sent to GoatCounter (`https://taione.goatcounter.com/count`) with a fixed path and title only—no URL parameters, no scores, and no team names. Offline files and local previews never send analytics.
- No external runtime CDN dependencies.

## Development

```bash
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

## Author & License

I write under the pen name **TaiOne**, which sounds like Taiwan. If these little tools make your day a bit easier, I hope they’ll bring Taiwan a little closer to your heart.

Licensed under the [MIT License](./LICENSE).
