# flip-score 接手紀錄

## 目標與使用情境

- 實體化機械翻頁計分牌（`flip-score`，繁中「翻頁計分牌」），支援羽球、桌球、排球、籃球與自由計分。
- 全裝置適用（行動裝置優先，支援直放上下大字牌面與橫放／桌面左右並排牌面）。
- 100% 純靜態、零外部執行期 CDN、離線單檔（`offline.html`）與 Service Worker 快取皆可獨立運作。

## 施工前查核與適用條件

- 查核日期：`2026-12-25`（已完整閱讀 `webapp-kit/AGENTS.md`、`docs/TASTE.md`、`design.md`、`languages.md`、`legal.md`、`publishing.md`、`docs/LOCKING.md`）。
- 設計與特例：
  - R020：翻牌音由 `sound.js` Web Audio API 即時合成，絕不使用無聲音訊防休眠；防休眠一律採標準 `navigator.wakeLock`。
  - R042：頁首 `v001 · Beta by TaiOne` 為純文字不可點擊（`version.js` 維持 `const RELEASE = 'v001';`）；`?` 頁尾保留 `moreApps` 連結，且 `offline.html` 保留該單一純連結（`tools/history.mjs` 與 `tools/verify.mjs` 明確僅放行該 URL，零預載）。
  - R053：分享與複製賽況／設定網址區置於「？」頂端，並於比賽勝出（`matchWin`）時在中央控制橋提供「分享戰果」快捷鍵。
  - R034：`?` 操作說明按主題分段並以粗體標示重點。
- 核對結果：`tools/directory-names.json` 18 語系皆已填妥且通過驗證。

## 檔案分工、資料保存、版本與快取機制

- `index.html` / `style.css` / `app.js` / `sound.js` / `locales.js`：核心 UI、3D Split-flap 重力翻落動畫、5 種球類規則、50 步 Undo、Web Audio 清脆翻牌音、18 語系字典。
- `version.js`：`const RELEASE = 'v002';`；畫面顯示 `v002 · Beta by TaiOne`。
- `site.js` / `sw.js` / `download.js` / `versions.js`：雙軌快取（瀏覽器自動查版、獨立安裝版問號手動更新）、GoatCounter 單次瀏覽統計、離線單檔下載與歷史版本。
- 資料保存：`localStorage`（`flip-score:state:v1`、`flip-score:lang`），包在 `try/catch` 並具 `schemaVersion: 1`，損毀 JSON 自動還原預設。

## 單檔離線版、授權與素材來源

- 執行 `node tools/offline.mjs` 產生 `offline.html`，內嵌完整 MIT LICENSE、CSS 與核心 JS，排除 `site.js`、`download.js`、`versions.js`。
- 圖示 `icons/app-{180,192,512}.png` 由 `tools/icons.mjs` 原創生成；音效由 `sound.js` 即時合成。詳見 `docs/RIGHTS.md`。

## 本機預覽、測試及發布指令

```powershell
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

## GitHub 儲存庫、分支、Pages 來源、正式網址

- 儲存庫：`https://github.com/peterkuo/flip-score`（公開，待建倉）
- 分支與 Pages 來源：`main` 根目錄（本機 `main` 初始提交 `d99b034c860478adbdac2f339ca8c51ca5268297` 已完成）
- 正式網址：`https://peterkuo.github.io/flip-score/`（尚未上線）
- 發布狀態：**受阻於 GitHub secondary rate limit**（`GraphQL: You have created too many repositories, too quickly. Please try again later. (createRepository)`）。已於 `2026-12-25` 透過 `gh-throttle.mjs` 設定全域冷卻 1800 秒，避免跨對話重複撞牆。

### 冷卻解除後的一鍵接續發布指令

