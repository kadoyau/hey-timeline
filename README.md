# HEY Timeline

Stream Deck + のキーとダイヤルに、HEY のカレンダーの予定を出す Stream Deck プラグイン。

- キー「いま」: 今の予定（無ければ次の予定）の名前と残り時間、現在時刻、前後の予定の帯。
- ダイヤル「タイムライン」: 画面（200×100）に予定を横に並べる。ダイヤルを回すと前後に動く。

**37signals / HEY とは無関係の非公式ツールです。** HEY のロゴや画像は使っていません。

> HEY is a trademark of 37signals, LLC. This project is not affiliated with, endorsed by, or sponsored by 37signals.
>
> HEY は 37signals, LLC の商標です。このプロジェクトは 37signals と提携しておらず、37signals の承認やスポンサーを受けたものではありません。Stream Deck は Corsair Memory, Inc.（Elgato）の商標です。

## 前提

- Mac と、**Stream Deck +**（キー8、ダイヤル4、タッチ画面 800×100）。
- **Stream Deck アプリ**（7.1 以上。作者は 7.6）。プラグインの Node.js 24 は、アプリが初回の起動で自動で取る。
- **HEY CLI**（`hey`、作者は 1.4.0）を `~/.local/bin/hey` に入れ、`hey auth login` でログインしておく。予定はここから取る。パスを変えるなら `src/calendar/hey.ts` の `HEY_COMMAND`。
- ビルドに Node.js 24 以上と npm。

## ビルド

```sh
git clone https://github.com/kadoyau/hey-timeline.git
cd hey-timeline
npm install
npm run build
```

`npm run build` は型チェック、プラグインアイコンの生成、`dev.kadoyau.hey-streamdeck.sdPlugin/bin/plugin.js` の作成、テスト（`npm test` と同じ）を行う。`@resvg/resvg-js` と `subset-font`（wasm を読む）はバンドルせず、ビルドがプラグイン内の `node_modules` からリポジトリの `node_modules` へリンクする。プラグインのフォルダをリポジトリの外へ移すと、そのリンクは切れる。

## Stream Deck に入れる

```sh
npx --yes -p @elgato/cli@1.10.7 streamdeck link dev.kadoyau.hey-streamdeck.sdPlugin
npx --yes -p @elgato/cli@1.10.7 streamdeck restart dev.kadoyau.hey-streamdeck
```

`link` は `~/Library/Application Support/com.elgato.StreamDeck/Plugins/` に、このプラグインフォルダへのシンボリックリンクを作る。`restart` は、Stream Deck が止まっていれば起動し、`streamdeck://plugins/restart/...` を開く。

`streamdeck dev` は使わない。`defaults write com.elgato.StreamDeck developer_mode -bool YES` でアプリの設定を変えるため。

Stream Deck アプリでカテゴリ「HEY Timeline」を開き、「いま」をキーに、「タイムライン」をダイヤルに置く。

マニフェスト（表示名、カテゴリ、プロパティインスペクタのパス）を変えたときは、Stream Deck アプリが読み直すまで反映されない。アプリを終了して起動し直す。

### フォルダ名を変えるとき

`link` が作るのは、フォルダの絶対パスへのシンボリックリンク。フォルダを動かすと切れる。

```sh
rm ~/Library/Application\ Support/com.elgato.StreamDeck/Plugins/dev.kadoyau.hey-streamdeck.sdPlugin
mv <旧フォルダ> <新フォルダ>
cd <新フォルダ> && npx --yes -p @elgato/cli@1.10.7 streamdeck link dev.kadoyau.hey-streamdeck.sdPlugin
```

UUID（`dev.kadoyau.hey-streamdeck`）は変えない。変えると、置いたアクションの設定が失われる。

## 操作

