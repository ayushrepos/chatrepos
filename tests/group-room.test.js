import assert from "node:assert/strict";
import test from "node:test";
import { getGroupRoomId } from "../src/group-room.js";

test("gets the room ID from an approved join response", () => {
  assert.equal(getGroupRoomId({ roomId: "approved-room" }), "approved-room");
});

test("keeps accepting room objects that already use id", () => {
  assert.equal(getGroupRoomId({ id: "created-room" }), "created-room");
});

test("returns null when a response has no usable room ID", () => {
  assert.equal(getGroupRoomId({ roomId: "" }), null);
});
