import "./App.css";
import { useEffect, useRef, useState } from "react";

function getSessionId() {
  let id = sessionStorage.getItem("chatrepos_session_id");
  if (!id) {
    id = crypto.randomUUID();
    sessionStorage.setItem("chatrepos_session_id", id);
  }
  return id;
}

export default function App() {
  const [sessionId] = useState(getSessionId);
  const [phase, setPhase] = useState("idle"); // 'idle' | 'searching' | 'chatting' | 'left'
  const [roomId, setRoomId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [statusNote, setStatusNote] = useState("");
  const lastIdRef = useRef(0);
  const bottomRef = useRef(null);

  function joinRandomRoom() {
    setStatusNote("");
    lastIdRef.current = 0;
    setMessages([]);
    setRoomId(null);
    setPhase("searching");
  }

  async function leaveRoom(nextPhase = "left", note = "You left the chat.") {
    const currentRoom = roomId;
    setRoomId(null);
    setMessages([]);
    setPhase(nextPhase);
    setStatusNote(note);

    await fetch("/api/leave", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, roomId: currentRoom }),
    }).catch(() => {});
  }

  useEffect(() => {
    if (phase !== "searching") return;
    let cancelled = false;

    const pollMatch = async () => {
      try {
        const res = await fetch("/api/match", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId }),
        });
        const data = await res.json();
        if (!cancelled && data.status === "matched") {
          setRoomId(data.roomId);
          setPhase("chatting");
          setStatusNote("Connected to a random stranger.");
        }
      } catch (error) {
        console.error("Matching request failed.", error);
      }
    };

    pollMatch();
    const timer = setInterval(pollMatch, 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [phase, sessionId]);

  useEffect(() => {
    if (phase !== "chatting" || !roomId) return;
    let cancelled = false;

    const pollMessages = async () => {
      try {
        const res = await fetch(
          `/api/messages?roomId=${encodeURIComponent(roomId)}&afterId=${lastIdRef.current}`
        );
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;

        if (Array.isArray(data.messages) && data.messages.length > 0) {
          lastIdRef.current = data.messages[data.messages.length - 1].id;
          setMessages((prev) => [...prev, ...data.messages]);
        }

        if (data.roomStatus === "closed") {
          setRoomId(null);
          setMessages([]);
          setPhase("left");
          setStatusNote(
            data.closedBy === sessionId ? "You left the chat." : "Stranger disconnected."
          );
        }
      } catch (error) {
        console.error("Message polling failed.", error);
      }
    };

    pollMessages();
    const timer = setInterval(pollMessages, 1200);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [phase, roomId, sessionId]);

  useEffect(() => {
    if (phase !== "searching" && phase !== "chatting") return;

    const onUnload = () => {
      const payload = JSON.stringify({ sessionId, roomId });
      navigator.sendBeacon?.("/api/leave", new Blob([payload], { type: "application/json" }));
    };

    window.addEventListener("pagehide", onUnload);
    return () => window.removeEventListener("pagehide", onUnload);
  }, [phase, roomId, sessionId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function handleSend(e) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !roomId || phase !== "chatting") return;

    setDraft("");
    const res = await fetch("/api/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId, senderId: sessionId, body: text }),
    });

    if (res.status === 409) {
      setRoomId(null);
      setMessages([]);
      setPhase("left");
      setStatusNote("Stranger disconnected.");
    }
  }

  const phaseLabel = {
    idle: "Ready to play",
    searching: "Finding a player",
    chatting: "In a room",
    left: "Room ended",
  }[phase];

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="ChatRepos home">
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="brand-name">ChatRepos</span>
        </a>
        <div className={`phase-badge phase-badge--${phase}`} aria-live="polite">
          <span className="phase-indicator" />
          {phaseLabel}
        </div>
      </header>

      <section className={`game-panel game-panel--${phase}`}>
        <div className="panel-heading">
          <div>
            <p className="eyebrow">A little corner of the internet</p>
            <h1>Chat with a stranger.</h1>
          </div>
          {(phase === "chatting" || phase === "searching") && (
            <button
              className="button button--quiet"
              type="button"
              onClick={() =>
                phase === "searching"
                  ? leaveRoom("idle", "Search cancelled.")
                  : leaveRoom("left", "You left the chat.")
              }
            >
              {phase === "searching" ? "Cancel search" : "Leave room"}
            </button>
          )}
        </div>

        {phase === "idle" && (
          <div className="welcome-layout">
            <div className="welcome-copy">
              <span className="pixel-tag">NO ACCOUNT NEEDED</span>
              <h2>Meet someone new.</h2>
              <p className="welcome-description">
                Drop into a one-on-one text chat with a random person. Say hello,
                see where the conversation goes, and leave whenever you like.
              </p>
              <button className="button button--primary" type="button" onClick={joinRandomRoom}>
                <span className="button-icon" aria-hidden="true">+</span>
                Find a player
              </button>
              {statusNote && <p className="notice" role="status">{statusNote}</p>}
            </div>
            <div className="world-scene" aria-hidden="true">
              <span className="scene-sun" />
              <span className="scene-cloud scene-cloud--one" />
              <span className="scene-cloud scene-cloud--two" />
              <span className="scene-tree">
                <i />
                <i />
              </span>
              <span className="scene-ground" />
            </div>
          </div>
        )}

        {phase === "searching" && (
          <div className="state-panel" role="status">
            <div className="search-blocks" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <div>
              <h2>Looking for a player...</h2>
              <p>Keeping the door open. You’ll be connected as soon as someone joins.</p>
            </div>
          </div>
        )}

        {phase === "chatting" && (
          <div className="chat-layout">
            <div className="chat-status">
              <span className="connected-marker" />
              <p>{statusNote || "You’re connected. Start with a friendly hello."}</p>
            </div>
            <div className="message-list" role="log" aria-live="polite" aria-label="Chat messages">
              {messages.length === 0 && (
                <div className="empty-chat">
                  <span className="empty-chat-icon" aria-hidden="true">?</span>
                  <p>No messages yet. Break the ice!</p>
                </div>
              )}
              {messages.map((message) => {
                const mine = message.sender_id === sessionId;
                return (
                  <div
                    className={`message-row${mine ? " message-row--mine" : ""}`}
                    key={message.id}
                  >
                    <span className="message-sender">{mine ? "You" : "Player"}</span>
                    <p className="message-bubble">{message.body}</p>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>
            <form className="message-form" onSubmit={handleSend}>
              <label className="sr-only" htmlFor="message-input">Your message</label>
              <input
                id="message-input"
                type="text"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Type a message..."
                maxLength={1000}
                autoComplete="off"
              />
              <button className="button button--primary" type="submit" disabled={!draft.trim()}>
                Send
              </button>
            </form>
          </div>
        )}

        {phase === "left" && (
          <div className="state-panel state-panel--ended">
            <div className="ended-icon" aria-hidden="true">↗</div>
            <div>
              <h2>{statusNote || "This room has ended."}</h2>
              <p>There are plenty more conversations waiting out there.</p>
              <button className="button button--primary" type="button" onClick={joinRandomRoom}>
                Find another player
              </button>
            </div>
          </div>
        )}
      </section>

      <footer className="app-footer">
        <span>Be kind. Keep it human.</span>
        <span>One chat at a time</span>
      </footer>
    </main>
  );
}