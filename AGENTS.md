# flip-score（翻頁計分牌）

- 遵循 `C:\projects\webApp\webapp-kit\AGENTS.md`、`docs/TASTE.md`、`design.md`、`languages.md`、`legal.md`、`publishing.md`。
- 本專案為純靜態、零外部 CDN、100% 離線可用之獨立儲存庫（`peterkuo/flip-score`，Pages 路徑 `/flip-score/`）。
- 預設版本標記：`version.js` 為 `const RELEASE = 'v001';`，畫面頁首獨立顯示 `v001 · Beta by TaiOne`。
- 專案特例／設計備註：
  - R042 `moreApps` 外部純文字連結（`https://peterkuo.github.io/webApps/`）保留在 `offline.html` 的頁尾（僅使用者主動點擊才開啟，不預載任何資源），`tools/verify.mjs` 針對該唯一連結放行。
  - 音效使用純 Web Audio 即時合成（`sound.js`），嚴禁任何背景無聲音訊防休眠（R020）；螢幕防休眠一律使用標準 `navigator.wakeLock`。
  - 主畫面採 80/20 極簡設計：頂列僅留標題／版號署名、靜音開關、語系、`?`；賽制、隊名、防休眠、主題、分享與歸零統一收進 `?`（且主畫面亦可直接點隊名就地改名）。

## 指令

```powershell
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```
