import { NeuroLinkerConfigError } from "../errors.js";
import { buildUrl, fetchJson, fetchVoid } from "../http.js";
import { isUuid } from "../validation.js";

/** Longest bucket name the API accepts, in characters. */
export const MAX_BUCKET_NAME_LENGTH = 200;

export interface BucketSource {
  requestUid: string;
  docUids?: string[];
}

/**
 * Check a bucket name as the API does: 1-200 characters, not blank, no
 * control characters. The name is sent as given; the API trims it.
 */
function validateBucketName(name: unknown): asserts name is string {
  if (typeof name !== "string" || !name) {
    throw new NeuroLinkerConfigError("name must be a non-empty string.");
  }
  // Count code points, as the API does, not UTF-16 units.
  if (Array.from(name).length > MAX_BUCKET_NAME_LENGTH) {
    throw new NeuroLinkerConfigError(
      `name must be at most ${MAX_BUCKET_NAME_LENGTH} characters.`,
    );
  }
  const trimmed = name.trim();
  if (!trimmed) {
    throw new NeuroLinkerConfigError("name must not be blank.");
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new NeuroLinkerConfigError("name must not contain control characters.");
  }
}

function requireBucketUid(bucketUid: string): void {
  if (!bucketUid) {
    throw new NeuroLinkerConfigError("bucketUid must be a non-empty string.");
  }
}

function validateSources(sources: unknown): asserts sources is BucketSource[] {
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new NeuroLinkerConfigError("sources must be a non-empty list.");
  }
  sources.forEach((src, idx) => {
    if (!src || typeof src !== "object" || Array.isArray(src)) {
      throw new NeuroLinkerConfigError(
        `sources[${idx}] must be an object with 'requestUid' (and optional 'docUids').`,
      );
    }
    const { requestUid, docUids } = src as Record<string, unknown>;
    if (typeof requestUid !== "string" || !requestUid) {
      throw new NeuroLinkerConfigError(
        `sources[${idx}].requestUid must be a non-empty string.`,
      );
    }
    if (!isUuid(requestUid)) {
      throw new NeuroLinkerConfigError(`sources[${idx}].requestUid must be a valid UUID.`);
    }
    if (docUids !== undefined) {
      if (!Array.isArray(docUids)) {
        throw new NeuroLinkerConfigError(`sources[${idx}].docUids must be a list.`);
      }
      docUids.forEach((docUid, j) => {
        if (!isUuid(docUid)) {
          throw new NeuroLinkerConfigError(
            `sources[${idx}].docUids[${j}] must be a valid UUID.`,
          );
        }
      });
    }
  });
}

function toSourcePayload(s: BucketSource): Record<string, unknown> {
  const out: Record<string, unknown> = { request_uid: s.requestUid };
  if (s.docUids !== undefined) out.doc_uids = s.docUids;
  return out;
}

export class BucketsResource {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly timeoutS: number,
  ) {}

  /** POST /v1/management/buckets: create a bucket. Returns `{bucket_uid, name}`. */
  async create(args: { name: string }): Promise<Record<string, unknown>> {
    validateBucketName(args.name);
    return await fetchJson({
      url: buildUrl(this.baseUrl, "/v1/management/buckets"),
      method: "POST",
      token: this.token,
      timeoutS: this.timeoutS,
      body: { name: args.name },
    });
  }

  /**
   * POST /v1/management/buckets/{bucketUid}/sources: link extraction requests
   * (all their documents, or only `docUids`) to the bucket. Sources of the
   * same `requestUid` are merged. `requestUid` and `docUids` must be UUIDs.
   */
  async addSources(
    bucketUid: string,
    args: { sources: BucketSource[] },
  ): Promise<void> {
    requireBucketUid(bucketUid);
    validateSources(args.sources);

    return await fetchVoid({
      url: buildUrl(this.baseUrl, `/v1/management/buckets/${bucketUid}/sources`),
      method: "POST",
      token: this.token,
      timeoutS: this.timeoutS,
      body: { sources: args.sources.map(toSourcePayload) },
    });
  }

  /**
   * DELETE /v1/management/buckets/{bucketUid}/sources/document: unlink one
   * document from the bucket (the extraction itself is kept). A source left
   * with no document is dropped; removing a document the bucket does not hold
   * changes nothing. Throws `NeuroLinkerAPIError` with status 409 when the
   * document's source was added without `docUids` and its extraction has not
   * registered every document yet: retry once the extraction is done.
   */
  async removeDocument(
    bucketUid: string,
    args: { requestUid: string; docUid: string },
  ): Promise<void> {
    requireBucketUid(bucketUid);
    if (!isUuid(args.requestUid)) {
      throw new NeuroLinkerConfigError("requestUid must be a valid UUID.");
    }
    if (!isUuid(args.docUid)) {
      throw new NeuroLinkerConfigError("docUid must be a valid UUID.");
    }
    return await fetchVoid({
      url: buildUrl(this.baseUrl, `/v1/management/buckets/${bucketUid}/sources/document`),
      method: "DELETE",
      token: this.token,
      timeoutS: this.timeoutS,
      body: { request_uid: args.requestUid, doc_uid: args.docUid },
    });
  }

  /** PATCH /v1/management/buckets/{bucketUid}: rename a bucket. Returns `{bucket_uid, name}`. */
  async rename(bucketUid: string, args: { name: string }): Promise<Record<string, unknown>> {
    requireBucketUid(bucketUid);
    validateBucketName(args.name);
    return await fetchJson({
      url: buildUrl(this.baseUrl, `/v1/management/buckets/${bucketUid}`),
      method: "PATCH",
      token: this.token,
      timeoutS: this.timeoutS,
      body: { name: args.name },
    });
  }

  async list(): Promise<Record<string, unknown>> {
    return await fetchJson({
      url: buildUrl(this.baseUrl, "/v1/management/buckets"),
      method: "GET",
      token: this.token,
      timeoutS: this.timeoutS,
    });
  }

  async get(bucketUid: string): Promise<Record<string, unknown>> {
    requireBucketUid(bucketUid);
    return await fetchJson({
      url: buildUrl(this.baseUrl, `/v1/management/buckets/${bucketUid}`),
      method: "GET",
      token: this.token,
      timeoutS: this.timeoutS,
    });
  }

  async delete(bucketUid: string): Promise<void> {
    requireBucketUid(bucketUid);
    return await fetchVoid({
      url: buildUrl(this.baseUrl, `/v1/management/buckets/${bucketUid}`),
      method: "DELETE",
      token: this.token,
      timeoutS: this.timeoutS,
    });
  }
}
