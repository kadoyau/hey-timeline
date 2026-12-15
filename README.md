# HEY Calendar for Stream Deck

Stream Deck + のボタン1つとダイヤル1つで、予定タイムラインの表示を試すプラグイン。予定は HEY CLI（`hey`）から取る。

## 機種

接続中の機種は Stream Deck + （Stream Deck Plus）。根拠は次の2つ。

- `ioreg -p IOUSB -l` に USB 製品名 "Stream Deck Plus"、idVendor 4057（0x0FD9）、idProduct 132（0x84）が出る。`system_profiler SPUSBDataType` には出なかった。
- `defaults read com.elgato.StreamDeck Devices` に `@(1)[4057/132/<シリアル>]`、DeviceName "Stream Deck +" がある。

この機種はキー8（4×2）、ダイヤル4、タッチ画面 800×100（ダイヤル1つあたり 200×100）。寸法は Layouts のリファレンス（https://docs.elgato.com/streamdeck/sdk/references/layouts/）の "Stream Deck +, 200 x 100 px" で確かめた。キー数とダイヤル数は機種の仕様による値で、実機の画面では見ていない。

## ビルド

```sh
cd ~/dev/hey-streamdeck
npm install
npm run build
```

`npm run build` は型チェック、プラグインアイコンの生成、`bin/plugin.js` の作成、テスト（`npm test` と同じ）を行う。`@resvg/resvg-js` と `subset-font`（wasm を読む）はバンドルせず、ビルドがプラグイン内の `node_modules` からリポジトリの `node_modules` へリンクする。プラグインのフォルダをリポジトリの外へ移すと、そのリンクは切れる。

## 実機へ入れる

ここから下は、まだ実行していない。Stream Deck の Plugins フォルダへリンクし、プラグインを起動する。

```sh
npx --yes -p @elgato/cli@1.10.7 streamdeck link dev.kadoyau.hey-streamdeck.sdPlugin
npx --yes -p @elgato/cli@1.10.7 streamdeck restart dev.kadoyau.hey-streamdeck
```

`link` は `~/Library/Application Support/com.elgato.StreamDeck/Plugins/` に、このプラグインフォルダへのシンボリックリンクを作る。`restart` は Stream Deck が止まっていれば起動し、`streamdeck://plugins/restart/dev.kadoyau.hey-streamdeck` を開く。マニフェストの Node.js は 24 なので、初回起動で Stream Deck が Node.js 24 を Application Support に取る可能性がある。今入っているのは 20.20.2 だけ。

`streamdeck dev` は実行しない。これは `defaults write com.elgato.StreamDeck developer_mode -bool YES` でアプリの設定を変える。

起動したら、Stream Deck アプリでカテゴリ「HEY Calendar」から次を置く。

- キーに「いま」。ブロックが横へ流れる。
- ダイヤルに「タイムライン」。200×100 の枠に予定が横に並ぶ。時計回りで先の時間、反時計回りで前の時間へ動く。1目盛り30分で、速く回すと60分、120分に増える。押し込むか、「いま」のキーを押すと、現在に戻る。タッチ画面をタップすると、HEY のカレンダー（https://app.hey.com/calendar/）を既定のブラウザで開く。短い予定も最小幅（16px）で描き、名前は入る分の頭の字だけを出す。中央の線にかかる予定（無ければ一番近い予定）は、白い縁取りをつけ、下の帯に名前と時刻（例 14:00–14:15）を大きく出す。右上に、見ている位置の日付（例: 12月15日(火)）を出す。見ている時刻の線は左寄りで、約36分前から2時間24分先までが見える。背景はダーク。

どちらのプロパティインスペクタにも「1秒あたりの更新」があり、5、10、15、30 から選ぶ。未設定のときは 10。公式の目安は毎秒10回までで、15 と 30 は取りこぼしを見るための値。

出典: Plugin Guidelines（https://docs.elgato.com/guidelines/stream-deck/plugins/）に、キーもタッチ画面も「プログラムからの呼び出しは最大で毎秒10回」とある（2026-12-15 に確認）。setFeedback と setImage の個別の上限や、超えたときの挙動は、SDK の文書に書かれていない。

## ログ

プラグインの作業ディレクトリにある次のファイルに、1秒ごとに1行出る。

```text
dev.kadoyau.hey-streamdeck.sdPlugin/logs/dev.kadoyau.hey-streamdeck.0.log
```

`sent` は `setImage` または `setFeedback` を送り終えた回数。`skipped` は、前の描画か送信が終わっていない間に来たフレームを捨てた回数。`renderMs` と `maxRenderMs` はその1秒の描画時間の合計と最大。`sendMs` と `maxSendMs` は SDK が WebSocket へ渡すまでの時間で、LCD に映った時刻ではない。画面の遅れは実機を見る。`bytes` は最後に送った画像文字列の長さ。`rotates` はダイヤルを回した回数。`offsetMin` はタイムラインのずれ（分）。設定オブジェクトは出さない。

## 見た目

色、文字の大きさ、動く速さは叩き台。HEY のサイトから画像やロゴは写していない。$A0 は全面の pixmap の上にタイトルと 136×54 の pixmap が載るので、枠いっぱいに描くために `layouts/timeline.json` の単一 pixmap を使っている。

## 予定の取り方（HEY CLI）

`hey event week <日付> --json` を、`child_process` で呼ぶ。HEY で表示にしているカレンダー全部が対象で、HEY に連携した外部カレンダー（iCloud など）も含まれる。繰り返しは HEY が展開した行で返る。

- `hey` の絶対パスは `src/calendar/hey.ts` の `HEY_COMMAND`（`~/.local/bin/hey`）1か所。Stream Deck が起動するプラグインの PATH は `/usr/bin:/bin:/usr/sbin:/sbin` だけなので、PATH には頼らない。
- 認証は `hey auth login` の OAuth で、トークンはキーチェーンにある。プラグイン側に秘密の値は無い。`hey auth status` が失敗するなら、先に端末で `hey auth login`。
- 前12時間〜後24時間が週をまたぐので、両端の日が属する週を取る（1〜2回の呼び出し、1回約0.5秒、約0.5MB）。
- 取得の間隔は 1、5、10、15 分（初期値 5）。タイムアウトは20秒。出力は形式を検査し、想定と違えば失敗として扱う。
- 失敗したら前回の予定を出し続け、ダイヤルに「! 古い」、キーに橙の「!」を出す。1分後に取り直す。最初から失敗なら「取得失敗」。
- ログに出るのは成否、件数、時間、失敗の種類（`exit 1`、`timeout`、`format`、`spawn` など）だけ。予定の件名やカレンダー名は出さない。
- 終日の印は出力に無いので、日本時間の0時始まりで長さが24時間の整数倍なら終日とみなす。
- 旧版が保存した ICS の URL は、起動時にグローバル設定から消す。
- 予定名の文字は、取得のたびに、その字だけのフォントを実行時に作る（`src/calendar/font.ts`、`subset-font`）。元は Arial Unicode。字が増えたときだけ作り直す。元のフォントに字形が無い字（全角のかっこなど）は空白になる。
- ダイヤルは前12時間、後24時間まで動く。

## テスト

```sh
npm test
```

`hey` の出力はコード内で作った架空の予定（`src/test/fixture.ts`）。`hey` の呼び出しは、一時ディレクトリの偽のシェルスクリプトで試す。本物の `hey` は呼ばない。
