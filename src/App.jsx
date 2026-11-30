import "./App.css";
import { useEffect, useRef, useState } from "react";
import { Button, Card, Chip, Input } from "@heroui/react";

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
  const [phase, setPhase] = useState("idle");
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

  async function handleSend(event) {
    event.preventDefault();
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
    idle: "Anonymous",
    searching: "Searching",
    chatting: "Connected",
    left: "Ended",
  }[phase];
  const phaseColor = {
    idle: "default",
    searching: "warning",
    chatting: "success",
    left: "default",
  }[phase];

  return (
    <main className="app-shell">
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
        <Chip
          className={`phase-chip phase-chip--${phase}`}
          color={phaseColor}
          size="sm"
          variant="soft"
          aria-live="polite"
        >
          <span className="phase-indicator" aria-hidden="true" />
          <Chip.Label>{phaseLabel}</Chip.Label>
        </Chip>
      </header>

      <div className={`app-layout app-layout--${phase}`}>
        <Card className={`conversation-card conversation-card--${phase}`}>
          <div className="panel-heading">
            <div className="panel-heading-copy">
              <p className="eyebrow">
                {phase === "chatting" ? "Connected to a stranger" : "Anonymous text chat"}
              </p>
              <Card.Title className="panel-title">
                {phase === "idle"
                  ? "Random chat"
                  : phase === "searching"
                    ? "Finding someone"
                    : phase === "chatting"
                      ? "Conversation"
                      : "Chat ended"}
              </Card.Title>
            </div>
            {(phase === "chatting" || phase === "searching") && (
              <Button
                className="leave-button"
                size="sm"
                variant="tertiary"
                onPress={() =>
                  phase === "searching"
                    ? leaveRoom("idle", "Search cancelled.")
                    : leaveRoom("left", "You left the chat.")
                }
              >
                {phase === "searching" ? "Cancel" : "Stop"}
              </Button>
            )}
          </div>

          <Card.Content className="panel-content">
            {phase === "idle" && (
              <div className="welcome-layout">
                <div className="welcome-copy">
                  <h1>Start a conversation</h1>
                  <p className="welcome-description">
                    We’ll pair you with one person at random. No account or profile needed.
                  </p>
                  <Button className="start-button" size="md" onPress={joinRandomRoom}>
                    Start chat
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path d="M4 10h11m-4-4 4 4-4 4" />
                    </svg>
                  </Button>
                  {statusNote && <p className="notice" role="status">{statusNote}</p>}
                </div>
              </div>
            )}

          {phase === "searching" && (
            <div className="state-panel" role="status">
              <div className="search-spinner" aria-hidden="true" />
              <div>
                <h2>Looking for a match</h2>
                <p>This can take a moment. You’ll be connected when someone joins.</p>
              </div>
            </div>
          )}

          {phase === "chatting" && (
            <div className="chat-layout">
              <div className="chat-status">
                <div className="partner-avatar" aria-hidden="true">A</div>
                <div className="partner-details">
                  <strong>Anonymous participant</strong>
                  <span><i /> Online now</span>
                </div>
                {statusNote && <p role="status">{statusNote}</p>}
              </div>
              <div className="message-list" role="log" aria-live="polite" aria-label="Chat messages">
                {messages.length === 0 && (
                  <div className="empty-chat">
                    <p>No messages yet</p>
                    <span>Send a message to start the conversation.</span>
                  </div>
                )}
                {messages.map((message) => {
                  const mine = message.sender_id === sessionId;
                  return (
                    <div
                      className={`message-row${mine ? " message-row--mine" : ""}`}
                      key={message.id}
                    >
                      <span className="message-sender">{mine ? "You" : "Stranger"}</span>
                      <p className="message-bubble">{message.body}</p>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>
              <form className="message-form" onSubmit={handleSend}>
                <Input
                  aria-label="Your message"
                  className="message-input"
                  maxLength={1000}
                  autoComplete="off"
                  placeholder="Write a message..."
                  value={draft}
                  variant="secondary"
                  onChange={(event) => setDraft(event.target.value)}
                />
                <Button className="send-button" type="submit" isDisabled={!draft.trim()}>
                  Send
                  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path d="m3 9 14-6-5 14-2-6-7-2Z" />
                    <path d="m10 11 7-8" />
                  </svg>
                </Button>
              </form>
            </div>
          )}

            {phase === "left" && (
              <div className="state-panel state-panel--ended">
                <div>
                  <h2>{statusNote || "This chat has ended."}</h2>
                  <p>Messages from this chat have been deleted.</p>
                  <Button className="start-button" size="md" onPress={joinRandomRoom}>
                    Start another chat
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path d="M4 10h11m-4-4 4 4-4 4" />
                    </svg>
                  </Button>
                </div>
              </div>
            )}
          </Card.Content>
        </Card>

        <aside className="info-column">
          <Card className="info-card">
            <Card.Content className="info-content">
              <h2>How it works</h2>
              <ol className="steps-list">
                <li>
                  <span>1</span>
                  <div><strong>Start a chat</strong><p>Join the matching queue.</p></div>
                </li>
                <li>
                  <span>2</span>
                  <div><strong>Meet someone</strong><p>We pair you one-to-one.</p></div>
                </li>
                <li>
                  <span>3</span>
                  <div><strong>Leave anytime</strong><p>Stop the chat whenever you want.</p></div>
                </li>
              </ol>
            </Card.Content>
          </Card>
          <Card className="info-card info-card--privacy">
            <Card.Content className="info-content">
              <h2>Privacy</h2>
              <p>Chats are anonymous. Messages are deleted when either person leaves.</p>
            </Card.Content>
          </Card>
        </aside>
      </div>

      <footer className="app-footer">
        <span>ChatRepos</span>
        <span>Anonymous one-to-one text chat</span>
      </footer>
    </main>
  );
}
