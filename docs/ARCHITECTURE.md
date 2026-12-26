# 設計（R1からR3）

状態: 提案（2026-12-26）。実装はまだありません。決めた理由は [ADR](adr/) を見てください。

## 全体

```mermaid
flowchart LR
  IN[持ち主の発言 / Worldの出来事 / 時計] --> Q[受付]
  Q --> K[中核ループ]
  K <-->|状態とイベントを渡し、新しい状態と「してほしいこと」を受け取る| G[Genome 純粋関数]
  K --> GATE[許可の門: 停止 / 形 / 委任 / Cedar / 予算]
  GATE --> P[モデル接続]
  GATE --> A[操作の実行 R3まで模擬だけ]
  P --> J
  A --> J
  K --> J[(記録 SQLite)]
  J --> S[状態の写し]
  GATE <--> L[(持ち主の台帳 予算・委任)]
  STOP[停止の指示 別経路] --> GATE
  STOP --> W[監視プロセス]
  W -. 猶予後に終了 .-> K
  K --> OUT[発話・表情・日記: CLI / AIRI / avatar-view]
```

## 部品と責務

| 部品 | 責務 | 持たないもの |
|---|---|---|
| `kernel` | イベントを1つずつ処理する、再生する。Node固有の機能に依存しない | 人格の規則、時刻の直接取得 |
| `store` | 記録、台帳、実行権、停止ファイルの保存 | 意味の解釈 |
| `gate` | 許可、予算、停止の強制 | 人格の都合による例外 |
| `providers` | モデルごとの差を吸収する | 再試行の判断 |
| `actions` | 登録済みの操作の実行。R1とR2は模擬だけ | 任意のコードの実行 |
| `scheduler` | 起床の時刻、間隔、回数（R2） | 動機 |
| `supervisor` | 本体の生存確認、強制終了、中止の知らせ | モデルへの接続 |
| `cli` | 作成、実行、停止、再生、調査 | 業務の規則 |

最初は1つのパッケージの中のフォルダとして作り、分けて公開しません。

## Genomeとの接続

