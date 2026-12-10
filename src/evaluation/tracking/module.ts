import { QueriesResource, RetrievalsResource, TracksResource } from "./tracks.js";

export class TrackingModule {
  /** Track CRUD (`.tracks.create` / `.list` / `.update` / `.setActive` / `.setScope`). */
  public readonly tracks: TracksResource;

  private readonly _queries: QueriesResource;
  private readonly _retrievals: RetrievalsResource;

  constructor(args: { baseUrl: string; token: string; timeoutS: number }) {
    this.tracks = new TracksResource(args.baseUrl, args.token, args.timeoutS);
    this._queries = new QueriesResource(args.baseUrl, args.token, args.timeoutS);
    this._retrievals = new RetrievalsResource(args.baseUrl, args.token, args.timeoutS);
  }

  /** Per-query rows a track has accumulated, most recent first. */
  async queries(trackUid: string, opts?: { limit?: number }): Promise<Record<string, unknown>> {
    return await this._queries.list(trackUid, opts);
  }

  /** Drill-down for a single evaluated query. */
  async query(trackUid: string, traceId: string): Promise<Record<string, unknown>> {
    return await this._queries.get(trackUid, traceId);
  }

  /** Per-search rows a track has accumulated, most recent first:
   * `{track_uid, retrievals: [...]}`. */
  async retrievals(trackUid: string, opts?: { limit?: number }): Promise<Record<string, unknown>> {
    return await this._retrievals.list(trackUid, opts);
  }

  /** Drill-down for a single evaluated search, with its judged `documents`
   * (`position, id, score, content, relevance`). */
  async retrieval(trackUid: string, spanId: string): Promise<Record<string, unknown>> {
    return await this._retrievals.get(trackUid, spanId);
  }
}
