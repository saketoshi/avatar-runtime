// 下書き。人格に関係なく全実行に適用する。
// 判定の errors が1件でもあれば、結果にかかわらず呼び出し側で拒否すること。
// 時刻はすべてUTCのミリ秒（整数）。スキーマの日時文字列は門が変換する。

// Worldの選択肢から選んだものは、restとno_opも含めて world.choose として委任の規則で判定する。
@id("allow-local")
permit (principal, action in [Action::"utterance", Action::"no_op", Action::"rest", Action::"notify.inbox"], resource)
when { resource == Service::"local" };

@id("allow-registered-model")
permit (principal, action == Action::"model.invoke", resource)
when { resource == context.registered_provider };

@id("allow-delegated")
permit (principal, action, resource)
when {
  context has delegation &&
  context.delegation.active &&
  context.delegation.actor == principal &&
  context.delegation.audience == resource &&
  context.delegation.actions.contains(action) &&
  context.now >= context.delegation.not_before &&
  context.now < context.delegation.expires_at
};

@id("forbid-when-not-running")
forbid (principal, action, resource)
when { context.control != "running" };
