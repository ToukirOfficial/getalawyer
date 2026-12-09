import type { CalendarProvider } from "@gal/shared";
import { addDays, fromLondon, toLondon } from "../rules/london-time.js";

export interface Tokens {
  accessToken: string;
  /** Some refreshes return no new refresh token: keep the old one then. */
  refreshToken: string | null;
  expiresAt: Date;
}

export interface BusyEvent {
  /** The provider's event id, so our own booking events can be left out. */
  id: string;
  start: Date;
  end: Date;
}

export interface NewEvent {
  title: string;
  description: string;
  start: Date;
  end: Date;
}

/** The link was revoked or expired at the provider: only connecting again helps. */
export class CalendarAuthError extends Error {}

/** What calendar sync needs from Google or Microsoft (S-13). */
export interface CalendarClient {
  authUrl(redirectUri: string, state: string): string;
  exchange(code: string, redirectUri: string): Promise<Tokens>;
  refresh(refreshToken: string): Promise<Tokens>;
  accountEmail(accessToken: string): Promise<string>;
  busy(accessToken: string, from: Date, to: Date): Promise<BusyEvent[]>;
  createEvent(accessToken: string, event: NewEvent): Promise<string>;
  deleteEvent(accessToken: string, id: string): Promise<void>;
}

interface OAuthApp {
  clientId: string;
  clientSecret: string;
}

const TIMEOUT_MS = 15_000;

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.status === 401 || response.status === 403) {
    throw new CalendarAuthError(`The calendar refused access (${response.status})`);
  }
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    // invalid_grant = the refresh token was revoked or has run out.
    if (body.includes("invalid_grant"))
      throw new CalendarAuthError("The calendar link has expired");
    throw new Error(`The calendar answered ${response.status}`);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

const form = (values: Record<string, string>) => ({
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(values).toString(),
});

interface TokenAnswer {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
}
const toTokens = (answer: TokenAnswer): Tokens => ({
  accessToken: answer.access_token,
  refreshToken: answer.refresh_token ?? null,
  expiresAt: new Date(Date.now() + (answer.expires_in - 60) * 1000),
});

/** An all-day event covers whole UK days. */
const wholeDays = (startDate: string, endDate: string): { start: Date; end: Date } => ({
  start: fromLondon(startDate),
  end: fromLondon(endDate),
});

// ── Google ──────────────────────────────────────────────────────────────────────────────────

