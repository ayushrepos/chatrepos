import { useCallback, useEffect, useState } from "react";
import "./App.css";
import "./AdminApp.css";
import AdminStats from "./AdminStats.jsx";
import { MoonIcon, SunIcon } from "./icons.jsx";
import { useThemeMode } from "./theme.jsx";
import { useViewportHeight } from "./useViewportHeight.js";

function formatTime(value) {
  const timestamp = Number(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleTimeString() : "—";
}

export default function AdminApp() {
  useViewportHeight();
  const { mode: themeMode, resolved: theme, cycleTheme } = useThemeMode();
  const [authenticated, setAuthenticated] = useState(null);
  const [password, setPassword] = useState("");
  const [roomName, setRoomName] = useState("");
  const [rooms, setRooms] = useState([]);
  const [waitingUsers, setWaitingUsers] = useState([]);
  const [stats, setStats] = useState(null);
  const [statsRange, setStatsRange] = useState("hourly");
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState("");
  const [hiddenRoomCodes, setHiddenRoomCodes] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refreshRooms = useCallback(async () => {
    const response = await fetch("/api/admin-rooms");
    if (response.status === 401) {
      setAuthenticated(false);
      return false;
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load rooms.");
    setRooms(data.rooms);
    setWaitingUsers(data.waitingUsers || []);
    setAuthenticated(true);
    return true;
  }, []);

  const refreshStats = useCallback(async (silent = false) => {
    if (!silent) setStatsLoading(true);
    try {
      const response = await fetch("/api/admin-stats");
      if (response.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load statistics.");
      setStats(data);
      setStatsError("");
    } catch (requestError) {
      setStatsError(requestError.message);
    } finally {
      if (!silent) setStatsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const authenticatedNow = await refreshRooms();
        if (authenticatedNow && active) await refreshStats();
      } catch (requestError) {
        if (active) {
          setError(requestError.message);
          setAuthenticated(false);
        }
      }
    };
    check();
    return () => {
      active = false;
    };
  }, [refreshRooms, refreshStats]);

  useEffect(() => {
    if (!authenticated) return undefined;
    let active = true;
    const refresh = async () => {
      try {
        await refreshRooms();
      } catch (requestError) {
        if (active) setError(requestError.message);
      }
    };
    const refreshAnalytics = () => {
      if (active) refreshStats(true);
    };
    const roomsTimer = setInterval(refresh, 5000);
    const statsTimer = setInterval(refreshAnalytics, 10000);
    return () => {
      active = false;
      clearInterval(roomsTimer);
      clearInterval(statsTimer);
    };
  }, [authenticated, refreshRooms, refreshStats]);

  async function handleLogin(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Login failed.");
      setPassword("");
      setAuthenticated(true);
      await refreshRooms();
      await refreshStats();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin-logout", { method: "POST" });
      if (!response.ok) throw new Error("Could not sign out.");
      setAuthenticated(false);
      setRooms([]);
      setStats(null);
      setStatsError("");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateRoom(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin-rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: roomName }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not create room.");
      setRoomName("");
      setNotice(`Room created. Share code ${data.room.code} with participants.`);
      await refreshRooms();
      await refreshStats(true);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCloseRoom(room) {
    if (busy || !window.confirm(`Close “${room.name}” and delete its messages?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin-room", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "close", roomId: room.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not close room.");
      setNotice(`${room.name} was closed.`);
      await refreshRooms();
      await refreshStats(true);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleRoomLock(room) {
    const action = room.locked ? "unlock" : "lock";
    if (
      busy ||
      (action === "lock" &&
        !window.confirm(
          `Lock "${room.name}"? New participants will be blocked and pending requests declined.`
        ))
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin-room", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, roomId: room.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update room lock.");
      setNotice(room.locked ? `${room.name} was unlocked.` : `${room.name} was locked.`);
      await refreshRooms();
      await refreshStats(true);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleKickParticipant(room, participant) {
    if (
      busy ||
      !window.confirm(
        room.type === "random"
          ? `End this random chat? It will disconnect both participants.`
          : `Kick participant ${participant.id} from "${room.name}"?`
      )
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin-room", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "kick",
          roomId: room.id,
          participantSessionId: participant.sessionId,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not remove participant.");
      setNotice(
        room.type === "random"
          ? "The random chat was ended."
          : `Participant ${participant.id} was removed from ${room.name}.`
      );
      await refreshRooms();
      await refreshStats(true);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCleanupInactive() {
    if (
      busy ||
      !window.confirm(
        "Remove every participant and waiting user that has been inactive for more than 10 seconds?"
      )
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin-cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "inactive" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not clean inactive data.");
      setNotice(
        `Cleanup complete: ${data.membersRemoved} inactive participants removed, ` +
          `${data.roomsCleaned} rooms finalized, ${data.waitingRemoved} stale waiting users removed, ` +
          `${data.requestsCancelled} join requests expired.`
      );
      await refreshRooms();
      await refreshStats(true);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyRoomCode(room) {
    try {
      await navigator.clipboard.writeText(room.code);
      setError("");
      setNotice(`Room code for ${room.name} copied.`);
    } catch (requestError) {
      setError(`Could not copy the room code: ${requestError.message}`);
    }
  }

  function toggleRoomCodeVisibility(roomId) {
    setHiddenRoomCodes((current) => ({ ...current, [roomId]: !current[roomId] }));
  }

  return (
    <main className="admin-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="ChatRepos home">
          <img className="brand-mark" src="/favicon.svg?v=asterisk" alt="" />
          <span className="brand-name">ChatRepos</span>
        </a>
        <div className="topbar-actions">
          <button
            type="button"
            className="theme-toggle"
            aria-label={`Theme: ${themeMode}. Use ${
              themeMode === "light" ? "dark" : themeMode === "dark" ? "system" : "light"
            } mode`}
            title={`Theme: ${
              themeMode === "light" ? "Light" : themeMode === "dark" ? "Dark" : "System"
            }`}
            onClick={cycleTheme}
          >
            {theme === "dark" ? <SunIcon size={17} /> : <MoonIcon size={17} />}
          </button>
          {authenticated && (
            <button className="admin-logout" type="button" onClick={handleLogout} disabled={busy}>
              Sign out
            </button>
          )}
        </div>
      </header>

      {authenticated === null ? (
        <div className="admin-loading" role="status">Checking admin session…</div>
      ) : !authenticated ? (
        <section className="admin-login">
          <span className="admin-eyebrow">ADMINISTRATION</span>
          <h1>Sign in</h1>
          <p>Manage rooms and view anonymous connection status.</p>
          <form onSubmit={handleLogin}>
            <label htmlFor="admin-password">Admin password</label>
            <input
              id="admin-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <button type="submit" disabled={!password || busy}>
              {busy ? "Signing in…" : "Continue"}
            </button>
          </form>
          {error && <p className="admin-error" role="alert">{error}</p>}
        </section>
      ) : (
        <div className="admin-content">
          <div className="admin-heading">
            <div>
              <span className="admin-eyebrow">ADMINISTRATION</span>
              <h1>Dashboard</h1>
              <p>
                Real-time rooms, participants, activity graphs, and controls. Message
                contents are never shown here.
              </p>
            </div>
            <span className="admin-live"><span /> Rooms every 5s · stats every 10s</span>
          </div>

          {error && <p className="admin-error" role="alert">{error}</p>}
          {notice && <p className="admin-notice" role="status">{notice}</p>}
          {statsError && <p className="admin-error" role="alert">{statsError}</p>}

          <AdminStats
            stats={stats}
            range={statsRange}
            onRangeChange={setStatsRange}
            loading={statsLoading}
            busy={busy}
            onRefresh={() => refreshStats()}
            onCleanup={handleCleanupInactive}
          />

          <section className="admin-create-card admin-create-card--spaced">
            <div>
              <h2>Create a room</h2>
              <p>Room codes are generated automatically. Up to 10 people can join.</p>
            </div>
            <form onSubmit={handleCreateRoom}>
              <input
                aria-label="Room name"
                maxLength={60}
                minLength={2}
                placeholder="Room name"
                value={roomName}
                onChange={(event) => setRoomName(event.target.value)}
                required
              />
              <button type="submit" disabled={roomName.trim().length < 2 || busy}>
                Create room
              </button>
            </form>
          </section>

          <section className="admin-room-list" aria-label="Active rooms">
            <div className="admin-list-heading">
              <h2>Active rooms</h2>
              <span>{rooms.length}</span>
            </div>
            {rooms.length === 0 ? (
              <div className="admin-empty">No active rooms.</div>
            ) : rooms.map((room) => (
              <article className="admin-room-card" key={room.id}>
                <div className="admin-room-summary">
                  <div>
                    <span className={`admin-room-type admin-room-type--${room.type}`}>
                      {room.type === "group" ? "GROUP" : "RANDOM"}
                    </span>
                    <h3>{room.name}</h3>
                    {room.code && (
                      <div className="admin-room-code-block">
                        <div className="admin-room-code-stamp">
                          <span>ROOM CODE</span>
                          <strong aria-label={hiddenRoomCodes[room.id] ? "Room code hidden" : "Room code"}>
                            {hiddenRoomCodes[room.id]
                              ? "•••• ••••"
                              : `${room.code.slice(0, 4)} ${room.code.slice(4)}`}
                          </strong>
                        </div>
                        <div className="admin-room-code-actions">
                          <button
                            type="button"
                            onClick={() => handleCopyRoomCode(room)}
                            aria-label={`Copy room code for ${room.name}`}
                          >
                            Copy
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleRoomCodeVisibility(room.id)}
                            aria-label={`${hiddenRoomCodes[room.id] ? "Show" : "Hide"} room code`}
                          >
                            {hiddenRoomCodes[room.id] ? "Show" : "Hide"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="admin-room-stats">
                    <strong>{room.onlineCount} online</strong>
                    <span>{room.participantCount} participants</span>
                    <span>Created {formatTime(room.createdAt)}</span>
                    {room.type === "group" && (
                      <span className={room.locked ? "admin-room-lock admin-room-lock--locked" : "admin-room-lock"}>
                        {room.locked ? "Locked" : "Open to join"}
                      </span>
                    )}
                  </div>
                  {room.type === "group" && (
                    <button
                      className="admin-lock-button"
                      type="button"
                      disabled={busy}
                      onClick={() => handleToggleRoomLock(room)}
                    >
                      {room.locked ? "Unlock room" : "Lock room"}
                    </button>
                  )}
                  <button
                    className="admin-close-button"
                    type="button"
                    disabled={busy}
                    onClick={() => handleCloseRoom(room)}
                  >
                    Close room
                  </button>
                </div>
                {room.participants.length > 0 ? (
                  <ul className="admin-participants">
                    {room.participants.map((participant, index) => (
                    <li key={`${participant.id}-${index}`}>
                      <span className={participant.online ? "participant-dot participant-dot--online" : "participant-dot"} />
                      <span>Participant {participant.id}</span>
                      <span>{participant.online ? "Online" : "Inactive"}</span>
                      <time>Joined {formatTime(participant.joinedAt)}</time>
                      <button
                        className="admin-kick-button"
                        type="button"
                        disabled={busy}
                        onClick={() => handleKickParticipant(room, participant)}
                      >
                        {room.type === "random"
                          ? "End chat"
                          : participant.online
                            ? "Kick"
                            : "Remove inactive"}
                      </button>
                    </li>
                    ))}
                  </ul>
                ) : (
                  <p className="admin-no-participants">No active participants.</p>
                )}
              </article>
            ))}
          </section>

          <section className="admin-room-list" aria-label="Users waiting for a random chat">
            <div className="admin-list-heading">
              <h2>Waiting for a random chat</h2>
              <span>{waitingUsers.length}</span>
            </div>
            {waitingUsers.length === 0 ? (
              <div className="admin-empty">No one is waiting for a random chat.</div>
            ) : (
              <ul className="admin-participants admin-waiting-list">
                {waitingUsers.map((user, index) => (
                  <li key={`${user.id}-${index}`}>
                    <span className={user.online ? "participant-dot participant-dot--online" : "participant-dot"} />
                    <span>Participant {user.id}</span>
                    <span>{user.online ? "Waiting" : "Inactive"}</span>
                    <time>Waiting since {formatTime(user.createdAt)}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
