// Role allow-lists. The database (RLS) and Netlify Functions enforce these; the UI only mirrors them.
export const ROLES = Object.freeze({
  SUPER_ADMIN: 'super_admin',
  MEDIA_TEAM: 'media_team',
  ICT_STAFF: 'ict_staff',
});

export const ROLE_LABELS = Object.freeze({
  super_admin: 'Super Administrator',
  media_team: 'Media Team',
  ict_staff: 'ICT Staff',
});

/** Roles a Super Administrator may assign through the invitation form. Super Administrator is deliberately absent. */
export const ASSIGNABLE_ROLES = Object.freeze([ROLES.MEDIA_TEAM, ROLES.ICT_STAFF]);

export const STAFF_ROLES = Object.freeze([ROLES.SUPER_ADMIN, ROLES.MEDIA_TEAM, ROLES.ICT_STAFF]);

export const can = Object.freeze({
  manageUsers: (role) => role === ROLES.SUPER_ADMIN,
  managePermanentSlides: (role) => role === ROLES.SUPER_ADMIN,
  viewAudit: (role) => role === ROLES.SUPER_ADMIN,
  manageContent: (role) => STAFF_ROLES.includes(role),
});
