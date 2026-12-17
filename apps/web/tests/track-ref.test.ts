import { describe, expect, it } from "vitest";
import { trackingRefFromSearch } from "../src/lib/track/ref";

describe("tracking link handoff", () => {
  it("reads the ref parameter", () => {
    expect(trackingRefFromSearch("?ref=CS-1042")).toBe("CS-1042");
  });

  it("decodes and trims a shared reference", () => {
    expect(trackingRefFromSearch("?ref=%20CS-1042%20")).toBe("CS-1042");
  });

  it("returns an empty string when there is no ref", () => {
    expect(trackingRefFromSearch("")).toBe("");
    expect(trackingRefFromSearch("?q=pot")).toBe("");
    expect(trackingRefFromSearch("?ref=")).toBe("");
  });
});
