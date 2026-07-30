# 115.2.10 超級工具包

這是一個專屬您的字體展示與轉換工具。您可以一次預覽所有字體，並將喜歡的樣式存為圖片。

## 1. 如何開始使用 (日常操作)

1.  **開啟網頁**:
    *   找到專案資料夾中的 `index.html` 檔案。
    *   直接雙擊開啟，或者右鍵選擇用 Chrome / Safari 開啟。

2.  **操作介面**:
    *   **文字輸入框**: 在最上方輸入您想要轉換的文字 (支援多行)。
    *   **控制列**:
        *   **大小**: 調整字體大小。
        *   **行距**: 調整行與行之間的距離。
        *   **顏色**: 點擊顏色框選擇文字顏色。
        *   **透明背景**:
            *   ✅ **打勾**: 背景是透明的 (適合做設計素材、貼圖)。
            *   ⬜ **不打勾**: 背景是白色的 (適合直接傳送分享)。

3.  **預覽與下載**:
    *   下方會列出所有已安裝字體的預覽卡片。
    *   看到喜歡的效果，點擊卡片下方的藍色 **「下載圖片」** 按鈕即可儲存。

---

## 1.1 AI 圖文編輯（獨立介面）

這是另一個獨立頁面：`ai_editor.html`。它提供三種模式（在右側的「模式」下拉選單切換）：

* **內建自動（不用金鑰）**：直接產生 1~4 個排版方案，適合先快速出圖。
* **本機 AI（不用金鑰，但要先安裝）**：AI 在你的電腦上跑，不用金鑰，也不會把圖片送到外面（需要先裝一個本機 AI 程式）。
* **雲端 AI（需要金鑰）**：效果通常最好，但需要金鑰（可放在環境變數，不一定要在網頁輸入）。

因為這個頁面需要透過「本機後台」處理，所以要先啟動本機伺服器：

1.  **啟動本機伺服器**:
    ```bash
    cd /Users/yujunwei/Projects/115.2.10 超級工具包
    python3 ai_server.py
    ```

2.  **快速啟動（建議）**:
    * 直接雙擊 `start.command`（會自動在背景啟動後台 + 開瀏覽器）

3.  **開啟 AI 編輯器**:
    * 在瀏覽器開啟：`http://127.0.0.1:8787/ai_editor.html`
    * 若 `8787` 被占用，啟動器會自動改用 `8788~8795`

4.  **使用方式**:
    * 預設建議先用「內建自動（不用金鑰）」試流程。
    * 如果你選「雲端 AI（需要金鑰）」：
      * 方式 A：在終端機設定環境變數
        ```bash
        export OPENAI_API_KEY="你的金鑰"
        python3 ai_server.py
        ```
      * 方式 B：在頁面中輸入金鑰（只會送到本機 localhost）

---

## 1.2 圖文編輯（整合在 index.html，不需後台）

在 `index.html` 的上方分頁中，點選 **「圖文編輯」** 即可使用整合編輯器：

* 支援多個文字圖層、拖曳移動、對齊、描邊、陰影、底板、旋轉、透明度、字距、行距等
* 右側可 **匯出/匯入 JSON**（可用於把目前版面狀態交給 AI 修改後再貼回來）
* 文字輸入區提供 **「去除標點」** 勾選（需要時再勾）
* 圖片優化提供「亮度 / 對比 / 銳化」與「一鍵清晰化（非 AI）」建議值

> 注意：真正的「超解析度/把模糊變高清」通常需要 AI 模型運算；目前內建的是傳統影像處理（效果有限，依素材差異很大）。

---

## 1.3 批次操作網頁版 ChatGPT 產圖（逐條送出＋下載命名）

新增腳本：`batch_chatgpt_web_image.py`  
用途：把多條「檔名 + prompt」依序送進網頁版 ChatGPT，等每張圖生成完成後自動下載，再跑下一條。

### 先安裝（只要第一次）

```bash
cd /Users/yujunwei/Projects/115.2.10 超級工具包
python3 -m pip install playwright
python3 -m playwright install chromium
```

