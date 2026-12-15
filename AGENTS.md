# AGENTS.md — HEY Timeline を作り直す手順

Mac を入れ替えても、この文書を AI に読ませれば、ここまで組み立て直せるように書く。ユーザー向けの説明は README.md。

## 何を作っているか

Stream Deck + のキーとダイヤルに、HEY のカレンダーの予定を出すプラグイン（公式 SDK v3、Node.js 24）。予定は HEY CLI（`hey`）から取る。37signals / HEY とは無関係の非公式ツール。

- キー「いま」（`src/actions/now-key.ts`）: 144×144 の SVG を `setImage` で送る。
- ダイヤル「タイムライン」（`src/actions/timeline-dial.ts`）: 200×100 の PNG（resvg で SVG から作る）を `setFeedback` で送る。
- 取得と保持は `src/calendar/store.ts`、`hey` の呼び出しと出力の検査は `src/calendar/hey.ts`、フォントは `src/calendar/font.ts`、組み立ては `src/calendar/runtime.ts`。

## 前提と入れる物

1. Mac、Stream Deck +（USB の VID 4057、PID 132）、Stream Deck アプリ 7.1 以上（作者は 7.6）。
2. Node.js 24 以上と npm（ビルド用）。プラグインが動く Node.js 24 は、アプリが初回の起動で `~/Library/Application Support/com.elgato.StreamDeck/NodeJS/` に自分で取る。
3. HEY CLI を `~/.local/bin/hey` に入れ、**`hey auth login`** をユーザー本人に端末で行ってもらう（OAuth。トークンはキーチェーン）。AI はログインの代行も、トークンの表示もしない。確かめるのは `hey auth status --json` の `authenticated` と `expired` だけ。
4. macOS 標準の `/System/Library/Fonts/Supplemental/Arial Unicode.ttf`（文字の元。リポジトリに入れない）。
5. グローバルなインストールはしない。Stream Deck CLI は `npx --yes -p @elgato/cli@1.10.7 streamdeck ...` で使う。

## ビルド

```sh
npm install
npm run build
```

型チェック、プラグインアイコンの生成、`dev.kadoyau.hey-streamdeck.sdPlugin/bin/plugin.js` の作成（esbuild、ESM）、`npm test` を続けて行う。注意:

- `@resvg/resvg-js` と `subset-font`（wasm）は external。実行時にプラグイン内の `node_modules`（リポジトリの `node_modules` へのシンボリックリンク。ビルドが作る）から読む。
- 出力は ESM なので、`ws`（CommonJS）の `require` が通るよう、`scripts/build.mjs` の `banner` で `createRequire` を足している。これを外すとプラグインが `Dynamic require of "events" is not supported` で起動直後に落ち、アプリが「unstable」として無効化する。
- テストは `scripts/test.mjs` が `src/test/*.test.ts` を esbuild でまとめて `node --test` で動かす。

## 実行時のフォント生成

resvg は描画のたびにフォントを読み直す。元の Arial Unicode（約23MB）を毎回読むと1フレーム約160msかかり、毎秒10回に届かない。そこで、予定名の字（と固定の字、かな、記号）だけの部分フォントを、取得のたびに `subset-font`（harfbuzz の wasm）で**実行時に**作る。数十ms で済み、描画は1フレーム数ms。

- 置き場は `bin/font-cache/`（`.gitignore` 済み）。プロセスの終了時と起動時に消す。字が増えたときだけ作り直す。
- ビルド時に `pyftsubset` は使わない。部分フォントも元のフォントも、コミットしない（Arial Unicode は Monotype のフォントで、再配布できない）。
- 固定の字は `src/render/text.ts` の `STATIC_TEXT`。描画に新しい固定の文字列を足したら、ここにも足す。
- 元のフォントに字形が無い字（全角のかっこなど）は空白になる。
- キーの SVG は Stream Deck アプリが描くので、このフォントは使わない。

## 実機に入れる（link と restart）

```sh
npx --yes -p @elgato/cli@1.10.7 streamdeck link dev.kadoyau.hey-streamdeck.sdPlugin
npx --yes -p @elgato/cli@1.10.7 streamdeck restart dev.kadoyau.hey-streamdeck
```

- `link` は Plugins フォルダにシンボリックリンクを作る。フォルダの絶対パスへのリンクなので、フォルダを動かしたら `link` をやり直す。
- **`streamdeck dev` は実行しない。** アプリの設定（developer_mode）を書き換える。
- `restart` はディープリンクを開くだけで、動いているプロセスを入れ替えないことがある。コードを変えたあとは、自分のプラグインのプロセスだけを止める（アプリが数秒で新しいビルドで起動し直す）。止める前に、コマンド行が自分のプラグインであることを確かめる。

  ```sh
  pgrep -f "dev.kadoyau.hey-streamdeck.sdPlugin/bin/plugin.js"
  ```

  アプリ自体や他のプラグインは止めない。
- マニフェストの変更（表示名、カテゴリ、`PropertyInspectorPath`）は、アプリが起動時に読んだものを持ち続ける。反映にはアプリの再起動が要る（ユーザーに頼む）。プロパティインスペクタのファイル名を変えると、読み込みが失敗する（以前に起きた）。
- 無効化（"Plugin is unstable an was disabled"）されたら、原因を直したうえで、アプリの再起動を頼む。

