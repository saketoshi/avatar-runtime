# Avatar Runtime

AIアバターの人格（Genome）を読み込み、記録しながら動かし、決めた予算と権限の中に収める実行基盤です。

**状態: 調査と設計（R0）の提案まで。動く実装はまだありません。** 実装は、avatar-genomeの契約と基準実験のレビュー後に始めます。

## R0の結論

- 予算、停止、許可、再生を担う**小さな中核だけを自作**し、保存、形の検査、許可の判定、モデル接続には既存の部品を使います。
- Lettaの旧サーバーは引退済みで、公式が研究や比較にも使わないよう求めています。現行のLetta Codeは動きましたが、余計な人格と「全ツール自動承認」の指示が混ざるため、土台にはしません。
- AIRIは、表示と声の接続先として使います。

## 読む順番

1. [既存の実行基盤の比較](docs/research/runtime-survey.md)
2. 決定の記録: [自作の範囲](docs/adr/0001-runtime-host.md)、[記録と再生](docs/adr/0002-event-journal-and-replay.md)、[許可と予算と停止](docs/adr/0003-policy-and-budget.md)、[自発的な活動](docs/adr/0004-life-loop.md)
3. [設計](docs/ARCHITECTURE.md)、[脅威と守り方](docs/THREAT_MODEL.md)
4. [テスト計画](docs/TEST_PLAN.md)、[実装の順番](docs/BACKLOG.md)
5. [研究・開発指示書](IMPLEMENTATION_PLAN.md)（上位の計画）

全体の位置づけは [2040年の長期ビジョン](https://github.com/saketoshi/avatar-forge/blob/main/VISION_2040.md) と [全体ロードマップ](https://github.com/saketoshi/avatar-forge/blob/main/PORTFOLIO_ROADMAP.md) にあります。

## 調査の再現

Node 22以上で、`research/spikes` の中で動かします。製品のコードではありません。

```sh
npm install --ignore-scripts
npm run schemas   # 下書きのスキーマと許可の規則
npm run journal   # SQLiteの強制終了テスト
npm run cedar     # 許可判定の注意点
npm run letta     # Letta Codeが実際に送る内容（外部のモデルは使わない）
```

公開リポジトリには合成データだけを置きます。個人の会話や秘密情報は入れません。人間らしいふるまいは、意識や法的な人格、独自の権限を示すものではありません。
