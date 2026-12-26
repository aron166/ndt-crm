export interface Integration {
  slug: string;
  name: string;
  description: string;
  fields: { key: string; label: string; placeholder: string; type?: string }[];
  docsUrl?: string;
  testable?: boolean;
}

/** What can be connected now. */
export const INTEGRATIONS: Integration[] = [
  {
    slug: "google_maps",
    name: "Google Maps",
    description: "Finds company addresses on the map and measures distances.",
    docsUrl: "https://console.cloud.google.com/apis/library/maps-backend.googleapis.com",
    fields: [{ key: "apiKey", label: "API key", placeholder: "AIza..." }],
  },
  {
    slug: "google_calendar",
    name: "Google Calendar",
    description: "A scheduled call goes into its owner's calendar with a reminder. Without a connected owner, into the calendar of whoever scheduled it.",
    docsUrl: "https://console.cloud.google.com/apis/credentials",
    fields: [
      { key: "clientId", label: "Client ID", placeholder: "...apps.googleusercontent.com" },
      { key: "clientSecret", label: "Client secret", placeholder: "GOCSPX-...", type: "password" },
    ],
  },
  {
    slug: "resend",
    name: "Resend",
    description: "Sends the emails of the CRM and logs every one.",
    testable: true,
    docsUrl: "https://resend.com/api-keys",
    fields: [
      { key: "apiKey", label: "API key", placeholder: "re_...", type: "password" },
      { key: "fromEmail", label: "Sender email", placeholder: "name@company.com" },
      { key: "fromName", label: "Sender name", placeholder: "Nagy Péter" },
    ],
  },
];

/** Planned, nothing to press yet. */
export const PLANNED = [
  { name: "Twilio", description: "Call log and text messages." },
  { name: "Számlázz.hu", description: "Invoice import and sync." },
  { name: "NAV Online Számla", description: "Checks invoices against NAV." },
];