## キーとダイヤルへの配置

コードでは置けない。ユーザーが Stream Deck アプリでカテゴリ「HEY Timeline」を開き、「いま」をキーに、「タイムライン」をダイヤルにドラッグする（プロファイルの変更になるので、AI はしない）。

## 動作の確かめ方

プラグインのログ: `dev.kadoyau.hey-streamdeck.sdPlugin/logs/dev.kadoyau.hey-streamdeck.0.log`（1秒ごとに1行）。アプリのログ: `~/Library/Logs/ElgatoStreamDeck/StreamDeck.log`（`hey-streamdeck` で絞る。起動、終了、無効化が出る）。

| 項目 | 目安（既定の10fps） |
| --- | --- |
| `sent` | 10/秒。7以下なら描画が重い |
| `skipped` | 0。回転中に数個出るのは許容 |
| `renderMs` | 1秒の合計で50〜100（1フレーム5〜10ms）。数百なら部分フォントが効いていない |
| `maxRenderMs` | 20以下 |
| `sendMs`/`maxSendMs` | 合計で10以下/5以下 |
| `hey fetch ok` | `events=N ms=` が約1〜2秒（週の取得を1〜2回呼ぶため） |

- `hey fetch failed reason=` は、`exit <コード>`（`hey auth login` を確認）、`timeout`、`format`（出力の形式が変わった）、`spawn`（`hey` が無い）。失敗すると、ダイヤルに「! 古い」、キーに橙の「!」が出る。
- `font subset chars=... ms=...` が出ていればフォント生成は動いている。
- ログに URL、件名、カレンダー名を出さない。増やすときも件数と状態だけ。

## 決まったことと、その理由

- **背景はダーク（`#1b1b1f`）**: 他のキーと合わせるため。文字は `#f2f2f4`/`#a3a3ad`、予定の色は暗い背景で読める明るめの5色（`src/render/text.ts`）。
- **日付の表示（右上）**: 「何分後」のずれは分かりにくかったため、見ている位置の日付「12月15日(火)」を出す。現在の位置でも出す。
- **操作**: 押し込みで現在に戻る。タッチ画面のタップで HEY のカレンダーを既定のブラウザで開く。「いま」のキーの押下も現在に戻る（実機で未確認）。
- **回転**: 1目盛り30分。速く回すと60分、120分（回転の間隔が180ms未満、80ms未満）。15分では先を見るのに遅すぎた。見ている時刻の線は左寄り（`NOW_X=40`）で、約36分前から2時間24分先が見える。範囲は前12時間、後24時間。
- **短い予定**: 最小幅16pxで描き、重なりの段もその幅で数える。名前は入る分の頭の字。中央の線にかかる予定（無ければ一番近い予定）は白い縁取りをつけ、下の帯に名前と時刻を大きく出す。
- **HEY CLI だけを使う理由**: 最初は HEY の ICS フィードだったが、今後3日に入る予定が2件しか出なかった（同じ時期の今週の予定は CLI で88件、うち86件が外部カレンダー由来）。フィードに外部カレンダーが含まれていない可能性が高い。CLI は HEY で表示にしているカレンダー全部を、繰り返しの展開済みで返す。ICS の URL は秘密の値（知っている人なら誰でも読める）で、貼る手間も要る。CLI なら秘密の値をプラグインが持たない（認証はキーチェーン）。ICS の取り込みは履歴に残るが、使わない。
- **`hey` を絶対パスで呼ぶ理由**: Stream Deck が起動するプラグインの PATH は `/usr/bin:/bin:/usr/sbin:/sbin` だけ。この条件でキーチェーンの許可画面は出ず、`hey` が通ることを確かめた。
- **毎秒10回の上限**: 公式の Plugin Guidelines が「プログラムからの呼び出しは最大で毎秒10回」とする（https://docs.elgato.com/guidelines/stream-deck/plugins/）。個別の上限は文書に無いので、既定を10にし、15と30は取りこぼしを見る用。
- **ダイヤルの画面は単一の pixmap**: 標準のレイアウトはタイトルと小さな pixmap を載せるので、枠いっぱいに描くため `layouts/timeline.json` で200×100の1枚にしている。
- **表示は Asia/Tokyo 固定**: 日本は夏時間が無く、固定の +9時間で扱える。
- **終日の推定**: `hey` の出力に印が無いので、日本時間の0時始まりで24時間の整数倍なら終日。
- **UUID は `dev.kadoyau.hey-streamdeck` のまま**: 表示名を変えても、置いたアクションの設定を保つため。

## 守ること

- 秘密の値、予定の実物（件名、相手、カレンダー名）、ホームの実パスを、コード、ログ、テストのフィクスチャ、README、コミットに書かない。テストの件名は架空のもの。
- HEY のロゴや画像を写さない。名前は非公式である旨を README に残す。
- `.gitignore` の物（`node_modules`、`bin`、`logs`、フォント）はコミットしない。
