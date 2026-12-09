/** Roles and what they may do. Checked on the server for every admin request. */
export const ROLES = {
  superadmin: {
    label: "Super Admin",
    description: "Full access, including users and settings.",
    permissions: ["dashboard", "content", "media", "leads", "settings", "users", "activity"],
  },
  content: {
    label: "Content Manager",
    description: "Edits website content, projects, blogs and images.",
    permissions: ["dashboard", "content", "media"],
  },
  leads: {
    label: "Lead Manager",
    description: "Handles enquiries, follow-ups and notes.",
    permissions: ["dashboard", "leads"],
  },
};

export const ROLE_KEYS = Object.keys(ROLES);

export function can(user, permission) {
  return Boolean(user && user.active !== false && ROLES[user.role]?.permissions.includes(permission));
}
