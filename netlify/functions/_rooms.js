import { randomInt } from "node:crypto";

const ROOM_CODE_CHARACTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function createRoomCode() {
  return Array.from(
    { length: 6 },
    () => ROOM_CODE_CHARACTERS[randomInt(ROOM_CODE_CHARACTERS.length)]
  ).join("");
}
