# HEY Calendar for Stream Deck

Stream Deck + のボタン1つとダイヤル1つで、予定タイムラインの表示を試すプラグイン。予定は HEY の ICS フィードから取る。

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
- ダイヤルに「タイムライン」。200×100 の枠に予定が横に並ぶ。時計回りで先の時間、反時計回りで前の時間へ、1目盛り15分動く。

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

## ICS の設定

プロパティインスペクタ（キーまたはダイヤルを選ぶと右に出る）の「ICS の URL」に、HEY の ICS フィードの URL を貼る。`webcal://` で始まっていてもよい。グローバル設定に入るので、キーとダイヤルのどちらかに貼れば両方に効く。取得の間隔は 5、10、15 分から選ぶ（初期値 10）。

- URL は知っている人なら誰でも読める秘密の値。コード、ログ、このリポジトリに書かない。入力欄は伏せ字。グローバル設定は Stream Deck アプリが自分の保存先に平文で持つ。
- ログに出るのは取得の成否、件数、時間、失敗の種類（http 404、timeout、network など）だけ。
- 取得に失敗したら前回の予定を出し続け、ダイヤルに「! 古い」、キーに橙の「!」を出す。2分後に取り直す。最初から失敗したら「取得失敗」。
- https だけ取得する（試験用に 127.0.0.1 と localhost の http も可）。
- 表示は Asia/Tokyo。終日、時刻つき、繰り返し（RRULE、EXDATE、変更した回）に対応する。
- 予定名の文字は、取り込むたびに、その字だけのフォントを実行時に作る（`src/calendar/font.ts`、`subset-font`）。元は Arial Unicode。字が増えたときだけ作り直す。作る時間は数十ms、描画は1フレーム数ms。元のフォントに字形が無い字（全角のかっこなど）は空白になる。
- ダイヤルは前12時間、後24時間まで動く。

## テスト

```sh
npm test
```

ダミーの ICS はコード内で作る（`src/test/fixture.ts`）。取得のテストは 127.0.0.1 の一時サーバを使い、本物の URL は使わない。
