// Draft. Applies to every run regardless of personality.
// If the decision has even one entry in errors, the caller must reject whatever the result.
// All times are UTC milliseconds (integers). The gate converts the date-time strings of the schemas.

// Anything chosen from World's options, rest and no_op included, is decided as world.choose by the delegation rule.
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
