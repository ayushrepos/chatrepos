export function getGroupRoomId(room) {
  if (typeof room?.id === "string" && room.id.length > 0) return room.id;
  if (typeof room?.roomId === "string" && room.roomId.length > 0) return room.roomId;
  return null;
}
