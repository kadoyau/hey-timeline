# HEY Calendar for Stream Deck

Stream Deck + のボタン1つとダイヤル1つで、予定タイムラインの表示を試すプラグイン。予定はダミーで、ICS はまだ取らない。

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

`npm run build` は型チェック、プラグインアイコンの生成、`dev.kadoyau.hey-streamdeck.sdPlugin/bin/plugin.js` の作成、タイムライン画像の自己検査を行う。ダイヤル画像の文字は、`/System/Library/Fonts/Supplemental/Arial Unicode.ttf` から `pyftsubset`（`brew install fonttools`）で作った小さなフォント（`bin/timeline-font.ttf`）を使う。全体を毎フレーム読むと描画が約160msかかるため。漢字は `src/render/` に書いた字だけ入るので、ICS の予定名を出す段階で字の集め方を決める必要がある。`@resvg/resvg-js` はバンドルせず、ビルドがプラグイン内の `node_modules` からリポジトリの `node_modules` へリンクする。プラグインのフォルダをリポジトリの外へ移すと、そのリンクは切れる。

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

## まだやらないこと

ICS の URL は、知っている人なら誰でも読める秘密なので、コード、ログ、このリポジトリに書かない。取得も保存もしていない。URL はあとでプロパティインスペクタへ本人が貼る。