const GOOGLE_EVENTS = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export class GoogleCalendar implements CalendarClient {
  constructor(private readonly app: OAuthApp) {}

  authUrl(redirectUri: string, state: string): string {
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: this.app.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email https://www.googleapis.com/auth/calendar.events",
      access_type: "offline",
      prompt: "consent",
      state,
    }).toString();
    return url.toString();
  }

  async exchange(code: string, redirectUri: string): Promise<Tokens> {
    return toTokens(
      await call<TokenAnswer>(
        "https://oauth2.googleapis.com/token",
        form({
          code,
          client_id: this.app.clientId,
          client_secret: this.app.clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
      ),
    );
  }

  async refresh(refreshToken: string): Promise<Tokens> {
    return toTokens(
      await call<TokenAnswer>(
        "https://oauth2.googleapis.com/token",
        form({
          refresh_token: refreshToken,
          client_id: this.app.clientId,
          client_secret: this.app.clientSecret,
          grant_type: "refresh_token",
        }),
      ),
    );
  }

  async accountEmail(accessToken: string): Promise<string> {
    const me = await call<{ email?: string }>("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return me.email ?? "Google account";
  }

  async busy(accessToken: string, from: Date, to: Date): Promise<BusyEvent[]> {
    interface Item {
      id: string;
      status?: string;
      transparency?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
    }
    const events: BusyEvent[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < 20; page++) {
      const url = new URL(GOOGLE_EVENTS);
      url.search = new URLSearchParams({
        timeMin: from.toISOString(),
        timeMax: to.toISOString(),
        singleEvents: "true",
        maxResults: "2500",
        fields: "items(id,status,transparency,start,end),nextPageToken",
        ...(pageToken ? { pageToken } : {}),
      }).toString();
      const answer = await call<{ items?: Item[]; nextPageToken?: string }>(url.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      for (const item of answer.items ?? []) {
        // "Free" events and cancelled ones do not block anything.
        if (item.status === "cancelled" || item.transparency === "transparent") continue;
        if (item.start?.dateTime && item.end?.dateTime) {
          events.push({
            id: item.id,
            start: new Date(item.start.dateTime),
            end: new Date(item.end.dateTime),
          });
        } else if (item.start?.date && item.end?.date) {
          events.push({ id: item.id, ...wholeDays(item.start.date, item.end.date) });
        }
      }
      pageToken = answer.nextPageToken;
      if (!pageToken) break;
    }
    return events;
  }

  async createEvent(accessToken: string, event: NewEvent): Promise<string> {
    const created = await call<{ id: string }>(GOOGLE_EVENTS, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        summary: event.title,
        description: event.description,
        start: { dateTime: event.start.toISOString() },
        end: { dateTime: event.end.toISOString() },
      }),
    });
    return created.id;
  }

  async deleteEvent(accessToken: string, id: string): Promise<void> {
    const response = await fetch(`${GOOGLE_EVENTS}/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Already gone (deleted by the lawyer) counts as done.
    if (!response.ok && response.status !== 404 && response.status !== 410) {
      throw new Error(`The calendar answered ${response.status}`);
    }
  }
}

// ── Microsoft (Outlook) ────────────────────────────────────────────────────────────────────

const GRAPH = "https://graph.microsoft.com/v1.0";
const MS_TOKEN = "https://login.microsoftonline.com/common/oauth2/v2.0/token";
const MS_SCOPE = "offline_access openid email User.Read Calendars.ReadWrite";

export class OutlookCalendar implements CalendarClient {
  constructor(private readonly app: OAuthApp) {}

  authUrl(redirectUri: string, state: string): string {
    const url = new URL("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    url.search = new URLSearchParams({
      client_id: this.app.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      response_mode: "query",
      scope: MS_SCOPE,
      state,
    }).toString();
    return url.toString();
  }

  async exchange(code: string, redirectUri: string): Promise<Tokens> {
    return toTokens(
      await call<TokenAnswer>(
        MS_TOKEN,
        form({
          code,
          client_id: this.app.clientId,
          client_secret: this.app.clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
          scope: MS_SCOPE,
        }),
      ),
    );
  }

  async refresh(refreshToken: string): Promise<Tokens> {
    return toTokens(
      await call<TokenAnswer>(
        MS_TOKEN,
        form({
          refresh_token: refreshToken,
          client_id: this.app.clientId,
          client_secret: this.app.clientSecret,
          grant_type: "refresh_token",
          scope: MS_SCOPE,
        }),
      ),
    );
  }

  async accountEmail(accessToken: string): Promise<string> {
    const me = await call<{ mail?: string | null; userPrincipalName?: string }>(`${GRAPH}/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return me.mail ?? me.userPrincipalName ?? "Microsoft account";
  }

  async busy(accessToken: string, from: Date, to: Date): Promise<BusyEvent[]> {
    interface Item {
      id: string;
      isCancelled?: boolean;
      showAs?: string;
      start: { dateTime: string };
      end: { dateTime: string };
    }
    const url = new URL(`${GRAPH}/me/calendarView`);
    url.search = new URLSearchParams({
      startDateTime: from.toISOString(),
      endDateTime: to.toISOString(),
      $select: "id,isCancelled,showAs,start,end",
      $top: "500",
    }).toString();
    const events: BusyEvent[] = [];
    let next: string | undefined = url.toString();
    for (let page = 0; next && page < 20; page++) {
      const answer: { value?: Item[]; "@odata.nextLink"?: string } = await call(next, {
        // Times come back in UTC, without an offset.
        headers: { Authorization: `Bearer ${accessToken}`, Prefer: 'outlook.timezone="UTC"' },
      });
      for (const item of answer.value ?? []) {
        if (item.isCancelled || item.showAs === "free") continue;
        events.push({
          id: item.id,
          start: new Date(`${item.start.dateTime.slice(0, 19)}Z`),
          end: new Date(`${item.end.dateTime.slice(0, 19)}Z`),
        });
      }
      next = answer["@odata.nextLink"];
    }
    return events;
  }

  async createEvent(accessToken: string, event: NewEvent): Promise<string> {
    const created = await call<{ id: string }>(`${GRAPH}/me/events`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        subject: event.title,
        body: { contentType: "text", content: event.description },
        start: { dateTime: event.start.toISOString().slice(0, 19), timeZone: "UTC" },
        end: { dateTime: event.end.toISOString().slice(0, 19), timeZone: "UTC" },
      }),
    });
    return created.id;
  }

  async deleteEvent(accessToken: string, id: string): Promise<void> {
    const response = await fetch(`${GRAPH}/me/events/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok && response.status !== 404) {
      throw new Error(`The calendar answered ${response.status}`);
    }
  }
}

// ── Stand-in (no OAuth keys on this machine) ────────────────────────────────────────────────

/**
 * Links a made-up calendar so the screens and the slot rule can be tried locally: it is busy
 * 12:00–13:00 UK time every weekday, and writing an event only logs it. Never used in production.
 */
export class StandInCalendar implements CalendarClient {
  constructor(private readonly provider: CalendarProvider) {}

  authUrl(redirectUri: string, state: string): string {
    const url = new URL(redirectUri);
    url.searchParams.set("state", state);
    url.searchParams.set("code", "stand-in");
    return url.toString();
  }

  exchange(): Promise<Tokens> {
    return Promise.resolve({
      accessToken: "stand-in",
      refreshToken: "stand-in",
      expiresAt: new Date(Date.now() + 3_600_000),
    });
  }

  refresh(): Promise<Tokens> {
    return this.exchange();
  }

  accountEmail(): Promise<string> {
    return Promise.resolve(
      this.provider === "google" ? "test.calendar@gmail.example" : "test.calendar@outlook.example",
    );
  }

  busy(_token: string, from: Date, to: Date): Promise<BusyEvent[]> {
    const events: BusyEvent[] = [];
    for (let day = toLondon(from).date; fromLondon(day) < to; day = addDays(day, 1)) {
      const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
      if (weekday > 4) continue;
      events.push({
        id: `stand-in-${day}`,
        start: fromLondon(day, 12 * 60),
        end: fromLondon(day, 13 * 60),
      });
    }
    return Promise.resolve(events);
  }

  createEvent(_token: string, event: NewEvent): Promise<string> {
    return Promise.resolve(
      `stand-in-event-${event.start.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
    );
  }

  deleteEvent(): Promise<void> {
    return Promise.resolve();
  }
}
