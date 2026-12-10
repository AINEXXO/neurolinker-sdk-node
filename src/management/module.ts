import { BucketsResource } from "./buckets.js";
import { ExternalKeysResource } from "./externalKeys.js";

export class ManagementModule {
  public readonly buckets: BucketsResource;
  /** Saved third-party keys: `.list()` and `.delete(name)`. */
  public readonly externalKeys: ExternalKeysResource;

  constructor(args: { baseUrl: string; token: string; timeoutS: number }) {
    this.buckets = new BucketsResource(args.baseUrl, args.token, args.timeoutS);
    this.externalKeys = new ExternalKeysResource(args.baseUrl, args.token, args.timeoutS);
  }
}
