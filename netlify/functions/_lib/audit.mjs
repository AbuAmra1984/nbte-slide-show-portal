/** Append to the audit trail. Failures are logged but never block the user's action. */
export async function audit(db, actor, action, entityType, entityId, details = {}) {
  try {
    const { error } = await db.from('audit_log').insert({
      actor_id: actor?.id ?? null,
      actor_email: actor?.email ?? null,
      action,
      entity_type: entityType,
      entity_id: entityId == null ? null : String(entityId),
      details,
    });
    if (error) console.error('[audit] insert failed', error.message);
  } catch (err) {
    console.error('[audit] insert failed', err?.message);
  }
}
