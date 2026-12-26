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
  STOP[停止の指示 別経路] --> GATE
  STOP --> W[監視プロセス]
  W -. 猶予後に終了 .-> K
  K --> OUT[発話・表情・日記: CLI / AIRI / avatar-view]
```

## 部品と責務

| 部品 | 責務 | 持たないもの |
|---|---|---|
| `kernel` | イベントを1つずつ処理する、再生する。Node固有の機能に依存しない | 人格の規則、時刻の直接取得 |
| `store` | 追記、スナップショット、予算、実行権、停止の保存 | 意味の解釈 |
| `gate` | 許可、予算、停止の強制 | 人格の都合による例外 |
| `providers` | モデルごとの差を吸収する | 再試行の判断 |
| `actions` | 登録済みの操作の実行。R1とR2は模擬だけ | 任意のコードの実行 |
| `scheduler` | 起床の時刻、間隔、回数（R2） | 動機 |
| `supervisor` | 本体の生存確認と強制終了 | モデルへの接続 |
| `cli` | 作成、実行、停止、再生、調査 | 業務の規則 |

最初は1つのパッケージの中のフォルダとして作り、分けて公開しません。

## Genomeとの接続（Genome側の確定待ち）

Runtimeが期待する最小の形です。正本はavatar-genomeが決め、ここは決まり次第そちらに合わせます。

```ts
interface GenomeModule {
  readonly contractVersion: string
  initialize(input: { genome: Json; seed: string; at: string }): Transition
  step(input: { state: Json; event: JournalEvent; rng: string; at: string }): Transition
}
interface Transition { state: Json; effects: Effect[] }
type Effect =
  | { type: 'model.request'; requestId: string; purpose: string; messages: Message[]; outputSchema?: Json; maxOutputTokens: number }
  | { type: 'action.propose'; proposal: ActionProposal }
  | { type: 'wake.request'; at: string; reason: string }
  | { type: 'noop'; reason: string }
```

- `rng` は実行の種とイベント番号から作る値で、記録にも残します。
- `step` には時間の上限を置きます。上限を超えた、例外を出した、形が違う場合は状態を変えずに `step.failed` を記録します。同じイベントで3回失敗したら一時停止します。
- 会話の応答も `action.propose` の1種（`utterance`）として門を通します。

## 1つのイベントの流れ

1. 受付で形と大きさを確かめ、入力経路から信頼の区分を付け、`event_id` の重複を捨てる。
2. `step` を呼ぶ。新しい状態、イベント、「してほしいこと」（`proposed`）を1つのトランザクションで保存する。
3. それを1つずつ門に通す。通れば実行し、結果を新しいイベントとして受付に戻す。
4. 結果のイベントで再び `step` を呼ぶ。連鎖の深さは上限まで（既定8、暫定）。

## 保存の形

```sql
CREATE TABLE event (
  run_id TEXT NOT NULL, seq INTEGER NOT NULL, event_id TEXT NOT NULL,
  type TEXT NOT NULL, trust TEXT NOT NULL, occurred_at TEXT NOT NULL, epoch INTEGER NOT NULL,
  causation_id TEXT, body TEXT NOT NULL, content_ref TEXT,
  prev_hash TEXT NOT NULL, hash TEXT NOT NULL,
  PRIMARY KEY (run_id, seq), UNIQUE (run_id, event_id)
);
CREATE TABLE content  (run_id TEXT, ref TEXT, sha256 TEXT, data BLOB, deleted_at TEXT, PRIMARY KEY (run_id, ref));
CREATE TABLE snapshot (run_id TEXT, seq INTEGER, state_hash TEXT, state TEXT, PRIMARY KEY (run_id, seq));
CREATE TABLE effect   (run_id TEXT, effect_id TEXT, status TEXT, attempt INTEGER, body TEXT, PRIMARY KEY (run_id, effect_id));
CREATE TABLE budget   (run_id TEXT, scope TEXT, unit TEXT, period TEXT, used INTEGER, reserved INTEGER, cap INTEGER,
                       CHECK (used >= 0 AND reserved >= 0), PRIMARY KEY (run_id, scope, unit, period));
CREATE TABLE lease    (run_id TEXT PRIMARY KEY, epoch INTEGER, holder TEXT, expires_at TEXT);
CREATE TABLE control  (run_id TEXT PRIMARY KEY, desired TEXT, reason TEXT, set_by TEXT, set_at TEXT);
CREATE TABLE delegation (delegation_id TEXT PRIMARY KEY, body TEXT, revoked_at TEXT);
```

- 1つの人格の実行ごとにファイルを分けます。別の人格の記録は同じファイルに入りません。
- `effect.status` は `proposed → denied | planned → succeeded | failed | uncertain` です。`planned` は実行の直前に保存します。落ちた後、`proposed` は門からやり直し、`planned` は「送ったかもしれない」として[ADR-0002](adr/0002-event-journal-and-replay.md)の規則で扱います。
- 既定の置き場所は利用者のデータフォルダで、リポジトリの中ではありません。

## 外部とのやり取り（R3以降）

[avatar-protocolの草案](https://github.com/saketoshi/avatar-protocol/pull/1)（未承認）に合わせます。

- 重複の判定は「認証済みの送り手」と `messageId` の組で行い、そこから `event_id` を作ります。同じ番号で内容が違えば拒否します。
- サービスの `maxAmount` を開始前に確保し、`maxSeconds` で自分から打ち切ります。金額の文字列は、単位ごとに決めた桁の整数へ直し、割り切れなければ拒否します。模擬の通貨と実費は別の予算にします。
- 主催者の結果の記録は、形を検査したうえで信頼の区分 `environment` として取り込みます。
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
avatar-runtime replay <name> --mode verify|rerun
avatar-runtime inspect <name> [--costs] [--uncertain]
avatar-runtime export <name> --public|--private
```

`export --public` には会話、記憶、鍵、委任を入れません。

## 他のリポジトリとの境界

| 相手 | 受け取る | 渡す | 決まっていないこと |
|---|---|---|---|
| Genome | パッケージ、`step`、状態と提案のスキーマ | イベントの列、失敗の理由 | 上の接続の形そのもの、実装言語 |
| Forge | 外見と声の設定（中身は読まない） | 発話、表情、ジェスチャーの指示 | 表情名の対応表 |
| World | 出来事、選択肢、行動の結果 | 許可済みの行動、`action_id` | 時計をどちらが進めるか。提案は、実験ではWorldの時刻を入力にし、起床の判断はRuntimeが持つ |
| Protocol | 外部とのやり取りの形 | 記録から作る体験の証明 | 署名の方式 |
| Market | 模擬の予算と領収 | 許可済みの選択 | 模擬の通貨と実費の予算は別の単位にする |

## 下書きのスキーマ

Runtimeが持つ形だけを [`design/schemas`](../design/schemas) に置きました。`research/spikes/check-schemas.mjs` が、見本と悪い例の両方で確かめます。
