import { NeuroLinkerConfigError } from "../errors.js";
import { buildUrl, fetchJson, fetchVoid } from "../http.js";

// Key names the API accepts: letters, digits, `_` and `-` (the Secret Manager
// ID suffix), e.g. `pinecone` or `embedding-text_dense`.
const KEY_NAME = /^[A-Za-z0-9_-]+$/;

/**
 * Third-party keys (vector DB, embedding provider) that NeuroLinker saved for
 * the caller when they were given on a job. Only names, services and dates
 * are ever returned, never a key value.
 */
export class ExternalKeysResource {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly timeoutS: number,
  ) {}

  /**
   * GET /v1/management/external-keys. Returns `{keys: [{name, kind, service,
   * vector_field, created_at, updated_at}]}`, where `kind` is `"vector_db"` or
   * `"embedding"`, most recently updated first.
   */
  async list(): Promise<Record<string, unknown>> {
    return await fetchJson({
      url: buildUrl(this.baseUrl, "/v1/management/external-keys"),
      method: "GET",
      token: this.token,
      timeoutS: this.timeoutS,
    });
  }

  /**
   * DELETE /v1/management/external-keys/{name}: delete a saved key and every
   * version of it. Idempotent: a key that is already gone also succeeds. A run
   * still waiting to use the key fails with a message that it was deleted.
   */
  async delete(name: string): Promise<void> {
    if (typeof name !== "string" || !KEY_NAME.test(name)) {
      throw new NeuroLinkerConfigError(
        "name must be a saved key name: letters, digits, '_' or '-' only.",
      );
    }
    return await fetchVoid({
      url: buildUrl(this.baseUrl, `/v1/management/external-keys/${name}`),
      method: "DELETE",
      token: this.token,
      timeoutS: this.timeoutS,
    });
  }
}
