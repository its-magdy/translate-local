import { describe, test, expect } from "bun:test";
import { TlError } from "../errors";

describe("TlError", () => {
  test("captures tag, message, and hint", () => {
    const e = new TlError("FILE_NOT_FOUND", "missing", "check the path");
    expect(e.tag).toBe("FILE_NOT_FOUND");
    expect(e.message).toBe("missing");
    expect(e.hint).toBe("check the path");
    expect(e.name).toBe("TlError");
    expect(e instanceof Error).toBe(true);
  });

  test("preserves cause when provided", () => {
    const cause = new Error("underlying");
    const e = new TlError("FILE_PARSE_FAILED", "bad json", "validate first", cause);
    expect(e.cause).toBe(cause);
  });
});