- ダイヤルを回す: 時計回りで先の時間、反時計回りで前の時間へ動く（前12時間、後24時間まで）。1目盛り30分で、速く回すと60分、120分に増える。
- ダイヤルを押し込む、または「いま」のキーを押す: 現在に戻る。
- ダイヤルの画面をタップ: HEY のカレンダー（https://app.hey.com/calendar/）を既定のブラウザで開く。

プロパティインスペクタで、予定の取得間隔（1、5、10、15 分。初期値 5）と、1秒あたりの更新（5、10、15、30。初期値 10）を選べる。

## 予定の取り方（HEY CLI）

`hey event week <日付> --json` を `child_process` で呼ぶ。HEY で表示にしているカレンダー全部が対象で、HEY に連携した外部カレンダー（iCloud など）も含まれる。繰り返しは HEY が展開した行で返る。

- 前12時間〜後24時間が週をまたぐので、両端の日が属する週を取る（1〜2回の呼び出し。1回約0.5秒、約0.5MB）。
- 認証は `hey auth login` の OAuth で、トークンはキーチェーンにある。プラグイン側に秘密の値は無い。
- タイムアウトは20秒。出力は形式を検査し、想定と違えば失敗として扱う。
- 失敗したら前回の予定を出し続け、ダイヤルに「! 古い」、キーに橙の「!」を出し、1分後に取り直す。最初から失敗なら「取得失敗」。
- 終日の印は出力に無いので、日本時間の0時始まりで長さが24時間の整数倍なら終日とみなす。
- 表示は Asia/Tokyo 固定。
- ログに出るのは成否、件数、時間、失敗の種類だけ。予定の件名やカレンダー名は出さない。

## 文字（フォント）

ダイヤル画像の文字は、予定名の字だけを入れた小さなフォントを、取得のたびに**実行時に**作って使う（`src/calendar/font.ts`、`subset-font`）。元は macOS 標準の `/System/Library/Fonts/Supplemental/Arial Unicode.ttf`。字が増えたときだけ作り直す。作るのは数十ms で、描画は1フレーム数ms。

作ったフォントは `bin/font-cache/` に置き、プロセスの終了時に消す。元のフォントも、部分集合も、このリポジトリには入れない（Arial Unicode は再配布できない）。元のフォントに字形が無い字（全角のかっこなど）は空白になる。

## 更新頻度の目安

公式の Plugin Guidelines（https://docs.elgato.com/guidelines/stream-deck/plugins/）に、キーもタッチ画面も「プログラムからの呼び出しは最大で毎秒10回」とある（2026-12-15 に確認）。`setFeedback` と `setImage` の個別の上限や、超えたときの挙動は SDK の文書に無い。そのため既定は10。

## ログ

```text
dev.kadoyau.hey-streamdeck.sdPlugin/logs/dev.kadoyau.hey-streamdeck.0.log
```

1秒ごとに1行（`timeline` と `now`）。`sent` は送り終えた回数、`skipped` は前の描画か送信が終わっていない間に捨てたフレーム、`renderMs`/`maxRenderMs` はその1秒の描画時間の合計と最大、`sendMs`/`maxSendMs` は SDK が WebSocket へ渡すまでの時間（LCD に映った時刻ではない）、`rotates` は回した回数、`offsetMin` は見ている位置の現在からのずれ（分）。取得のたびに `hey fetch ok events=N ms=M` か `hey fetch failed reason=...` が出る。目安は AGENTS.md の「動作の確かめ方」。

## テスト

```sh
npm test
```

`hey` の出力はコード内で作った架空の予定（`src/test/fixture.ts`）。`hey` の呼び出しは、一時ディレクトリの偽のシェルスクリプトで試す。本物の `hey` は呼ばない。

## ライセンス

MIT（`LICENSE`）。依存のライセンスは MIT、BSD-3-Clause、Apache-2.0、MPL-2.0（`@resvg/resvg-js`、バンドルせず実行時に参照）。ビルドした `bin/plugin.js` は `@elgato/streamdeck` と `ws`（いずれも MIT）を取り込む。

AI で作り直すときの手順は `AGENTS.md`。
