# ショップクリップ for Todoist

**日本語** ・ [English](./README.md)

> GitHub の入口に出る [`README.md`](./README.md) は英語の概要（使い方・対応サイト・データの扱い・開発）です。**フォルダ構成・対応サイトの追加手順・変えるときに気をつけること・リリース手順は、このファイルが正本**で、英語版には載せていません。

買物サイトの商品ページを、**短い件名と商品リンク**で Todoist に登録する Chrome 拡張です。
Todoist 公式拡張の右クリック追加は「ページタイトル＋長い URL」を件名にするため、Amazon の商品ページでは件名の上限（500 字）を超えて登録できないことがあります。本拡張は件名を短くまとめ、商品名の全文や価格は説明欄に残します。

- **Android 版もあります**: [`trackrail-jp/shop-clipper-for-todoist-android`](https://github.com/trackrail-jp/shop-clipper-for-todoist-android) — Android の「共有」から**同じ書式で**登録します（下の「Android 版との関係」）。
- 本拡張は Todoist（Doist Inc.）が作成・提携・サポートするものではありません。
- ライセンス: [MIT](LICENSE)

---

## できること

| 操作 | 動き |
| --- | --- |
| 右クリック →「Todoistへすぐ追加」／ **Alt+Shift+T** | 既定の登録先へ 1 回で登録。同じ商品のタスクが既にあれば登録せずに知らせる |
| 右クリック →「Todoistへ追加（登録先を選ぶ）…」／ **Alt+Shift+Y** | 小さな画面で件名・価格・プロジェクト・セクション・優先度・ラベル・メモを確認してから登録。**登録に成功すると 3 秒で自動的に閉じる**（「Todoist で開く」とお知らせにマウスを載せている間は止まる）。登録後の画面に「TrackRail からのお知らせ」を 1 件出す（設定でオフにできる） |
| ツールバーのアイコン | 上と同じ画面。対応サイト以外のページも「ページ名＋URL」で登録できる |

右クリックメニューは対応サイトのページだけに出ます。キーボードショートカットは Chrome を操作しているときだけ効きます。

## 対応サイト

| サイト | 登録する URL | 説明欄のコード | サイト別ラベル（任意） |
| --- | --- | --- | --- |
| Amazon.co.jp | `https://www.amazon.co.jp/dp/{ASIN}` | 【ASIN】 | `Shopping_Amazon` |
| ヨドバシ.com | `https://www.yodobashi.com/product/{18桁}/` | 【商品コード】 | `Shopping_ヨドバシ` |
| それ以外のページ | ページの URL から追跡用のパラメータと `#` 以降を除いたもの（商品をクエリで指すサイトがあるので、ほかのクエリは残す） | — | — |

## 登録される形式

```
件名   : [USB 3.0 延長ケーブル 1M USB 延長 タイプAオス-タイプAメス USBケーブル データ高速転送5Gbps…](https://www.amazon.co.jp/dp/B0FPCWWBCH)
説明欄 : **【商品名】**
         （商品名の全文）

         **【現在価格】**
         ￥999（2026-09-11 登録時点）

         **【ASIN】**
         B0FPCWWBCH

         **【取込元】**
         Chrome拡張（Amazon商品ページ）
```

- 件名は商品名を **60 字**（設定で 10〜200 字）で短くし、正規化した商品 URL へのリンクにします。どんな入力でも件名は 500 字以内に収めます
- 「登録先を選ぶ」画面でメモを書くと、説明欄の先頭に **【メモ】** が入ります（空なら何も足しません）
- 説明欄は、ラベルを太字・値を次の行・ブロックの間に空行、の形です（Todoist の Markdown 表示で見出しが崩れないように）
- 重複の確認は、説明欄の【ASIN】/【商品コード】も対象にします（件名を書き換えたタスクも見つかります）

## インストール

- **Chrome（日本のみ）**: [Chrome ウェブストア](https://chromewebstore.google.com/detail/fbnaffheinfffngfmimgelemnmfihdhg)から入れます
- **Microsoft Edge（日本のみ）**: [Microsoft Edge アドオン](https://microsoftedge.microsoft.com/addons/detail/pekcligbeejdbijmbafiafddfoppojbc)から入れます
- **Firefox（140 以上）**: [Firefox アドオン](https://addons.mozilla.org/ja/firefox/addon/shop-clipper-for-todoist/)から入れます。このリポジトリの版を試すときは `npm run package:firefox` で作った `dist/shop-clipper-for-todoist-<版>-firefox.zip` を、Firefox の `about:debugging` →「この Firefox」→「一時的なアドオンを読み込む」で選びます（一時的なアドオンは Firefox を閉じると消えます）
- **開発版（このリポジトリから）**
  1. このリポジトリを取得する（`git clone` または「Code → Download ZIP」）
  2. Chrome で `chrome://extensions` を開き、右上の「デベロッパー モード」をオンにする
  3. 「パッケージ化されていない拡張機能を読み込む」で **`extension`** フォルダを選ぶ

## はじめの設定

1. 拡張の「詳細」→「拡張機能のオプション」を開く
2. Todoist の **設定 → 連携機能 → 開発者** にある API トークンを貼り付けて「接続テスト」
3. 既定の登録先（プロジェクト・セクション）を選んで「保存」 — **保存するまではインボックスに登録します**
4. 必要なら「サイト別のラベルを付ける」をオンにする（上の表のラベルが付きます）。どのサイトでも付けたいラベルは「追加ラベル」に書きます

キーボードショートカットは `chrome://extensions/shortcuts` で変更できます。ほかの拡張と同じキーだと Chrome が割り当てを空にすることがあるので、そこで確認してください。

## データの扱い

- 本拡張が扱うのは、**利用者が操作したページ**の商品名・価格・URL・商品コード（またはページのタイトルと URL）、利用者が入力したメモ、Todoist の API トークン、設定だけです
- 登録先の一覧と重複の確認のために、Todoist からプロジェクト・セクションの一覧と、同じ商品コードを含むタスクを読み込みます（表示に使うだけで保存しません）
- 送信先は **Todoist の API（`https://api.todoist.com`）だけ**で、HTTPS で送ります。開発者のサーバーや第三者には送りません。アクセス解析・第三者の広告は使いません
- 「登録先を選ぶ」画面で登録を終えたあとに、開発者（TrackRail）からのお知らせを 1 件表示します（2.2.0 から）。文言は拡張に含まれていて外部から読み込まず、表示しているページや商品の情報で内容を選びません。設定画面の「4. お知らせ」でオフにできます。「すぐ追加」の通知には出しません
- API トークンと設定は、その PC の Chrome の中（`chrome.storage.local`）にだけ保存され、他の端末へは同期されません。拡張を削除すると消えます
- API トークンは **AES-GCM で暗号化して**保存します（2.1.0 から）。ただし、暗号の鍵も同じ Chrome の中（拡張の IndexedDB）にあるため、**この PC を操作できる人やマルウェアからは守れません**。守れるのは、Chrome の保存ファイルやそのコピー・バックアップに、トークンが読める形で残らないことまでです。共用の Chrome では使わず、漏れたおそれがあるときは Todoist で API トークンを再発行して貼り直してください
- 設定画面は、保存済みのトークンを表示しません（「保存済み」とだけ出します）
- 対応サイトの商品は、正規化した商品 URL で登録します。それ以外のページは、URL から追跡用のパラメータ（`utm_*`・`fbclid`・`gclid` など）と `#` 以降を取り除いて登録します（商品をクエリで指すサイトがあるので、ほかのクエリは残します。2.2.1 から）。アフィリエイトのタグなどは付けません
- プライバシーポリシー: https://trackrail.jp/privacy-shop-clipper-for-todoist/

### 権限の用途

| 権限 | 用途 |
| --- | --- |
| `contextMenus` | 対応サイトのページの右クリックにメニューを出す |
| `activeTab` / `scripting` | 利用者が操作したタブから、商品名・価格・URL を読み取る |
| `storage` | API トークン（暗号化したもの）と設定をこの Chrome の中に保存する |
| `notifications` | 「すぐ追加」の結果（追加した・既にある）を知らせる |
| `https://api.todoist.com/*` | タスクを作る・プロジェクトとセクションの一覧を読む |
| `amazon.co.jp` / `yodobashi.com` | 対応サイトのページで商品情報を読む |

---

## 開発

Node.js 22.8 以上（依存パッケージなし）。

```
npm test
```

- `node --test` で `test/*.test.js` を実行し、`extension/src` と `scripts` の**分岐・行・関数カバレッジが 90% 未満なら失敗**します
- `popup.js` / `options.js` は画面の配線なのでカバレッジの対象外です（`test/ui.test.js` がテキストとして一部を検査）。画面の動きは実際の Chrome で確認してください
- `test/manifest.test.js` は、手で書く `manifest.json` と実装の食い違い（ショートカット名・対応サイトの権限・版）を検査します
- `manifest.json` の `key` は、パッケージ化されていない開発版の拡張 ID を固定する公開鍵です（2.1.1 から）。これが無いと ID はフォルダの場所で決まり、ID が変わるとトークン・設定・ショートカットが引き継がれません。`key` を消したり変えたりしても同じことが起きるので、`test/manifest.test.js` が ID を検査します
- `test/encoding.test.js` は、テキストファイルが UTF-8・LF・BOM なしであることを検査します
- GitHub Actions で push のたびに Node 22 / 24 / 26 のテストが走ります

### フォルダ構成

```
extension/            … Chrome に読み込むのはここだけ
  manifest.json
  icons/
  src/
    lib.js            … 件名・説明欄などの純粋関数（サイト非依存）
    sites/            … サイトアダプタ（サイト固有の知識はここだけ）
      index.js        …   レジストリ
      amazon.js
      yodobashi.js
    todoist.js        … Todoist API v1 クライアント
    extract.js        … ページから情報を読む関数（executeScript で注入）
    core.js           … 設定・下書き・重複確認・すぐ追加
    secret.js         … API トークンの暗号化・復号（AES-GCM）
    keystore.js       … 暗号の鍵を拡張の IndexedDB に置く
    background.js     … 右クリックメニュー・ショートカット（サービスワーカー）
    notices.js        … 完了画面のお知らせ（文言と日替わりの選び方だけ）
    popup.html / .js  … 登録先を選ぶ画面
    options.html / .js… 設定画面
    ui.css
scripts/
  package.js          … ストアに上げる zip を作る（npm run package。Firefox 用は npm run package:firefox）
test/                 … Node 組み込みテストランナー用
```

### 対応サイトを追加するとき

1. `extension/src/sites/<id>.js` を `amazon.js` / `yodobashi.js` と同じ形で作る
2. `extension/src/sites/index.js` の `SITES` に足す（右クリックメニューの対象 URL はここから作られる）
3. ⚠️ **`extension/manifest.json` の `host_permissions` にそのサイトを手で足す**（ここだけは自動で作れない）。`version` も上げる
4. `test/sites.test.js` にテストを足し、`test/helpers.js` に実際のページで測った値を置く
5. この README の対応サイト表を更新する

- `extractSpec` はページの中へ注入されるので**プレーンなデータだけ**にする（正規表現や関数は渡らない）。正規表現が要る処理は `codeFromUrl` / `cleanPageTitle` に書く

### 変えるときに気をつけること

- **設定の既定値を変えるときは**、`lib.js` の `SETTINGS_VERSION` を上げ、`LEGACY_DEFAULTS` に旧い既定値を書く。保存済みの値は既定値より強いので、書かないと「既定を変えても効かない」ことになる
- **設定の項目を足すときは**、`options.js` の `save()` が渡す `patch` に必ず入れる。`normalizeSettings` は渡されなかった項目を既定値で埋めるので、入れないと、ほかの設定を保存しただけで既定値に戻る（`showNotices` は `test/ui.test.js` が検査）
- **お知らせ（`notices.js`）は**、ストアの規約で許される形に限る（`test/notices.test.js` が検査）
  - 出すのは「登録先を選ぶ」画面の完了画面だけ。Chrome の通知には出さない。インストールや更新のときにページを開かない
  - 表示しているページや商品の情報で選ばない（日付で選ぶ）。文言は拡張に同梱し、外から読み込まない
  - つなぎ先は https だけ。追跡用のパラメータやアフィリエイトのコードを付けない。Amazon などのリンクが主体のページへはつながない
  - 寄付のリンクは拡張の中に置かない（寄付は README の GitHub Sponsors だけ）。ストアの申告は非トレーダーで、トレーダーにすると氏名・住所が掲載ページに公開されるため（2026-10-14 決定）
  - レビューや評価への見返りを書かない
- **API トークンを平文で保存しない**。保存と読み込みは `core.js` の `saveSettings` / `loadSettings` だけを通す（`secret.js` で暗号化し、鍵は `keystore.js` が IndexedDB に置く）。`chrome.storage` のキーは `tokenSealed`。`token` は 2.0.0 以前の平文で、読み込み時に暗号化して消す
- **設定画面にトークンを戻さない**（`test/ui.test.js` が検査）。暗号化について書くときは、効き目の限界（鍵も同じ PC の中）を必ず並べて書く
- **ショートカットを増やす・名前を変えるときは**、`manifest.json` の `commands` と `background.js` の `COMMAND_*` を揃える（`test/manifest.test.js` が検査する）。Chrome の予約コマンド `_execute_action` は使わない（`chrome://extensions/shortcuts` に何のキーか分からない名前で出る）
- **説明欄の書式は**、ブロックの間の空行を落とさない・`- ` の箇条書きにしない（Todoist の表示で次の見出しが前のブロックに吸い込まれる）
- `contextMenus.create` / `update` は必ずコールバックを渡して `runtime.lastError` を読む（読まないと「Unchecked runtime.lastError」が出る）
- **Firefox**: コードは Chrome と同じものが動く（Firefox は `chrome.*` も Promise で返す。`background.js` はサービスワーカーではなく、バックグラウンドのスクリプトとして動く）。Firefox だけの設定は `scripts/package.js` の `FIREFOX` に置き、`manifest.json` には書かない（Chrome の zip を変えないため）。アドオンの ID `shop-clipper-for-todoist@trackrail.jp` は、AMO に出した後は変えられない
  - **Todoist に送るものを変えたら `FIREFOX.dataCollection` も直す**。Firefox はインストールの画面に出す。今は認証情報（API トークン）・閲覧の履歴（ページの URL）・ウェブサイトの内容（商品名・価格）で、Chrome ウェブストアと Edge の申告と同じ
  - Firefox には `storage.local.setAccessLevel` が無い（Firefox 161 で確かめた）。`restrictStorage` は警告を出して続ける。この拡張はコンテンツスクリプトを置かないので、困ることはない（トークンは暗号化してある）
  - Firefox の利用者は、サイトへのアクセスを後から外せる。Todoist の API は拡張からの呼び出しを受け付ける（CORS。2026-12-02 に確かめた）。外したときにページを読むのは、ツールバー・右クリック・ショートカットで操作したときの `activeTab` で足りる見込みなので、アクセスを求め直す作りは入れていない（作者が Firefox で確かめる）

### リリース

1. `manifest.json` と `package.json` の `version` を揃えて上げる（`test/manifest.test.js` が一致を検査）。変更点は [CHANGELOG.md](CHANGELOG.md) に書く
2. `npm test` のあと `npm run package` で `dist/shop-clipper-for-todoist-<version>.zip` を作り、その zip をストアへ上げる
   - 中身は `extension` フォルダの中身だけ（`manifest.json` が zip の直下）。テスト・README・docs は入らない
   - `manifest.json` は `key` を外して入れる（ストアは `key` 入りの manifest を受け付けない。ストアの版の ID はストアが決める）。ほかのファイルはそのまま入る
   - zip の中の区切りは必ず `/`。Windows PowerShell 5.1 の `Compress-Archive` は `\` で書くことがあるので使わない
   - ファイルの並びと日時を固定しているので、同じソースからは同じ zip ができる（依存パッケージなし・`node:zlib` だけ）
3. Firefox 用は `npm run package:firefox` で `dist/shop-clipper-for-todoist-<version>-firefox.zip` を作る。中のファイルは 2. の zip と同じで、`manifest.json` だけを組み替える（`key` と `minimum_chrome_version` を外し、`background` の `service_worker` を `scripts` にし、`browser_specific_settings`〔アドオンの ID・Firefox 140 以上・Android 142 以上・送るデータの申告〕を足す）。出す前に Mozilla の addons-linter でエラー 0・警告 0 を確かめる

---

## Android 版との関係

スマートフォンでも同じ形で貯められるように、**Android 版**を別リポジトリで公開しています。

- リポジトリ: [`trackrail-jp/shop-clipper-for-todoist-android`](https://github.com/trackrail-jp/shop-clipper-for-todoist-android)（MIT・Kotlin＋Jetpack Compose）
- 入口は Android の**共有**。Amazon アプリ・ヨドバシ アプリ・Chrome などから共有すると、同じ件名・説明欄の書式で Todoist に登録します
- 対応サイト・件名の短縮・説明欄のブロック・重複の確認は本拡張と同じ仕様。Amazon の短縮 URL（`amzn.asia/d/…`）は Android 版が自分で解決します（拡張はページの URL を直接読むので不要）
- 右クリックメニュー・ショートカット・ページの読み取りは Android 版にはありません。価格は**手で入れたときだけ**【現在価格】が出ます。【取込元】は `Androidアプリ（…共有）`

⚠️ **件名と説明欄の書式は、本拡張（JavaScript）と Android 版（Kotlin）の両方にあります。片方を変えたら、もう片方も直してください。** Android 版のテストは、本拡張の `shorten`／`buildContent` が返すのと同じ文字列を期待値に置いています。ファイル単位の対応表は Android 版の [`README.ja.md`](https://github.com/trackrail-jp/shop-clipper-for-todoist-android/blob/main/README.ja.md) にあります。

---

## ライセンス・商標

- [MIT License](LICENSE) © 2026 TrackRail
- Todoist、Amazon.co.jp、ヨドバシ.com は、それぞれの権利者の商標または登録商標です。本拡張はこれらの会社とは関係がなく、各社が作成・提携・サポートするものではありません