```powershell
# 1. 取得鎖並確認節流閘道已放行
node C:\projects\webApp\webapp-kit\tools\gh-throttle.mjs status
node C:\projects\webApp\webapp-kit\tools\gh-throttle.mjs acquire --wait 90 --owner antigravity-flip-score

# 2. 建倉、推送與啟用 Pages
Set-Location C:\projects\webApp\flip-score
gh repo create peterkuo/flip-score --public --source . --remote origin --description "Tactile offline split-flap scoreboard for badminton, table tennis, volleyball, and basketball." --homepage "https://peterkuo.github.io/flip-score/" --push
gh api -X POST repos/peterkuo/flip-score/pages -f "source[branch]=main" -f "source[path]=/"

# 3. 正式站上線確認後，排入 webApps 公開目錄投遞箱（勿搶 webApps 鎖）
node C:\projects\webApp\webapp-kit\tools\directory-queue.mjs enqueue flip-score --version v001 --sha $(git rev-parse HEAD) --url https://peterkuo.github.io/flip-score/
```

## 已測項目與結果、實機待測項目

- **v002（2026-12-26）依 `docs/REVIEW.md` 修繕完成項目**：
  - **規則與防誤觸修復**：移除 `evaluateSetStatus()` 籃球客製目標分無效限制（支援 3×3 打 21 分）；羽球改動目標分時停用寫死的 `cap: 30`；局末 `setWin`/`matchWin` 凍結 `+1` 防誤觸（保留 `−1` 修正與 Undo）；桌球手動切換發球權後同步反推 `lastServeStart` 不被覆寫；切換球類自動清殘局（可 Undo）；中橋局數小牌支援右鍵 `−1`；鍵盤 `?` 與點擊 `#help` 共用 `openHelpDialog()` 同步重置確認狀態。
  - **Top Layer Toast 與彈窗流程**：`#toast` 改為 `popover="manual"` Top Layer 顯示；`clearCurrentSet()` 與 `newMatch()` 執行後自動關閉 `#helpDialog`，Toast 不再被遮罩蓋住。
  - **頂欄 80/20 減法與橫屏適配**：將 `<select id="language">` 移入「？」偏好設定區，移除設定窗內重複的隊名輸入欄與獨立試音鍵，去工程師腔更新 18 語系防休眠文案；首次計分後自動隱藏 `.tap-hint`；修復 `@media (orientation: landscape) and (max-height: 460px)` 的 `.flap-stage` / `.flap-unit` 最小高度避免撐破捲動。
  - **逐局比分紀錄與換邊開新局**：新增 `setHistory`（含互換場地同步與 Undo 還原）、中橋逐局比分小字條、局末「換邊開新局」一鍵合流按鈕、分享戰果文案自動帶入逐局比分，以及漸進式 `navigator.vibrate(12)` 觸覺回饋。
- **v002 自動化驗收結果**：
  - `node --test tools/verify.mjs`：18/18 PASS（含新增之客製規則、局末鎖分、桌球手動發球、`setHistory` 與 `swapNextSet` 單步 Undo 測試）。
  - `node C:\projects\webApp\webapp-kit\tools\stability-lint.mjs flip-score`：PASS（0 error, 0 warn）。
  - `node C:\projects\webApp\webapp-kit\tools\stability-smoke.mjs flip-score`：PASS（5/5 gates）。
- 實機待測：iOS Safari / Android Chrome 主畫面獨立啟動、實體喇叭翻牌音效與震動體感、Wake Lock 實機長時間常亮表現。

## 公開目錄與 Local 清單狀態

- 公開目錄 `webApps`：待建倉並部署 Pages 成功後，以 `directory-queue.mjs enqueue` 投遞佇列（本次尚未入列，避免放入尚未存在的網址）。
- Local 測試清單：已登記至共用 `catalog.local`（可於本機預覽與測試）。

## 已知限制與下一步

- Beta 期首版上線，待使用者實機試用後評估是否微調翻牌動畫阻尼與音效共振頻率，或轉正移除 `· Beta` 標記。
