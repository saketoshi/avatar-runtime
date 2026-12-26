# 既存の実行基盤の比較（R0）

- 調査日: 2026-12-26
- 結論は [ADR-0001](../adr/0001-runtime-host.md) にあります。ここには根拠だけを置きます。
- 確かめ方の区分: **実測**（このリポジトリのスクリプトで動かした）、**ソース**（該当コミットのコードや文書を読んだ）、**文書**（公式サイトの記述だけ）。

## 計画書の前提から変わっていた点

| 計画書の記述 | 確認できたこと | 区分 |
|---|---|---|
| Lettaを比較する | `letta-ai/letta` の main は案内ページだけになっている（`8816d3a`、2026-10-18）。旧サーバーは引退済みで、`AGENTS.md` が本番、試作、比較評価、研究、移植、フォークに使わないよう明記している | ソース |
| sleep-time compute | 論文（[arXiv:2504.13171](https://arxiv.org/abs/2504.13171)）の再現用スクリプトで、組み込める部品ではない。最終更新は2025-04-30。手順は引退した `letta/letta` のDockerに依存している | ソース |
| Lettaの現行コードは letta-code | 正しい。0.34.122（2026-12-25）。sleep-timeの機能は「dreaming / reflection」として、手元側の子エージェントに置き換わりつつある（[公式の説明](https://letta.com/blog/our-next-phase)、[記憶の文書](https://docs.letta.com/letta-code/memory/index.md)） | ソース、文書 |

## 比較表

必要な性質は計画書のR1からR3から取りました。「再生」は、モデルを呼び直さずに同じ状態を復元できることです。

| 候補 | 版とライセンス | 置き方 | 再生 | 予算と停止 | 権限の既定 | このプロジェクトでの扱い |
|---|---|---|---|---|---|---|
| Letta Code | 0.34.122 / Apache-2.0 | CLI、Nodeプロセス | 会話の記録はJSONLで残るが、判断の再生機能は見つからない | 金額上限と最大ターン数がある | 非対話実行の既定は「すべて許可」。`standard` に変えられる（実測） | 採用しない。比較用の外部ホストとして候補に残す |
| sleep-time compute | `ffdf662` / MIT | 研究用スクリプト | なし | なし | 該当なし | 考え方だけ参照する |
| AIRI | 0.17.1、`6d53fda` / MIT | Web、デスクトップ | なし | ターンごとの判断回数（既定30） | レシピは持ち主の承認制。承認後は全ツールを使える | 表示と声の接続先にする |
| LangGraph JS | 1.8.2 / MIT | ライブラリ | チェックポイント以降はモデルもAPIも**呼び直す**（[公式](https://docs.langchain.com/oss/javascript/langgraph/use-time-travel.md)） | 自分で作る | 自分で作る | 採用しない |
| DBOS Transact TS | 5.9.0 / MIT | ライブラリとPostgreSQL | 完了した手順の結果を再利用する | キャンセルは次の手順の境目で効く。実行中の手順は止まらない（[公式](https://docs.dbos.dev/typescript/tutorials/workflow-management.md)） | 対象外 | 今は採用しない。複数台で動かす段階の第一候補 |
| Temporal TS | 1.28.0 / MIT（SDK） | 別のサーバーが要る | 決定的な再生（[公式](https://docs.temporal.io/develop/typescript/workflows/basics.md)） | 自分で作る | 対象外 | 今は採用しない |
| Restate TS | SDK 1.19.1 / MIT、サーバーはBSL（[公式](https://docs.restate.dev/get-restate.md)） | 自分で置くなら別のサーバーが要る | 記録による再開 | 自分で作る | 対象外 | 今は採用しない |

版と日付はnpmとPyPIの登録情報で確認しました。LangGraph、DBOS、Temporal、Restateは文書だけの確認で、動かしていません。

## Letta Codeを動かして分かったこと

`research/spikes/letta-local.sh` で、外部のモデルの代わりに記録用の偽サーバーへつなぎ、実際に送られた内容を見ました。

| 条件（すべて非対話実行） | システム指示の長さ（JSON文字数） | ツール数 | 混ざるもの |
|---|---:|---:|---|
| 新規、人格は `blank`、ほかは既定 | 27,573 | 25 | 既定の長い指示、「全ツール自動承認」の文 |
| 独自の指示、ツールなし、人格の指定なし | 838 | 0 | 「コーディング助手」の記憶欄、「全ツール自動承認」の文 |
| 独自の指示、ツールなし、`blank`、`--permission-mode standard` | 849 | 0 | 空の人格と利用者の記憶欄の説明、許可方式の通知 |
| 独自の指示、`--ephemeral`（記憶なし）、`standard` | 5,492 | 0 | 同梱スキルの一覧と、それを取り消す通知、許可方式の通知 |

- 手元だけで動き、OpenAI互換のモデルへつなげました。起動込みで約2秒でした。
- **既定のままでは、余計な人格と「すべて許可」が入ります。設定で大部分は外せます。** 試した範囲では、許可方式の通知は毎回残りました。
- したがって「混ざるから使えない」とは言えません。採用しない理由は、再生と予算の先取りが要件と合わないことです。
- `src/backend/local/local-store.ts` は会話を `appendFileSync` で追記しています。同ファイルに `fsync` は見当たりませんでした。落ちた時の整合性は試していません。

## AIRIを読んで分かったこと

- `packages/server-runtime` のREADMEに「会話もモデル実行も持たない」とあり、認証済みの部品の間でイベントを中継する役です。
- 会話の中核 `packages/core-agent` は `private: true` で、npmに公開されていません。使うにはフォークが要ります。
- 記憶とレシピはブラウザのIndexedDBにあります（[ADR 2026-10-10](https://github.com/moeru-ai/airi/blob/main/docs/ai/adr/2026-10-10-skills-automations-and-memory.md)）。`packages/memory-pgvector` は接続するだけの空の実装でした。
- 出来事を受けて「反応しない」も選べる `spark:notify` という仕組みがあります。「何もしない」を正式な選択肢にする設計は参考になります。
- 接続には公開済みの `@proj-airi/server-sdk`（0.17.1、MIT）が使えそうです。接続は試していません。

## 部品の候補

| 用途 | 候補 | 確認したこと |
|---|---|---|
| 記録の保存 | `node:sqlite` | 公式は「1.2 リリース候補」（v25.7.0から）。Node 22.24では実験的機能の警告が出る（実測） |
| 記録の保存（代替） | better-sqlite3 13.2.0 / MIT | ネイティブ部品が要る。未実測 |
| 形の検査 | Ajv 8.20.0 / MIT | avatar-forgeが同じ版を使っている |
| 許可の判定 | Cedar 4.16.0（`@cedar-policy/cedar-wasm`）/ Apache-2.0 | 実測は下記 |
| JSONの正規化 | canonicalize 5.1.0 / Apache-2.0 | ハッシュ用。未実測 |

### SQLiteの実測

`research/spikes/kill9.sh`。1イベント約1KBを、状態の更新と同じトランザクションで書きました（WAL、`synchronous=FULL`）。

- 書き込み時間: 中央値0.07ミリ秒、99パーセンタイル0.3から0.4ミリ秒（このクラウド環境での値）。
- 書き込み中に `kill -9` を30回行い、イベント数と状態の食い違いは0回でした。
- 電源断は再現していません。書き込みが速いので、ディスクが実際に同期しているかはこの環境では保証できません。

### Cedarの実測

`research/spikes/cedar-fail-closed.cjs`。判定1回の中央値は0.2ミリ秒、99パーセンタイルは0.5ミリ秒でした。

- 許可の規則がない操作は拒否、停止中と期限切れも拒否になりました。
- **注意点**: 停止を表す値 `stopped` を渡し忘れると、「停止中は禁止」の規則がエラーになって無視され、結果が**許可**になりました。[公式仕様](https://docs.cedarpolicy.com/auth/authorization.html)どおりの動きです。このため、判定結果にエラーが1件でもあれば拒否する処理を必ず外側に置きます（[ADR-0003](../adr/0003-policy-and-budget.md)）。
- Cedarは状態を持てないので、予算の残りや回数制限はRuntime側で管理します。

## 安全性の先行研究

- **CaMeL**（[arXiv:2503.18813](https://arxiv.org/abs/2503.18813)、プレプリント）: 信頼できる指示から作った制御の流れと、信頼できないデータを分ける。AgentDojoの課題の77%を解けた（防御なしは84%）。「モデルの外で守る」という本計画の方針と合います。
- **記憶への毒入れ**（[arXiv:2601.05504](https://arxiv.org/abs/2601.05504)、プレプリント）: モデルに信頼度を採点させる防御は、毒入りの記憶にも満点を付けることがあった。小規模な実験なので数値は一般化できません。本設計では、信頼の区分をモデルに決めさせず、入力経路で決めます。
- **代理権限の標準**: 土台はOAuthのトークン交換（RFC 8693）の `act` です。AIエージェント向けの拡張は個人提出の草案が複数ある段階で、[actor profile](https://datatracker.ietf.org/doc/html/draft-mcguinness-oauth-actor-profile-00) もIETFの承認を受けていません。今は草案を実装せず、`act` に写せる項目だけをそろえます。

## 確かめていないこと

- 実際のモデル（Claude、Ollamaなど）を使った動作、費用、応答時間。
- LangGraph、DBOS、Temporal、Restateの実機での動作。
- AIRIへの接続、Windowsとmacでの動作、ブラウザ内での保存。
- 長期間の連続運転。
