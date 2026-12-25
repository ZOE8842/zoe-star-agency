// Gleiche Frist wie beim Einlösen in 0066_portal_pause.sql.
export function inviteWindow(now: Date) {
  return `expires_at.is.null,expires_at.gt.${now.toISOString()}`;
}

export function inviteExpired(expiresAt: string | null, now: Date) {
  return expiresAt !== null && !(Date.parse(expiresAt) > now.getTime());
}
