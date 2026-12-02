/**
 * Browser side of the /discover research tracking.
 *
 * - Random ids only (crypto). No fingerprinting, no keystrokes, no cursor data.
 * - The visitor id is kept in localStorage ONLY after the visitor agrees to
 *   step-by-step measurement. The session id lives in sessionStorage.
 * - Browser storage is only for continuity and retry; the research record is
 *   whatever the server confirms it has saved.
 * - Delivery is best-effort, batched and deduplicated by event id. Failures
 *   never block the page.
 */
import type { ExposureInput } from "./validation";

export function randomId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Unbiased Fisher–Yates shuffle with crypto randomness. */
export function shuffled<T>(list: readonly T[], rand: () => number = cryptoRandom): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function cryptoRandom(): number {
  const a = new Uint32Array(1);
  globalThis.crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
}

export const STATE_KEY = "kl-discover-state-v1";
export const VISITOR_KEY = "kl-discover-visitor-v1";
const QUEUE_KEY = "kl-discover-queue-v1";

export function readJson<T>(storage: "local" | "session", key: string): T | null {
  try {
    const s = storage === "local" ? window.localStorage : window.sessionStorage;
    const raw = s.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeJson(storage: "local" | "session", key: string, value: unknown) {
  try {
    const s = storage === "local" ? window.localStorage : window.sessionStorage;
    if (value === null) s.removeItem(key);
    else s.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: continuity is simply not kept */
  }
}

export interface VisitorRecord {
  visitorId: string;
  originalSource: string;
  firstSeenAt: string;
}

export interface SessionPayload {
  sessionId: string;
  visitorId: string | null;
  version: string;
  measured: boolean;
  originalSource: string;
  utm: { source: string | null; medium: string | null; campaign: string | null; content: string | null };
  referrerHost: string | null;
  deviceClass: "phone" | "tablet" | "desktop" | "unknown";
  cardOrder: string[];
}

export interface QueuedEvent {
  eventId: string;
  name: string;
  step?: string;
  product?: string;
  size?: string;
  priceExposureId?: string;
  props?: Record<string, string | number | boolean | null | string[]>;
  at: string;
}

interface Queue {
  sessionId: string;
  events: QueuedEvent[];
  exposures: ExposureInput[];
  response: Record<string, unknown> | null;
}

/**
 * Batches events for one session and sends them to /api/discover/track.
 * Only used when the visitor agreed to measurement.
 */
export class Tracker {
  private queue: Queue;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sending = false;
  private failures = 0;

  constructor(private readonly session: () => SessionPayload | null) {
    this.queue = { sessionId: "", events: [], exposures: [], response: null };
  }

  private persist() {
    writeJson("session", QUEUE_KEY, this.queue);
  }

  private enabled(): SessionPayload | null {
    const s = this.session();
    if (!s || !s.measured || !s.visitorId) return null;
    if (this.queue.sessionId !== s.sessionId) {
      // Resume undelivered items for this session (e.g. after a refresh), otherwise start empty.
      const saved = readJson<Queue>("session", QUEUE_KEY);
      this.queue = saved && saved.sessionId === s.sessionId ? saved : { sessionId: s.sessionId, events: [], exposures: [], response: null };
    }
    return s;
  }

  event(e: Omit<QueuedEvent, "eventId" | "at">) {
    if (!this.enabled()) return;
    this.queue.events.push({ ...e, eventId: randomId(), at: new Date().toISOString() });
    if (this.queue.events.length > 300) this.queue.events.splice(0, this.queue.events.length - 300);
    this.persist();
    this.schedule();
  }

  exposure(e: ExposureInput) {
    if (!this.enabled()) return;
    this.queue.exposures.push(e);
    this.persist();
    this.schedule();
  }

  response(r: Record<string, unknown>) {
    if (!this.enabled()) return;
    this.queue.response = r;
    this.persist();
    this.schedule();
  }

  private schedule(delay = 800) {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, delay);
  }

  /** Sends what is queued. Safe to call often; never throws. */
  async flush(keepalive = false): Promise<void> {
    const s = this.enabled();
    if (!s || this.sending) return;
    const events = this.queue.events.slice(0, 20);
    const exposures = this.queue.exposures.slice(0, 20);
    const response = this.queue.response;
    if (!events.length && !exposures.length && !response) return;
    this.sending = true;
    try {
      const res = await fetch("/api/discover/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session: s, events, exposures, response }),
        keepalive,
      });
      if (res.ok) {
        const sentIds = new Set(events.map((e) => e.eventId));
        const sentExp = new Set(exposures.map((e) => e.exposureId));
        this.queue.events = this.queue.events.filter((e) => !sentIds.has(e.eventId));
        this.queue.exposures = this.queue.exposures.filter((e) => !sentExp.has(e.exposureId));
        if (this.queue.response === response) this.queue.response = null;
        this.failures = 0;
      } else if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        // Rejected (e.g. invalid): drop this batch rather than retrying forever.
        const sentIds = new Set(events.map((e) => e.eventId));
        this.queue.events = this.queue.events.filter((e) => !sentIds.has(e.eventId));
        this.queue.exposures = this.queue.exposures.slice(exposures.length);
        if (this.queue.response === response) this.queue.response = null;
      } else {
        this.failures++;
      }
    } catch {
      this.failures++;
    } finally {
      this.sending = false;
      this.persist();
    }
    if (this.queue.events.length || this.queue.exposures.length || this.queue.response) {
      if (this.failures < 6) this.schedule(this.failures ? Math.min(30000, 1000 * 2 ** this.failures) : 200);
    }
  }
}
