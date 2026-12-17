import { NeuroLinkerConfigError } from "../errors.js";
import { buildUrl, fetchJson, fetchMultipart } from "../http.js";

export type DocumentUpload = { filename: string; content: Buffer };
/** How pictures and tables are described during full extraction. `"base"`
 * (the server default, and the only mode): one model call per content type
 * per page writes each element's description. */
export type EnrichmentMode = "base";

const VALID_ENRICHMENT_MODES = new Set<EnrichmentMode>(["base"]);
// Top-level metadata field names may not start with these: each field reaches
// the vector load as `meta_<name>`, next to the record's `item_*` and `chunk_*`
// keys (same rule as the API).
const RECORD_PREFIXES = ["item_", "chunk_", "meta_"] as const;

/**
 * How the tables and charts of a full extraction are re-read by a vision model:
 * - `"off"`: no re-read; the layout model's reading is kept (fastest, cheapest).
 * - `"standard"`: every page with a table or a chart is re-read by a large
 *   vision model (what `tableReread: true` runs).
 * - `"max"`: every page with a table is re-read whole by a stronger vision
 *   model (the standard model covers what it leaves unread, or takes over if it
 *   fails); pages with charts only get the standard re-read. Best for dense or
 *   complex tables; slower, and may be billed differently from standard.
 */
export type TableRereadMode = "off" | "standard" | "max";

const VALID_TABLE_REREAD_MODES = new Set<TableRereadMode>(["off", "standard", "max"]);

interface FormPayloadFields {
  urls?: string[];
  alias?: string;
  description?: string;
  jsonSchema?: Record<string, unknown>;
  enrichmentMode?: EnrichmentMode;
  tableReread?: boolean;
  tableRereadMode?: TableRereadMode;
}

/** Arguments of `extractFieldsFromMarkdown`: exactly one of `documentIds`
 * and `bucketUid` names the source documents. */
export type MarkdownFieldExtractionArgs = {
  jsonSchema: Record<string, unknown>;
  alias?: string;
  description?: string;
} & (
  | { documentIds: string[]; bucketUid?: never }
  | { bucketUid: string; documentIds?: never }
);

function validateSubmitModes(args: {
  hasDocs: boolean;
  hasUrls: boolean;
  methodLabel: string;
}): void {
  if (args.hasDocs && args.hasUrls) {
    throw new NeuroLinkerConfigError(
      `Invalid ${args.methodLabel} call: provide either 'documents' or 'urls', not both.`,
    );
  }
  if (!args.hasDocs && !args.hasUrls) {
    throw new NeuroLinkerConfigError(
      `Invalid ${args.methodLabel} call: you must provide either 'documents' or 'urls'.`,
    );
  }
}

function validateJsonSchema(jsonSchema: unknown): asserts jsonSchema is Record<string, unknown> {
  if (
    !jsonSchema ||
    typeof jsonSchema !== "object" ||
    Array.isArray(jsonSchema)
  ) {
    throw new NeuroLinkerConfigError(
      `json_schema must be a plain object conforming to JSON Schema Draft 7 (supported subset). Got: ${
        Array.isArray(jsonSchema) ? "array" : typeof jsonSchema
      }`,
    );
  }
  if (Object.keys(jsonSchema).length === 0) {
    throw new NeuroLinkerConfigError("json_schema cannot be empty.");
  }
}

/**
 * Reject a markdown field extraction schema whose top-level property names
 * start with a record namespace (`item_`, `chunk_`, `meta_`, any case), as
 * the API does. Nested properties never become record fields.
 */
function validateNoReservedFieldNames(jsonSchema: Record<string, unknown>): void {
  const properties = jsonSchema.properties;
  if (!properties || typeof properties !== "object") return;
  for (const key of Object.keys(properties)) {
    const prefix = RECORD_PREFIXES.find((p) => key.toLowerCase().startsWith(p));
    if (prefix !== undefined) {
      throw new NeuroLinkerConfigError(
        `$.properties.${key}: names starting with '${prefix}' are reserved for the fields Neurolinker adds to each chunk record. Rename the field.`,
      );
    }
  }
}

