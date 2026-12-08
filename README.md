# Shop Clip for Todoist

**English** ・ [日本語](./README.ja.md)

A Chrome extension (Manifest V3) that files a product page from a Japanese shopping site into [Todoist](https://www.todoist.com/) as a tidy task: a short title linked to a clean product URL, with the full product name and the price kept in the description.

Todoist's own extension puts "page title + full URL" in the task name. On an Amazon product page that can exceed Todoist's 500-character limit, and the task is refused. This extension shortens the title instead, and keeps everything else.

> **The extension's interface is Japanese**, and its two shop adapters are Japanese stores (amazon.co.jp, yodobashi.com). Any other page can still be saved, as "page title + link".

- **There is an Android version too**: [`shop-clipper-for-todoist-android`](https://github.com/trackrail-jp/shop-clipper-for-todoist-android) writes tasks in exactly the same format, from Android's share sheet. See [Relation to the Android app](#relation-to-the-android-app).
- Not created by, affiliated with, or supported by Todoist (Doist Inc.).
- License: [MIT](LICENSE)

---

## What it does

| Action | What happens |
|---|---|
| Right click → 「Todoistへすぐ追加」 / **Alt+Shift+T** | Adds the product to your default destination in one step. If a task for the same product already exists, it says so instead of adding a duplicate. |
| Right click → 「Todoistへ追加（登録先を選ぶ）…」 / **Alt+Shift+Y** | Opens a small window — task name, price, project, section, priority, labels, memo — and adds it when you confirm. On success it closes itself after three seconds (paused while the pointer is over 「Todoist で開く」 or the notice), and shows one notice from TrackRail, which you can turn off in the settings. |
| The toolbar icon | The same window. It also works on pages no shop adapter claims, saving them as "page title + link". |

The context menu appears only on supported pages. The keyboard shortcuts work while Chrome has focus.

## Supported shops

| Site | Link it writes | Code block | Per-site label (optional) |
|---|---|---|---|
| Amazon.co.jp | `https://www.amazon.co.jp/dp/{ASIN}` | 【ASIN】 | `Shopping_Amazon` |
| Yodobashi.com | `https://www.yodobashi.com/product/{18 digits}/` | 【商品コード】 | `Shopping_ヨドバシ` |
| anything else | the page URL without tracking parameters and the `#` part (the rest of the query is kept, since many shops name the product there) | — | — |

## The task it writes

The task name is a Markdown link, with the product name shortened to fit:

```text
[USB 3.0 延長ケーブル 1M USB 延長 タイプAオス-タイプAメス USBケーブル データ高速転送5Gbps…](https://www.amazon.co.jp/dp/B0FPCWWBCH)
```

The description is a series of Markdown blocks, one blank line between each:

```text
**【商品名】**
the full product name, not shortened

**【現在価格】**
￥999（2026-09-11 登録時点）

**【ASIN】**
B0FPCWWBCH

**【取込元】**
Chrome拡張（Amazon商品ページ）
```

- The task name shortens the product name to **60 characters** (10–200, configurable) and links it to the normalised product URL. Whatever the input, the name stays within Todoist's 500-character limit.
- A memo typed in the form becomes a 【メモ】 block at the top of the description; nothing is added when it is empty.
- Blocks are "bold label, value on the next line, blank line between blocks", so Todoist's Markdown rendering does not swallow the next heading.
- The duplicate check also searches descriptions for the 【ASIN】/【商品コード】, so a task whose name you rewrote is still found.

## Install

- **Chrome** (Japan only): [Chrome Web Store](https://chromewebstore.google.com/detail/fbnaffheinfffngfmimgelemnmfihdhg).
- **Microsoft Edge** (Japan only): [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/pekcligbeejdbijmbafiafddfoppojbc).
- **Firefox** (140 or newer): [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/shop-clipper-for-todoist/). To try a build from this repository instead, run `npm run package:firefox`, then in Firefox open `about:debugging` → This Firefox → Load Temporary Add-on… and choose `dist/shop-clipper-for-todoist-<version>-firefox.zip`. A temporary add-on is removed when Firefox closes.
- **From this repository**
  1. Get the repository (`git clone`, or Code → Download ZIP).
  2. Open `chrome://extensions` and turn on **Developer mode**.
  3. Choose "Load unpacked" and select the **`extension`** folder.

## First run

1. Open the extension's options page (Details → Extension options).
2. Paste your Todoist API token (Todoist → Settings → Integrations → Developer) and press 接続テスト (test connection).
3. Pick the default project and section, then press 保存 (save) — **until you save, tasks go to the Inbox**.
4. Optionally turn on per-site labels. Labels you want on every task go in 追加ラベル.

Shortcuts can be changed at `chrome://extensions/shortcuts`. Chrome clears an assignment that collides with another extension, so check there if a shortcut does nothing.

## Privacy and data

- It handles only the product name, price, URL and product code of **the page you acted on** (or that page's title and URL), the memo you type, your Todoist API token, and your settings.
- It reads your Todoist projects and sections, and searches for tasks containing the same product code, to fill the form and to warn about duplicates. Neither is stored.
- **It talks to `https://api.todoist.com` and nothing else**, over HTTPS. Nothing is sent to the author or to any third party. No analytics, no third-party ads.
- Since 2.2.0, the window shows one notice from the author (TrackRail) after a task is added, such as a pointer to the Android app. The wording ships inside the extension and is never fetched, and it is never chosen from the page or product you are on. Turn it off under 「4. お知らせ」 in the settings. It never appears in the "add now" notifications.
- The token and the settings live in that Chrome's `chrome.storage.local` only. They are not synced to other devices, and they are deleted with the extension.
- Since 2.1.0 the token is **stored encrypted with AES-GCM**. The key is kept in the same Chrome (the extension's IndexedDB), so this **does not protect the token from anyone who can use this PC, or from malware running on it**. What it does is keep the token from sitting in Chrome's storage files, and in copies or backups of them, as readable text. Do not use the extension in a shared Chrome profile, and if the token may have leaked, issue a new one in Todoist and paste it again.
- The settings page never shows the saved token; it only says that one is saved.
- Products on the supported shops are saved with the normalised product URL. For any other page, tracking parameters (`utm_*`, `fbclid`, `gclid` and the like) and the `#` part are stripped before the URL is saved; the rest of the query is kept, since many shops name the product there (since 2.2.1). No affiliate tags are added.
- Privacy policy: https://trackrail.jp/privacy-shop-clipper-for-todoist/

### Permissions

| Permission | Why |
|---|---|
| `contextMenus` | Show the right-click menu on supported pages |
| `activeTab` / `scripting` | Read the product name, price and URL from the tab you acted on |
| `storage` | Keep the API token (encrypted) and the settings in this Chrome |
| `notifications` | Report the result of "add now" (added / already there) |
| `https://api.todoist.com/*` | Create tasks, read projects and sections |
| `amazon.co.jp` / `yodobashi.com` | Read product details on supported pages |

## Development

Node.js 22.8 or newer. No dependencies.

```text
npm test
```

`node --test` runs `test/*.test.js` and **fails below 90% branch, line and function coverage** for `extension/src` and `scripts`. `popup.js` and `options.js` are screen wiring and are excluded from coverage — they are checked in a real Chrome instead. GitHub Actions runs the tests on Node 22, 24 and 26 for every push.

`npm run package` writes the zip uploaded to the Chrome Web Store and Microsoft Edge Add-ons, and `npm run package:firefox` the one for Firefox Add-ons (`dist/`). Both hold the same files; only `manifest.json` is rewritten for Firefox.

The Japanese [README.ja.md](./README.ja.md) is the reference for development: folder layout, how to add a shop adapter, what to watch when changing settings or shortcuts, and the release procedure.

## Relation to the Android app

The task format lives in two places — in JavaScript here, and in Kotlin in [`shop-clipper-for-todoist-android`](https://github.com/trackrail-jp/shop-clipper-for-todoist-android). **Change one, change the other.** The Android tests assert the very strings this extension's `shorten` and `buildContent` produce.

The Android app starts from the system share sheet rather than a context menu, and resolves Amazon short links (`amzn.asia/d/…`) itself. It cannot read a page, so 【現在価格】 appears only when a price is typed into the form, and 【取込元】 reads `Androidアプリ（…共有）`. The context menu, the keyboard shortcuts and the page reading have no Android equivalent.

## License and trademarks

- [MIT License](LICENSE) © 2026 TrackRail
- Todoist, Amazon.co.jp and Yodobashi.com are trademarks or registered trademarks of their respective owners. This extension is not created by, affiliated with, or supported by those companies.