### 準備任務清單

可參考：`examples/chatgpt_image_jobs.txt`

格式（每行一條）：

```txt
檔名.png|你的圖片生成指令
```

### 執行

```bash
cd /Users/yujunwei/Projects/115.2.10 超級工具包
python3 batch_chatgpt_web_image.py \
  --input examples/chatgpt_image_jobs.txt \
  --output-dir images/chatgpt_batch \
  --new-chat-on-start
```

### 實際流程

1. 開啟 ChatGPT 網頁（使用本機瀏覽器 profile，登入狀態可保留）
2. 逐條貼 prompt
3. 等待圖片生成完成
4. 下載圖片並存成你指定檔名
5. 繼續下一條直到全部完成

### 你可能會用到的參數

* `--gen-timeout 240`：單張最長等待秒數
* `--continue-on-error`：某一條失敗時繼續跑後面
* `--headless`：背景執行（不開視窗）
* `--browser-channel ""`：不用 Chrome channel，改用 Playwright 預設 Chromium
* `--no-ensure-image-mode`：若你的介面找不到「圖片模式」按鈕，可關閉自動切換

---

## 1.4 圖片/影片風格分析（可給外部 AI 直接調用）

新增腳本：`analyze_media_style.py`  
用途：離線分析本機圖片與影片，輸出完整 JSON（風格標籤、優缺點、建議、分數、外部 AI 請求格式）。

### 快速使用

```bash
cd /Users/yujunwei/Projects/115.2.10 超級工具包

# 單張圖片
python3 analyze_media_style.py images/output_senty.png --output /tmp/media_intel.json

# 資料夾（含子目錄）
python3 analyze_media_style.py /path/to/assets --recursive --output /tmp/media_intel.json

# 影片（取樣 12 幀）
python3 analyze_media_style.py /path/to/video.mp4 --video-samples 12 --output /tmp/media_intel.json

# 另外輸出「外部 AI 請求專用 JSON」
python3 analyze_media_style.py /path/to/assets --recursive \
  --output /tmp/media_intel.json \
  --ai-request-output /tmp/media_ai_requests.json
```

### 主要輸出欄位

* `results[].metrics`：技術分析指標（亮度、對比、銳利、噪點、構圖、色彩等）
* `results[].analysis`：風格標籤、優點、缺點、改善建議
* `results[].style_signature`：12 維風格指紋（可做相似度比對/聚類）
* `results[].external_ai_request`：可直接丟給外部 LLM 的請求模板與回傳 JSON 結構
* `ai_call_guide`：整體串接流程說明

> 另外，網頁版側邊欄也新增了 **「圖片工具 > 媒體智慧分析」**，可直接在瀏覽器上傳圖片/影片做分析與匯出 JSON。

## 2. 如何新增字體 (維護操作)

如果您下載了新的字體檔案 (例如 `新字體.ttf`)，請依照以下步驟把它加入系統：

1.  **放入檔案**:
    *   將 `.ttf` 字體檔案放入專案中的 `fonts/` 資料夾。

2.  **更新系統**:
    *   開啟終端機 (Terminal)。
    *   輸入以下指令並按下 Enter：
        ```bash
        cd /Users/yujunwei/Projects/115.2.10 超級工具包
        python3 update_web_tool.py
        ```
    *   看到 "Generated fonts.js" 表示成功。

3.  **重整網頁**:
    *   回到瀏覽器，重新整理 `index.html` 頁面，新字體就會出現了！

---

## 3. 常見問題

*   **為什麼有些字體顯示不出來？**
    *   請確認字體檔案是否真的在 `fonts/` 資料夾內。
    *   有些字體檔案可能損壞，或是瀏覽器不支援該格式。
*   **如何一次產生所有圖片？**
    *   如果您想要一次獲得所有字體的圖片，可以點擊網頁上方的 **「全部重新產生」** 按鈕 (這只會刷新預覽)，或是執行 Python 腳本 `python3 generate_image.py` 來批量生成檔案到 `images/` 資料夾。
