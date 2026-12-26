// 下書き。人格に関係なく全実行に適用する。
// 判定の errors が1件でもあれば、結果にかかわらず呼び出し側で拒否すること。

@id("allow-speech")
permit (principal, action in [Action::"utterance", Action::"noop", Action::"rest", Action::"notify.inbox"], resource)
when { resource == Service::"local" };

@id("allow-delegated")
permit (principal, action, resource)
when {
  context has delegation &&
  context.delegation.active &&
  context.delegation.audience == resource &&
  context.delegation.actions.contains(action) &&
  context.now >= context.delegation.not_before &&
  context.now < context.delegation.expires_at
};

@id("forbid-when-not-running")
forbid (principal, action, resource)
when { context.control != "running" };
