export async function setGroupRoomLock(db, roomId, locked, now, hostSessionId = null) {
  const hostGuard = hostSessionId === null
    ? ""
    : `AND EXISTS (
         SELECT 1 FROM room_members
         WHERE room_id = rooms.id AND session_id = ? AND left_at IS NULL
       )
       AND host_session_id = ?`;
  const args = hostSessionId === null
    ? [locked ? 1 : 0, roomId]
    : [locked ? 1 : 0, roomId, hostSessionId, hostSessionId];
  const statements = [
    {
      sql: `UPDATE rooms SET locked = ?
            WHERE id = ? AND room_type = 'group' AND status = 'active'
              ${hostGuard}
            RETURNING id`,
      args,
    },
  ];
  if (locked) {
    statements.push({
      sql: `UPDATE room_join_requests
            SET status = 'rejected', decided_at = ?
            WHERE room_id = ? AND status = 'pending'
              AND EXISTS (
                SELECT 1 FROM rooms
                WHERE id = ? AND room_type = 'group' AND status = 'active'
                  AND locked = 1
              )`,
      args: [now, roomId, roomId],
    });
  }
  const results = await db.batch(statements, "write");
  return results[0].rows.length > 0;
}

export async function kickGroupParticipant(
  db,
  roomId,
  participantSessionId,
  now,
  hostSessionId = null
) {
  const hostGuard = hostSessionId === null
    ? ""
    : `AND EXISTS (
         SELECT 1 FROM rooms actor_room
         JOIN room_members actor_member
           ON actor_member.room_id = actor_room.id
         WHERE actor_room.id = ? AND actor_room.room_type = 'group'
           AND actor_room.status = 'active'
           AND actor_room.host_session_id = ?
           AND actor_member.session_id = ? AND actor_member.left_at IS NULL
       )`;
  const hostArgs = hostSessionId === null
    ? []
    : [roomId, hostSessionId, hostSessionId];
  const results = await db.batch(
    [
      {
        sql: `UPDATE room_members SET left_at = ?, disconnect_requested_at = NULL
              WHERE room_id = ? AND session_id = ? AND left_at IS NULL
                AND EXISTS (
                  SELECT 1 FROM rooms
                  WHERE id = ? AND room_type = 'group' AND status = 'active'
                )
                ${hostGuard}
              RETURNING session_id`,
        args: [now, roomId, participantSessionId, roomId, ...hostArgs],
      },
      {
        sql: `UPDATE rooms
              SET host_session_id = (
                SELECT session_id FROM room_members
                WHERE room_id = ? AND left_at IS NULL
                ORDER BY joined_at ASC, session_id ASC LIMIT 1
              )
              WHERE id = ? AND room_type = 'group' AND status = 'active'
                AND host_session_id = ?
                AND EXISTS (
                  SELECT 1 FROM room_members
                  WHERE room_id = ? AND session_id = ? AND left_at = ?
                )`,
        args: [roomId, roomId, participantSessionId, roomId, participantSessionId, now],
      },
      {
        sql: `UPDATE rooms
              SET status = 'closed', closed_by = 'admin'
              WHERE id = ? AND room_type = 'group' AND status = 'active'
                AND EXISTS (
                  SELECT 1 FROM room_members
                  WHERE room_id = ? AND session_id = ? AND left_at = ?
                )
                AND NOT EXISTS (
                  SELECT 1 FROM room_members
                  WHERE room_id = ? AND left_at IS NULL
                )`,
        args: [roomId, roomId, participantSessionId, now, roomId],
      },
      {
        sql: `DELETE FROM messages
              WHERE room_id = ? AND EXISTS (
                SELECT 1 FROM rooms
                WHERE id = ? AND status = 'closed' AND closed_by = 'admin'
              )`,
        args: [roomId, roomId],
      },
    ],
    "write"
  );
  return results[0].rows.length > 0;
}
