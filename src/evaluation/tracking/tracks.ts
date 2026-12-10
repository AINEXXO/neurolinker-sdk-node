import { NeuroLinkerConfigError } from "../../errors.js";
import { buildUrl, fetchJson } from "../../http.js";

/**
 * What a track scores: `"queries_and_retrievals"` (the default: every query
 * and every search inside it) or `"retrievals_only"` (only the searches).
 */
export type TrackScope = "queries_and_retrievals" | "retrievals_only";

const TRACK_SCOPES: ReadonlySet<string> = new Set<TrackScope>([
  "queries_and_retrievals",
  "retrievals_only",
]);

/** Longest track name the API accepts, in characters. */
const MAX_TRACK_NAME_LENGTH = 200;
/** Bounds of the `limit` query parameter of the list reads. */
const MIN_LIMIT = 1;
const MAX_LIMIT = 500;
const DEFAULT_LIMIT = 100;

function validateScope(scope: unknown): asserts scope is TrackScope {
  if (typeof scope !== "string" || !TRACK_SCOPES.has(scope)) {
    throw new NeuroLinkerConfigError(
      `scope must be one of ${JSON.stringify(Array.from(TRACK_SCOPES))}, got ${JSON.stringify(scope)}.`,
    );
  }
}

function requireTrackUid(trackUid: string): void {
  if (!trackUid) {
    throw new NeuroLinkerConfigError("trackUid must be a non-empty string.");
  }
}

function resolveLimit(limit: number | undefined): number {
  const value = limit ?? DEFAULT_LIMIT;
  if (!Number.isInteger(value) || value < MIN_LIMIT || value > MAX_LIMIT) {
    throw new NeuroLinkerConfigError(
      `limit must be an integer between ${MIN_LIMIT} and ${MAX_LIMIT}, got ${JSON.stringify(limit)}.`,
    );
  }
  return value;
}

export class TracksResource {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly timeoutS: number,
  ) {}

  /**
   * POST /v1/eval/tracks — create a track (a long-lived container for continuous
   * evaluation of a production RAG). `name` is 1-200 characters; `scope`
   * defaults to `"queries_and_retrievals"` on the server. Returns the body
   * carrying `track_uid` (keep it: it's what you pass to `instrument`).
   */
  async create(args: { name: string; scope?: TrackScope }): Promise<Record<string, unknown>> {
    if (!args.name) {
      throw new NeuroLinkerConfigError("name must be a non-empty string.");
    }
    if (Array.from(args.name).length > MAX_TRACK_NAME_LENGTH) {
      throw new NeuroLinkerConfigError(
        `name must be at most ${MAX_TRACK_NAME_LENGTH} characters.`,
      );
    }
    const body: Record<string, unknown> = { name: args.name };
    if (args.scope !== undefined) {
      validateScope(args.scope);
      body.scope = args.scope;
    }
    return await fetchJson<Record<string, unknown>>({
      url: buildUrl(this.baseUrl, "/v1/eval/tracks"),
      method: "POST",
      token: this.token,
      timeoutS: this.timeoutS,
      body,
    });
  }

  /** GET /v1/eval/tracks — all the caller's tracks (active + disabled), each
   * carrying its `active` flag and `scope`. */
  async list(): Promise<Record<string, unknown>> {
    return await fetchJson<Record<string, unknown>>({
      url: buildUrl(this.baseUrl, "/v1/eval/tracks"),
      method: "GET",
      token: this.token,
      timeoutS: this.timeoutS,
    });
  }

  /**
   * PATCH /v1/eval/tracks/{trackUid} — change `active` and/or `scope` in one
   * call (at least one is required). While disabled, ingest refuses the
   * track's traces and the evaluator skips it; the historical records stay
   * readable. A new scope applies to traces evaluated from then on. Returns
   * the updated track.
   */
  async update(
    trackUid: string,
    args: { active?: boolean; scope?: TrackScope },
  ): Promise<Record<string, unknown>> {
    requireTrackUid(trackUid);
    const body: Record<string, unknown> = {};
    if (args.active !== undefined) {
      if (typeof args.active !== "boolean") {
        throw new NeuroLinkerConfigError("active must be a boolean.");
      }
      body.active = args.active;
    }
    if (args.scope !== undefined) {
      validateScope(args.scope);
      body.scope = args.scope;
    }
    if (Object.keys(body).length === 0) {
      throw new NeuroLinkerConfigError("give at least one of: active, scope.");
    }
    return await fetchJson<Record<string, unknown>>({
      url: buildUrl(this.baseUrl, `/v1/eval/tracks/${trackUid}`),
      method: "PATCH",
      token: this.token,
      timeoutS: this.timeoutS,
      body,
    });
  }

  /** Enable or disable a track: `update(trackUid, { active })`. */
  async setActive(trackUid: string, args: { active: boolean }): Promise<Record<string, unknown>> {
    return await this.update(trackUid, { active: args.active });
  }

  /** Change what a track scores: `update(trackUid, { scope })`. */
  async setScope(trackUid: string, args: { scope: TrackScope }): Promise<Record<string, unknown>> {
    return await this.update(trackUid, { scope: args.scope });
  }
}

