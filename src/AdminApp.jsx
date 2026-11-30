import { useCallback, useEffect, useState } from "react";
import "./App.css";

function formatTime(value) {
  const timestamp = Number(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleTimeString() : "—";
}

export default function AdminApp() {
  const [authenticated, setAuthenticated] = useState(null);
  const [password, setPassword] = useState("");
  const [roomName, setRoomName] = useState("");
  const [rooms, setRooms] = useState([]);
  const [waitingUsers, setWaitingUsers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refreshRooms = useCallback(async () => {
    const response = await fetch("/api/admin-rooms");
    if (response.status === 401) {
      setAuthenticated(false);
      return;
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load rooms.");
    setRooms(data.rooms);
    setWaitingUsers(data.waitingUsers || []);
    setAuthenticated(true);
  }, []);

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        await refreshRooms();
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
  }, [refreshRooms]);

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
    const timer = setInterval(refresh, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [authenticated, refreshRooms]);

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
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="admin-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="ChatRepos home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none">
              <path d="M5 7.5h22v15H15l-7 5v-5H5v-15Z" />
              <path d="M11 13h10M11 17h7" />
            </svg>
          </span>
          <span className="brand-name">ChatRepos</span>
        </a>
        {authenticated && (
          <button className="admin-logout" type="button" onClick={handleLogout} disabled={busy}>
            Sign out
          </button>
        )}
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
              <h1>Rooms</h1>
              <p>Connection metadata only. Messages are never shown here.</p>
            </div>
            <span className="admin-live"><span /> Updates every 5 seconds</span>
          </div>

          <section className="admin-create-card">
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

          {error && <p className="admin-error" role="alert">{error}</p>}
          {notice && <p className="admin-notice" role="status">{notice}</p>}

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
                    {room.code && <p className="admin-room-code">Code <strong>{room.code}</strong></p>}
                  </div>
                  <div className="admin-room-stats">
                    <strong>{room.onlineCount} online</strong>
                    <span>{room.participantCount} participants</span>
                    <span>Created {formatTime(room.createdAt)}</span>
                  </div>
                  <button
                    className="admin-close-button"
                    type="button"
                    disabled={busy}
                    onClick={() => handleCloseRoom(room)}
                  >
                    Close room
                  </button>
                </div>
                <ul className="admin-participants">
                  {room.participants.map((participant, index) => (
                    <li key={`${participant.id}-${index}`}>
                      <span className={participant.online ? "participant-dot participant-dot--online" : "participant-dot"} />
                      <span>Participant {participant.id}</span>
                      <span>{participant.online ? "Online" : "Inactive"}</span>
                      <time>Joined {formatTime(participant.joinedAt)}</time>
                    </li>
                  ))}
                </ul>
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