正本はavatar-genomeの[契約案 draft-0](https://github.com/saketoshi/avatar-genome/pull/1)（未確定）です。Runtimeはその型を写さず、固定した版を読み込んで検査します。

```text
step(individual, input, seed, now) -> { individual, effects[] }
```

| draft-0の `effect.kind` | Runtimeの扱い |
|---|---|
| `model_request` | 操作 `model.invoke` として門へ。答えは `event_type: "model_result"` のイベントで返す |
| `proposal` | 下の「提案を操作に直す」に従って門へ。結果は `outcome` で返し、拒否は `status: "denied"` |
| `wake_at` | 次の起床の希望。間隔と回数で切り詰める |
| `no_op` | 記録だけ |

- `seed` は、実行の種と入力の番号から作ります。`now` は入力に付いた `sim_time` で、世界の開始からの秒数（整数）です。実時刻の `recorded_at` はRuntimeが付けます。どちらも `step.applied` に残します。
- 判定は `effect_id` に結び付けます。モデル呼び出しには `proposal_id` がないためです。提案なら `proposal_id` も併記します。
- `step` には時間の上限を置き、別スレッドで動かします。
- 人格の会話の返事も `proposal`（`kind: "utterance"`）として門を通します。
- `model_request` の `source_event_ids` と `source_memory_ids` から、答えに付ける信頼の区分を決めます。

### 提案を操作に直す

| 選んだ候補 | 門に通す操作 | 相手 |
|---|---|---|
| きっかけのイベントでWorldが出した選択肢（`rest` と `no_op` も含む） | `kind` にかかわらず `world.choose` | その選択肢を出したWorld |
| Worldの選択肢ではない `utterance`、`rest`、`no_op` | `kind` と同じ名前 | `local` |
| どちらでもない | 拒否（`unknown_option`） | なし |

- Worldの選択肢かどうかは、記録にあるイベントの `options` に同じ `option_id` があるかで決めます。`kind` が選択肢と違えば拒否します（`kind_mismatch`）。
- Worldへの操作にはすべて委任が要ります。`rest` と `no_op` も届けないと、Worldは返答なし（失敗）として枠を閉じ、「何もしない」という選択が失敗に化けるためです。
- 門で拒否したら、Worldへ `denied` とだけ知らせます（[ADR-0003](adr/0003-policy-and-budget.md)）。拒否の `outcome` はRuntimeが1つだけ作ってGenomeへ返し、同じ `proposal_id` でWorldから届く `denied` は記録だけにして二重に渡しません。
- `kind` と `option_id` は、`effect.proposed` と `effect.planned` に残します。許可の判断には使いません。

### 個体の番号

`run-manifest` と委任の `persona_id` は、Genomeの `individual_id` と同じ値です。違う値の `individual_id` を持つ入出力は拒否します。分岐した個体は新しい `individual_id` を持つので、元の個体の委任は使えません。

外へ出す時は相手ごとの仮名に替えます。対応表はRuntimeが持ち主の台帳に置き、Genome、相手、公開用の書き出しには渡しません。

Genomeで未決定の点: 忘れる入力（`forget_request` の案）で、消した記憶から生まれた信念をどこまで戻すか。決まるまでは、実行ごと消す方法だけを用意します。

## 1つの入力の流れ

1. 形と大きさを確かめ、入力経路から信頼の区分を付け、重複を捨て、`input.accepted` を保存する。
2. `step.started` を保存し、別スレッドで `step` を呼ぶ。
3. 新しい状態、`step.applied`、`effect.proposed` を1つのトランザクションで保存する。
4. それを1つずつ門に通し、送る。順番は[ADR-0002](adr/0002-event-journal-and-replay.md)の表に従う。
5. 結果や拒否を新しい `input.accepted` として1へ戻す。連鎖の深さは上限まで（既定8、暫定）。

## 保存の形

実行ごとの記録 `runs/<内部番号>/journal.db`:

```sql
CREATE TABLE event (
  seq INTEGER PRIMARY KEY, event_id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL, trust TEXT NOT NULL, occurred_at TEXT NOT NULL, epoch INTEGER NOT NULL,
  causation_id TEXT, body TEXT NOT NULL, content_ref TEXT,
  prev_hash TEXT NOT NULL, hash TEXT NOT NULL
);
CREATE TABLE cursor   (id INTEGER PRIMARY KEY CHECK (id = 1), last_input_seq INTEGER NOT NULL);
CREATE TABLE content  (ref TEXT PRIMARY KEY, sha256 TEXT NOT NULL, data BLOB, deleted_at TEXT);
CREATE TABLE state    (id INTEGER PRIMARY KEY CHECK (id = 1), seq INTEGER NOT NULL, state_hash TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE snapshot (seq INTEGER PRIMARY KEY, state_hash TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE effect   (effect_id TEXT PRIMARY KEY, kind TEXT NOT NULL, status TEXT NOT NULL, attempt INTEGER NOT NULL, content_ref TEXT);
CREATE TABLE wake     (id INTEGER PRIMARY KEY CHECK (id = 1), due_at TEXT, reason TEXT);
CREATE TABLE lease    (id INTEGER PRIMARY KEY CHECK (id = 1), epoch INTEGER NOT NULL, holder TEXT, expires_at TEXT);
```

持ち主ごとの台帳 `owner/ledger.db`:

```sql
CREATE TABLE budget (scope TEXT, unit TEXT, period TEXT, used INTEGER NOT NULL, reserved INTEGER NOT NULL, cap INTEGER NOT NULL,
                     CHECK (used >= 0 AND reserved >= 0), PRIMARY KEY (scope, unit, period));
CREATE TABLE reservation (run_id TEXT, effect_id TEXT, attempt INTEGER, scope TEXT, unit TEXT, period TEXT,
                          amount INTEGER NOT NULL, settled INTEGER, PRIMARY KEY (run_id, effect_id, attempt, scope, unit));
CREATE TABLE delegation (delegation_id TEXT PRIMARY KEY, body TEXT NOT NULL, revoked_at TEXT);
CREATE TABLE pseudonym (individual_id TEXT, audience TEXT, pseudonym TEXT NOT NULL, PRIMARY KEY (individual_id, audience), UNIQUE (audience, pseudonym));
CREATE TABLE journal_head (run_id TEXT PRIMARY KEY, seq INTEGER NOT NULL, hash TEXT NOT NULL);
```

停止の指示 `runs/<内部番号>/control.json` は、どちらのDBとも別のファイルです。一時ファイルに書いてから置き換えます。

- `scope` は、持ち主全体、実行、委任のどれかです。1つの確保で該当する枠すべてを同時に増やし、1つでも超えたら全部やめます。
- `effect.status` は `proposed → denied | planned → succeeded | failed | uncertain` です。
- 既定の置き場所は利用者のデータフォルダで、リポジトリの中ではありません。

## 外部とのやり取り（R3以降）

[avatar-protocolの草案](https://github.com/saketoshi/avatar-protocol/pull/1)（未承認）に合わせます。

- 停止の後に送る中止の知らせは、監視プロセスの専用の経路から出します。
- 重複の判定は「認証済みの送り手」と `messageId` の組で行い、そこから `event_id` を作ります。同じ番号で内容が違えば拒否します。
- サービスの `maxAmount` を開始前に確保し、`maxSeconds` で自分から打ち切ります。金額の文字列は、単位ごとに決めた桁の整数へ直し、割り切れなければ拒否します。模擬の通貨と実費は別の予算にします。
- 主催者の結果の記録は、形を検査したうえで信頼の区分 `environment` として取り込みます。
- 請求額が確保した `maxAmount` を超えるか、単位が違う場合は、届いた事実だけを記録し、精算せずに確保したままにします。その相手への以後の送信を止め、持ち主の受信箱に知らせます。再開は持ち主が決めます。
- トークンは操作の実行部品だけが持ち、イベント、状態、モデルへの入力には入れません。

## モデル接続

```ts
interface Provider {
  readonly id: string
  describe(): { models: ModelInfo[]; supportsSchema: boolean; supportsSeed: boolean; local: boolean }
  estimate(req: ModelRequest): { maxInputTokens: number; maxMicroUsd: number }
  invoke(req: ModelRequest, signal: AbortSignal): Promise<ModelResult>
}
```

`ModelResult` には、本文、終了理由、実際に応答したモデル名、トークン数、実額（不明なら `null`）、所要時間を入れます。

| 接続先 | 段階 | 備考 |
|---|---|---|
| `mock` | R1 | 台本どおりに答える。遅延、失敗、不正な形、途中切断も台本で起こせる |
| `anthropic` | R1の最後 | 公式SDK。自動再試行を切る |
| `openai-compatible` | R1の最後 | Ollamaやllama.cppなど手元のモデル。料金0を明示する |

実モデルのテストは、鍵と上限額を指定した時だけ動きます。自動テストでは呼びません。

モデルを替えると `provider.changed` を記録し、状態はそのまま続けます。モデル固有の思考の記録は引き継ぎません。

## コマンド

```text
avatar-runtime init <genome-dir> --run <name>
avatar-runtime run <name> [--provider mock|anthropic|openai-compatible] [--max-usd 0.50] [--until <time>]
avatar-runtime send <name> "こんにちは"
avatar-runtime pause|resume|stop <name>
avatar-runtime approve <name> <effect-id>
avatar-runtime skip-input <name> <seq>
avatar-runtime replay <name> --mode verify|rerun
avatar-runtime inspect <name> [--costs] [--uncertain]
avatar-runtime export <name> --public|--private
```

`export --public` には会話、記憶、鍵、委任を入れません。

## 他のリポジトリとの境界

| 相手 | 受け取る | 渡す | 決まっていないこと |
|---|---|---|---|
| Genome | パッケージ、`step`、型のスキーマ | イベントと結果、拒否の理由 | 忘れる処理の範囲、実装言語 |
| Forge | 外見と声の設定（中身は読まない） | 発話、表情、ジェスチャーの指示 | 表情名の対応表 |
| World | 出来事、選択肢、行動の結果 | 許可済みの行動、`action_id` | なし。[Worldの設計案](https://github.com/saketoshi/avatar-world/pull/1)（未承認）どおり、Worldが模擬の時刻を持ち、Runtimeは実時刻を記録に付ける。返答の時間切れはRuntimeが判断して知らせる |
| Protocol | 外部とのやり取りの形 | 記録から作る体験の証明 | 署名の方式 |
| Market | 模擬の予算と領収 | 許可済みの選択 | 模擬の通貨と実費の予算は別の単位にする |

## 下書きのスキーマ

Runtimeが持つ形だけを [`design/schemas`](../design/schemas) に置きました。`research/spikes/check-schemas.mjs` が、見本と悪い例の両方で確かめます。
