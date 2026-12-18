# A-Pad

把閒置的 iPad 變成 Mac 的 macropad 與資訊看板。只走區網，不需要帳號，不上雲。

## 使用

1. Mac 上執行 `node server.js`（需要 Node 18+，無第三方依賴）。終端機會顯示網址與 6 位數配對碼。
2. iPad 的 Safari 開啟該網址，輸入配對碼。碼只能用一次、5 分鐘輪替、連錯 5 次即換碼。
3. 按鍵板出現。左右滑或點下方分頁切換。

動作靠 `osascript` / `open`，只在 macOS 有效。快捷鍵（`keys`）需要在「系統設定 → 隱私權與安全性 → 輔助使用」授權終端機。

## 自訂按鍵

複製 `config.default.json` 到 `~/.a-pad/config.json` 後修改。動作類型：`media`、`volume`、`volume-set`、`mic-toggle`、`app`、`url`、`keys`。
iPad 端只送按鍵 id，實際指令一律由 Mac 端 config 決定。

## 已知限制

- 配色是**佔位色**（集中在 `public/style.css` 的 `:root`），尚未換成傳統色。
- iPad 端用 ES5 + XHR 寫成以相容舊 Safari，但尚未在實機舊 iOS 上測過；只在桌面 Chromium 驗證過畫面。
- `osascript` 動作只在 Mac 上才會真正執行；自動測試用假 runner，未在實機跑過。
- 目前沒有：計時器、天氣、主題切換、自訂圖示。
