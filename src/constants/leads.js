/** Default lead pipeline. Admins may rename labels or add stages (see settings). */
export const DEFAULT_LEAD_STATUSES = [
  { key: "new", label: "New", color: "#b07a3b", closed: false },
  { key: "contacted", label: "Contacted", color: "#6f7f5a", closed: false },
  { key: "qualified", label: "Qualified", color: "#4f7a74", closed: false },
  { key: "site_visit", label: "Site Visit Scheduled", color: "#5b6b8c", closed: false },
  { key: "proposal", label: "Proposal Sent", color: "#7a5b8c", closed: false },
  { key: "negotiation", label: "Negotiation", color: "#8c6b4f", closed: false },
  { key: "converted", label: "Converted", color: "#3f7a4a", closed: true, won: true },
  { key: "not_interested", label: "Not Interested", color: "#8a8580", closed: true },
  { key: "closed", label: "Closed", color: "#59544e", closed: true },
];

/** Statuses the system relies on; they can be renamed but never removed. */
export const PROTECTED_STATUSES = ["new", "converted", "not_interested", "closed"];

export const LEAD_SOURCES = [
  { key: "contact", label: "Contact form" },
  { key: "project", label: "Project enquiry" },
  { key: "service", label: "Service enquiry" },
  { key: "quote", label: "Quote request" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "phone", label: "Phone call" },
  { key: "walk_in", label: "Walk-in" },
  { key: "other", label: "Other" },
];
