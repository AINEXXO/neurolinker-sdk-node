import { waitForTerminalStatus } from "../polling.js";
import { DocumentsResource } from "./documents.js";
import {
  DocumentUpload,
  EnrichmentMode,
  ExtractResource,
  TableRereadMode,
  type MarkdownFieldExtractionArgs,
} from "./extract.js";
import { extractStatus, extractionTimeoutSuffix } from "./helpers.js";
import { StatusResource } from "./status.js";
import { TasksResource } from "./tasks.js";
import { ZipResource } from "./zip.js";

/**
 * Overall request statuses that end `waitForRequest`. The API reports
 * `processing` until every document is done, then `completed` (all
 * completed), `failed` (all failed) or `partial` (a mix of both).
 */
export const EXTRACTION_TERMINAL_STATES: ReadonlySet<string> = new Set([
  "completed",
  "failed",
  "partial",
]);

export class ExtractionModule {
  public readonly status: StatusResource;
  public readonly documents: DocumentsResource;

  private readonly _extract: ExtractResource;
  private readonly _tasks: TasksResource;
  private readonly _zip: ZipResource;

  private readonly timeoutS: number;
  private readonly pollIntervalS: number;
  private readonly pollMaxIntervalS: number;

  constructor(args: {
    baseUrl: string;
    token: string;
    timeoutS: number;
    pollIntervalS: number;
    pollMaxIntervalS: number;
  }) {
    this.timeoutS = args.timeoutS;
    this.pollIntervalS = args.pollIntervalS;
    this.pollMaxIntervalS = args.pollMaxIntervalS;

    this._extract = new ExtractResource(args.baseUrl, args.token, args.timeoutS);
    this._tasks = new TasksResource(args.baseUrl, args.token, args.timeoutS);
    this._zip = new ZipResource(args.baseUrl, args.token, args.timeoutS);
    this.status = new StatusResource(args.baseUrl, args.token, args.timeoutS);
    this.documents = new DocumentsResource(args.baseUrl, args.token, args.timeoutS);
  }

  async extract(args: {
    documents?: DocumentUpload[];
    urls?: string[];
    alias?: string;
    description?: string;
    /** `"base"` (server default, the only mode): one model call per content
     * type per page describes each picture and table. */
    enrichmentMode?: EnrichmentMode;
    /** Re-read pages with tables or charts with a large vision model
     * (server default true). `false` keeps the layout model's reading:
     * faster and cheaper, less accurate on tables and charts. */
    tableReread?: boolean;
    /** Refines `tableReread` (omit to let `tableReread` decide: `"standard"`
     * when true, `"off"` when false). `"off"`: no re-read. `"standard"`: every
     * page with a table or a chart is re-read by a large vision model.
     * `"max"`: every page with a table is re-read whole by a stronger vision
     * model, best for dense or complex tables; slower, and may be billed
     * differently from standard. With `tableReread: false` only `"off"` is
     * allowed. */
    tableRereadMode?: TableRereadMode;
  }): Promise<Record<string, unknown>> {
    return await this._extract.extract(args);
  }

  async extractFields(args: {
    jsonSchema: Record<string, unknown>;
    documents?: DocumentUpload[];
    urls?: string[];
    alias?: string;
    description?: string;
  }): Promise<Record<string, unknown>> {
    return await this._extract.extractFields(args);
  }

  /** Extract scalar fields from the markdown of already full-extracted
   * documents, named by exactly one of `documentIds` or `bucketUid`. */
  async extractFieldsFromMarkdown(
    args: MarkdownFieldExtractionArgs,
  ): Promise<Record<string, unknown>> {
    return await this._extract.extractFieldsFromMarkdown(args);
  }

  async generateSchema(args: { description: string }): Promise<Record<string, unknown>> {
    return await this._extract.generateSchema(args);
  }

  async listTasks(): Promise<Record<string, unknown>> {
    return await this._tasks.list();
  }

  async makeZip(args: {
    jobUid: string;
    documentUid?: string;
    localImages?: boolean;
    contentTypes?: string[];
  }): Promise<Record<string, unknown>> {
    return await this._zip.makeZip(args);
  }

  /**
   * Poll `GET /v1/request-status/{requestUid}` until the request is
   * `completed`, `failed` or `partial` (some documents completed, others
   * failed), and return the last status body. Check `status` (and each
   * `documents[].status`) on the result: `partial` is not a success.
   * A 404 (documents not registered yet) keeps polling. Throws on timeout.
   */
  async waitForRequest(
    requestUid: string,
    opts?: {
      timeoutS?: number;
      pollIntervalS?: number;
      pollMaxIntervalS?: number;
    },
  ): Promise<Record<string, unknown>> {
    return await waitForTerminalStatus<Record<string, unknown>>({
      fetchStatus: () => this.status.request(requestUid),
      extractStatus,
      timeoutS: opts?.timeoutS ?? this.timeoutS,
      pollIntervalS: opts?.pollIntervalS ?? this.pollIntervalS,
      pollMaxIntervalS: opts?.pollMaxIntervalS ?? this.pollMaxIntervalS,
      terminalStates: EXTRACTION_TERMINAL_STATES,
      identifier: `request ${requestUid}`,
      timeoutContext: extractionTimeoutSuffix,
    });
  }
}
