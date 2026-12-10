import { describe, expect, it } from "vitest";
import { isUuid } from "../src/validation.js";

describe("isUuid (mirrors Python uuid.UUID)", () => {
  it.each([
    "6f1c3a52-0d4b-4c39-9e0a-2b8f5d7c1e01",
    "6F1C3A52-0D4B-4C39-9E0A-2B8F5D7C1E01",
    "6f1c3a520d4b4c399e0a2b8f5d7c1e01",
    "{6f1c3a52-0d4b-4c39-9e0a-2b8f5d7c1e01}",
    "urn:uuid:6f1c3a52-0d4b-4c39-9e0a-2b8f5d7c1e01",
  ])("accepts %s", (value) => {
    expect(isUuid(value)).toBe(true);
  });

  it.each(["", "req-1", "6f1c3a52-0d4b-4c39-9e0a-2b8f5d7c1e0", "6f1c3a52-0d4b-4c39-9e0a-2b8f5d7c1e0g"])(
    "rejects %j",
    (value) => {
      expect(isUuid(value)).toBe(false);
    },
  );

  it("rejects non-strings", () => {
    expect(isUuid(undefined)).toBe(false);
    expect(isUuid(123)).toBe(false);
  });
});
