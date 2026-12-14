import { describe, expect, it } from "vitest";
import { searchRelation } from "./friends";

const ME = "00000000-0000-0000-0000-000000000001";
const THEM = "00000000-0000-0000-0000-000000000002";
const REQUEST = "00000000-0000-0000-0000-0000000000aa";

describe("searchRelation (labels of username search results, same as relationBetween)", () => {
  it("no friendship row, or a declined one, is no relation", () => {
    expect(searchRelation(ME, null)).toEqual({ relation: "none", requestId: null });
    expect(searchRelation(ME, { id: REQUEST, status: "declined", requesterId: ME })).toEqual({ relation: "none", requestId: null });
    expect(searchRelation(ME, { id: REQUEST, status: "declined", requesterId: THEM })).toEqual({ relation: "none", requestId: null });
  });

  it("an accepted row is friends, without a request id", () => {
    expect(searchRelation(ME, { id: REQUEST, status: "accepted", requesterId: THEM })).toEqual({ relation: "friends", requestId: null });
  });

  it("a pending row carries its id, sent or received by who asked", () => {
    expect(searchRelation(ME, { id: REQUEST, status: "pending", requesterId: ME })).toEqual({ relation: "request_sent", requestId: REQUEST });
    expect(searchRelation(ME, { id: REQUEST, status: "pending", requesterId: THEM })).toEqual({ relation: "request_received", requestId: REQUEST });
  });
});
