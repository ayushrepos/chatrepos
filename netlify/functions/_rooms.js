import { randomInt } from "node:crypto";

const ROOM_CODE_DIGITS = "0123456789";

export function createRoomCode() {
  return Array.from(
    { length: 8 },
    () => ROOM_CODE_DIGITS[randomInt(ROOM_CODE_DIGITS.length)]
  ).join("");
}
