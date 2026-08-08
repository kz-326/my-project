# BGMチャンネル チャット

同じBGMを**同じ再生位置で**聴きながら話せる、チャンネル型のチャットです。
ラジオのように、あとから入ってきた人も他のリスナーと同じ場所を聴きます。

![画面](docs/screenshot.png)

## できること

- **チャンネル**: Lo-Fi / Ambient / Jazz / Rain の4つ。切り替えるとチャットも切り替わる
- **同期再生**: 曲と再生位置はサーバーの時計から決まるので、全員が同じ音を聴く
- **リアルタイムチャット**: WebSocket で即時配信。入退室・改名はシステムメッセージで流れる
- **履歴**: 直近100件を保持。入室時と再読み込み時に復元される
- **リスナー一覧**: 在室者と人数をリアルタイム表示
- 表示名と選択中チャンネルは localStorage に保存され、再読み込み後も復元される
- 切断時は指数バックオフで自動再接続

## 使い方

```bash
npm install
npm start          # http://localhost:3000
```

環境変数: `PORT` (既定 3000)、`HOST` (既定 0.0.0.0)

```bash
npm run dev        # ファイル変更で自動再起動
npm test           # ユニットテスト
```

## 仕組み

### 再生位置の同期

トラックは時刻から決定論的に求まります。状態をどこにも保存しないので、
サーバーを再起動しても、複数プロセスで動かしても、同じ時刻なら同じ曲・同じ位置になります。

```js
const index = Math.floor(now / channel.trackDurationMs); // 何曲目か
const seed = hashSeed(`${channel.id}:${index}`);         // その曲のシード
const startedAt = index * channel.trackDurationMs;       // 開始時刻
```

クライアントは `sync` メッセージの往復時間から時計のずれを補正し、
`経過 = サーバー時刻 - startedAt` の位置から再生を始めます。

### BGM の生成

音源ファイルは同梱していません。BGM は **Web Audio API でその場で合成** しています。
シードと小節番号から音を決めるので、途中から参加しても他の人と同じ演奏になります。

```js
// 位置から直接乱数を作る = 先頭から再生していなくても同じ音になる
const beatRng = makeRng(hashSeed(`${track.seed}:beat:${beat}`));
```

音源ファイルを使いたい場合は、`server/channels.js` の `audioUrl` に URL を設定してください。
設定されているチャンネルは合成ではなく通常再生に切り替わり、同じ位置へシークします。

### チャンネルを増やす

`server/channels.js` の `CHANNELS` に追記するだけです。

```js
{
  id: 'focus',
  name: 'Deep Focus',
  description: '集中したいときに',
  accent: '#bb9af7',
  preset: { bpm: 68, root: 50, scale: 'dorian', drums: false, padLevel: 0.7 },
  trackDurationMs: 6 * 60 * 1000,
  audioUrl: null,
}
```

使えるスケールは `public/player.js` の `SCALES` を参照してください。

## 構成

```
server/
  index.js      HTTP + WebSocket サーバー、ブロードキャスト
  channels.js   チャンネル定義と、時刻からのトラック決定
  chat.js       履歴・在室者・入力の正規化・レート制限
  random.js     決定論的な擬似乱数 (クライアントと共有)
public/
  index.html
  app.js        WebSocket クライアントと描画
  player.js     Web Audio による同期BGM
  styles.css
  random.js     server/random.js と同一
test/           node:test によるユニットテスト
```

## WebSocket プロトコル

接続: `ws://<host>/ws?channel=<id>&name=<表示名>`

クライアント → サーバー

| type | 内容 |
| --- | --- |
| `chat` | `{ text }` を送信 |
| `rename` | `{ name }` に改名 |
| `switch` | `{ channelId }` へ移動 |
| `sync` | `{ clientTime }` を送り、時計合わせに使う |

サーバー → クライアント

| type | 内容 |
| --- | --- |
| `welcome` | 自分の情報、チャンネル、履歴、上限値 |
| `message` | チャットまたはシステムメッセージ1件 |
| `presence` | リスナー数と在室者一覧 |
| `nowplaying` | 曲が変わったときの新しいトラック |
| `switched` | チャンネル切り替えの結果と履歴 |
| `renamed` | 改名の確定 |
| `sync` | `{ clientTime, serverTime }` |
| `error` | エラー内容 (接続は維持される) |

HTTP: `GET /api/channels` で全チャンネルの現在のトラックとリスナー数を返します。

## 制限と方針

- 本文は500文字、表示名は24文字まで。制御文字は除去する
- 送信は5秒あたり5通まで。超過分は拒否してエラーを返す
- メッセージは `textContent` で描画するため HTML は解釈されない
- 履歴と在室者は**メモリ上のみ**。再起動すると消える。永続化が必要なら
  `server/chat.js` の `ChatRoom` をデータストアに置き換えるのが差し替え点
- 認証はない。誰でも任意の名前を名乗れる。公開する場合は認証と、
  IPやセッション単位のレート制限を別途入れてください
