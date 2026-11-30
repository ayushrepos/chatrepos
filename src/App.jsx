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
      setPhase("left");
      setStatusNote("Stranger disconnected.");
    }
  }

  return (
    <main style={{ maxWidth: 640, margin: "40px auto", padding: "0 16px", fontFamily: "system-ui, sans-serif" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h1 style={{ margin: 0, fontSize: 24 }}>ChatRepos</h1>
        {(phase === "chatting" || phase === "searching") && (
          <button
            type="button"
            onClick={() =>
              phase === "searching"
                ? leaveRoom("idle", "Cancelled search.")
                : leaveRoom("left", "You left the chat.")
            }
          >
            {phase === "searching" ? "Cancel" : "Leave"}
          </button>
        )}
      </header>

      {phase === "idle" && (
        <div>
          <p>Anonymous 1-on-1 text chat. Click below to join a random room.</p>
          <button type="button" onClick={joinRandomRoom}>
            Join Random Room
          </button>
          {statusNote && <p>{statusNote}</p>}
        </div>
      )}

      {phase === "searching" && <p>Looking for a stranger...</p>}

      {phase === "chatting" && (
        <div>
          {statusNote && <p style={{ fontSize: 13, opacity: 0.75 }}>{statusNote}</p>}
          <div
            style={{
              border: "1px solid #ccc",
              borderRadius: 8,
              padding: 12,
              height: 360,
              overflowY: "auto",
              marginBottom: 12,
            }}
          >
            {messages.map((m) => {
              const mine = m.sender_id === sessionId;
              return (
                <div key={m.id} style={{ marginBottom: 8, textAlign: mine ? "right" : "left" }}>
                  <span
                    style={{
                      display: "inline-block",
                      padding: "6px 10px",
                      borderRadius: 8,
                      background: mine ? "#e6f0ff" : "#f2f2f2",
                      color: "#111",
                      maxWidth: "80%",
                      wordBreak: "break-word",
                    }}
                  >
                    {mine ? "You: " : "Stranger: "}
                    {m.body}
                  </span>
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>

          <form onSubmit={handleSend} style={{ display: "flex", gap: 8 }}>
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Type a message..."
              maxLength={1000}
              style={{ flex: 1, padding: 8 }}
            />
            <button type="submit">Send</button>
          </form>
        </div>
      )}

      {phase === "left" && (
        <div>
          <p>{statusNote || "Chat ended."}</p>
          <button type="button" onClick={joinRandomRoom}>
            Find Another Stranger
          </button>
        </div>
      )}
    </main>
  );
}