export class QueriesResource {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly timeoutS: number,
  ) {}

  /** GET /v1/eval/tracks/{trackUid}/queries — per-query rows, most recent first.
   * `limit` is 1-500 (default 100). */
  async list(trackUid: string, opts?: { limit?: number }): Promise<Record<string, unknown>> {
    requireTrackUid(trackUid);
    const limit = resolveLimit(opts?.limit);
    return await fetchJson<Record<string, unknown>>({
      url: buildUrl(this.baseUrl, `/v1/eval/tracks/${trackUid}/queries?limit=${limit}`),
      method: "GET",
      token: this.token,
      timeoutS: this.timeoutS,
    });
  }

  /** GET /v1/eval/tracks/{trackUid}/queries/{traceId} — drill-down for one query. */
  async get(trackUid: string, traceId: string): Promise<Record<string, unknown>> {
    if (!trackUid || !traceId) {
      throw new NeuroLinkerConfigError("trackUid and traceId must be non-empty.");
    }
    return await fetchJson<Record<string, unknown>>({
      url: buildUrl(this.baseUrl, `/v1/eval/tracks/${trackUid}/queries/${traceId}`),
      method: "GET",
      token: this.token,
      timeoutS: this.timeoutS,
    });
  }
}

export class RetrievalsResource {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly timeoutS: number,
  ) {}

  /** GET /v1/eval/tracks/{trackUid}/retrievals — per-search rows, most recent
   * first. `limit` is 1-500 (default 100). */
  async list(trackUid: string, opts?: { limit?: number }): Promise<Record<string, unknown>> {
    requireTrackUid(trackUid);
    const limit = resolveLimit(opts?.limit);
    return await fetchJson<Record<string, unknown>>({
      url: buildUrl(this.baseUrl, `/v1/eval/tracks/${trackUid}/retrievals?limit=${limit}`),
      method: "GET",
      token: this.token,
      timeoutS: this.timeoutS,
    });
  }

  /** GET /v1/eval/tracks/{trackUid}/retrievals/{spanId} — one search with its
   * judged documents. */
  async get(trackUid: string, spanId: string): Promise<Record<string, unknown>> {
    if (!trackUid || !spanId) {
      throw new NeuroLinkerConfigError("trackUid and spanId must be non-empty.");
    }
    return await fetchJson<Record<string, unknown>>({
      url: buildUrl(this.baseUrl, `/v1/eval/tracks/${trackUid}/retrievals/${spanId}`),
      method: "GET",
      token: this.token,
      timeoutS: this.timeoutS,
    });
  }
}