function validateEnrichmentMode(
  enrichmentMode: string | undefined,
): asserts enrichmentMode is EnrichmentMode | undefined {
  if (enrichmentMode === undefined) return;
  if (!VALID_ENRICHMENT_MODES.has(enrichmentMode as EnrichmentMode)) {
    throw new NeuroLinkerConfigError(
      `enrichmentMode must be one of ${JSON.stringify(Array.from(VALID_ENRICHMENT_MODES))}, got ${JSON.stringify(enrichmentMode)}.`,
    );
  }
}

function validateTableReread(tableReread: unknown): void {
  if (tableReread !== undefined && typeof tableReread !== "boolean") {
    throw new NeuroLinkerConfigError(
      `tableReread must be a boolean, got ${JSON.stringify(tableReread)}.`,
    );
  }
}

/**
 * Validate `tableRereadMode` like the API does: a known value, and not a
 * re-read mode when `tableReread` is `false` (only `"off"` agrees with it).
 */
function validateTableRereadMode(tableRereadMode: unknown, tableReread: unknown): void {
  if (tableRereadMode === undefined) return;
  if (!VALID_TABLE_REREAD_MODES.has(tableRereadMode as TableRereadMode)) {
    throw new NeuroLinkerConfigError(
      `tableRereadMode must be one of ${JSON.stringify(Array.from(VALID_TABLE_REREAD_MODES))}, got ${JSON.stringify(tableRereadMode)}.`,
    );
  }
  if (tableReread === false && tableRereadMode !== "off") {
    throw new NeuroLinkerConfigError(
      `tableReread false cannot be combined with tableRereadMode ${JSON.stringify(tableRereadMode)}: omit tableReread or use tableRereadMode "off".`,
    );
  }
}

function validateMarkdownTargets(documentIds: unknown, bucketUid: unknown): void {
  if ((documentIds === undefined) === (bucketUid === undefined)) {
    throw new NeuroLinkerConfigError(
      "Invalid extractFieldsFromMarkdown call: provide exactly one of 'documentIds' or 'bucketUid'.",
    );
  }
  if (
    documentIds !== undefined &&
    (!Array.isArray(documentIds) || documentIds.length === 0)
  ) {
    throw new NeuroLinkerConfigError("documentIds must be a non-empty array.");
  }
  if (bucketUid !== undefined && (typeof bucketUid !== "string" || !bucketUid)) {
    throw new NeuroLinkerConfigError("bucketUid must be a non-empty string.");
  }
}

function encodeFormPayload(fields: FormPayloadFields): string {
  const payload: Record<string, unknown> = {};
  if (fields.urls && fields.urls.length > 0) payload.documents_url = fields.urls;
  if (fields.alias) payload.alias = fields.alias;
  if (fields.description) payload.description = fields.description;
  if (fields.jsonSchema !== undefined) payload.json_schema = fields.jsonSchema;
  if (fields.enrichmentMode !== undefined) payload.enrichment_mode = fields.enrichmentMode;
  if (fields.tableReread !== undefined) payload.table_reread = fields.tableReread;
  if (fields.tableRereadMode !== undefined) payload.table_reread_mode = fields.tableRereadMode;
  return JSON.stringify(payload);
}

function appendDocuments(fd: FormData, documents: DocumentUpload[]): void {
  documents.forEach((doc, idx) => {
    const safeName = doc.filename || `document_${idx}.pdf`;
    const blobPart = new Uint8Array(doc.content);
    const blob = new Blob([blobPart], { type: "application/pdf" });
    fd.append("documents", blob, safeName);
  });
}

