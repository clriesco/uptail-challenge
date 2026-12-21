/** The client's catalogue. Prompt text, tool enum, HubSpot options and types all derive from it. */
export const PROGRAMS = [
  { id: "data_analytics", name: "Master in Data Analytics" },
  { id: "digital_marketing", name: "Master in Digital Marketing" },
  { id: "education_management", name: "Master in Education Management" },
] as const;

export type ProgramId = (typeof PROGRAMS)[number]["id"];
