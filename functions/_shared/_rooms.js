const ROOM_CODE_RANGE = 2 ** 32;
const ROOM_CODE_DIGITS = 10;

export function createRoomCode() {
  const codeLimit = Math.floor(ROOM_CODE_RANGE / ROOM_CODE_DIGITS) * ROOM_CODE_DIGITS;
  let code = "";
  const randomValues = new Uint32Array(1);

  while (code.length < 8) {
    crypto.getRandomValues(randomValues);
    if (randomValues[0] >= codeLimit) continue;
    code += String(randomValues[0] % ROOM_CODE_DIGITS);
  }

  return code;
}