export class ExtractResource {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly timeoutS: number,
  ) {}

  async extract(args: {
    documents?: DocumentUpload[];
    urls?: string[];
    alias?: string;
    description?: string;
    enrichmentMode?: EnrichmentMode;
    tableReread?: boolean;
    tableRereadMode?: TableRereadMode;
  }): Promise<Record<string, unknown>> {
    const hasDocs = !!args.documents && args.documents.length > 0;
    const hasUrls = !!args.urls && args.urls.length > 0;
    validateSubmitModes({ hasDocs, hasUrls, methodLabel: "extract" });
    validateEnrichmentMode(args.enrichmentMode);
    validateTableReread(args.tableReread);
    validateTableRereadMode(args.tableRereadMode, args.tableReread);

    const url = buildUrl(this.baseUrl, "/v1/extract");
    const fd = new FormData();
    fd.set(
      "form",
      encodeFormPayload({
        urls: hasUrls ? args.urls : undefined,
        alias: args.alias,
        description: args.description,
        enrichmentMode: args.enrichmentMode,
        tableReread: args.tableReread,
        tableRereadMode: args.tableRereadMode,
      }),
    );
    if (hasDocs) appendDocuments(fd, args.documents!);

    return await fetchMultipart({
      url,
      token: this.token,
      timeoutS: this.timeoutS,
      formData: fd,
    });
  }

  async extractFields(args: {
    jsonSchema: Record<string, unknown>;
    documents?: DocumentUpload[];
    urls?: string[];
    alias?: string;
    description?: string;
  }): Promise<Record<string, unknown>> {
    const hasDocs = !!args.documents && args.documents.length > 0;
    const hasUrls = !!args.urls && args.urls.length > 0;
    validateSubmitModes({ hasDocs, hasUrls, methodLabel: "extractFields" });
    validateJsonSchema(args.jsonSchema);

    const url = buildUrl(this.baseUrl, "/v1/extract-fields");
    const fd = new FormData();

    fd.set(
      "form",
      encodeFormPayload({
        urls: hasUrls ? args.urls : undefined,
        alias: args.alias,
        description: args.description,
        jsonSchema: args.jsonSchema,
      }),
    );

    if (hasDocs) appendDocuments(fd, args.documents!);

    return await fetchMultipart({
      url,
      token: this.token,
      timeoutS: this.timeoutS,
      formData: fd,
    });
  }

  /**
   * POST /v1/extract-fields-from-markdown
   *
   * Extracts scalar fields from the markdown of already full-extracted documents
   * (no upload). Name the documents with exactly one of `documentIds` (the
   * `document_uid` values of completed full-extraction documents) or
   * `bucketUid` (every document the bucket points at). The response carries a
   * `document_map` mapping each source `document_uid` to a new one: use the new
   * ids for polling (`status.request` / `waitForRequest`) and retrieval
   * (`documents.scalars`). See `extractMarkdownDocumentIds`. Source documents
   * rejected at submit are listed in the response's `skipped`. Top-level
   * schema fields may not start with `item_`, `chunk_` or `meta_`: each field
   * becomes the record key `meta_<name>` at vector load.
   */
  async extractFieldsFromMarkdown(
    args: MarkdownFieldExtractionArgs,
  ): Promise<Record<string, unknown>> {
    validateMarkdownTargets(args.documentIds, args.bucketUid);
    validateJsonSchema(args.jsonSchema);
    validateNoReservedFieldNames(args.jsonSchema);

    const url = buildUrl(this.baseUrl, "/v1/extract-fields-from-markdown");
    const body: Record<string, unknown> = {};
    if (args.documentIds !== undefined) body.document_ids = args.documentIds;
    if (args.bucketUid !== undefined) body.bucket_uid = args.bucketUid;
    body.json_schema = args.jsonSchema;
    if (args.alias) body.alias = args.alias;
    if (args.description) body.description = args.description;

    return await fetchJson({
      url,
      method: "POST",
      token: this.token,
      timeoutS: this.timeoutS,
      body,
    });
  }

  async generateSchema(args: { description: string }): Promise<Record<string, unknown>> {
    if (!args.description || !args.description.trim()) {
      throw new NeuroLinkerConfigError("description must be a non-empty string.");
    }

    const url = buildUrl(this.baseUrl, "/v1/generate-schema");
    return await fetchJson({
      url,
      method: "POST",
      token: this.token,
      timeoutS: this.timeoutS,
      body: { description: args.description },
    });
  }
}
