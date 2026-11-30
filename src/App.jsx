import "./App.css";
import { useEffect, useRef, useState } from "react";
import { Button, Chip, Input } from "@heroui/react";

const PHASE_STORAGE_KEY = "chatrepos_phase";
const ROOM_STORAGE_KEY = "chatrepos_room_id";
const ROOM_TYPE_STORAGE_KEY = "chatrepos_room_type";
const ROOM_NAME_STORAGE_KEY = "chatrepos_room_name";
const ROOM_CODE_STORAGE_KEY = "chatrepos_room_code";

function getSessionId() {
  let id = sessionStorage.getItem("chatrepos_session_id");
  if (!id) {
    id = crypto.randomUUID();
    sessionStorage.setItem("chatrepos_session_id", id);
  }
  return id;
}

function getStoredPhase() {
  const savedPhase = sessionStorage.getItem(PHASE_STORAGE_KEY);
  if (savedPhase === "searching") return savedPhase;
  if (savedPhase === "chatting" && sessionStorage.getItem(ROOM_STORAGE_KEY)) {
    return savedPhase;
  }
  return "idle";
}

function getStoredRoomId() {
  return sessionStorage.getItem(ROOM_STORAGE_KEY);
}

function getStoredRoomInfo() {
  return {
    type: sessionStorage.getItem(ROOM_TYPE_STORAGE_KEY) || "random",
    name: sessionStorage.getItem(ROOM_NAME_STORAGE_KEY) || "",
    code: sessionStorage.getItem(ROOM_CODE_STORAGE_KEY) || "",
  };
}

function storeChatState(phase, roomId = null, roomInfo = {}) {
  if (phase === "searching") {
    sessionStorage.setItem(PHASE_STORAGE_KEY, phase);
    sessionStorage.removeItem(ROOM_STORAGE_KEY);
    sessionStorage.removeItem(ROOM_TYPE_STORAGE_KEY);
    sessionStorage.removeItem(ROOM_NAME_STORAGE_KEY);
    sessionStorage.removeItem(ROOM_CODE_STORAGE_KEY);
  } else if (phase === "chatting" && roomId) {
    sessionStorage.setItem(PHASE_STORAGE_KEY, phase);
    sessionStorage.setItem(ROOM_STORAGE_KEY, roomId);
    sessionStorage.setItem(ROOM_TYPE_STORAGE_KEY, roomInfo.type || "random");
    if (roomInfo.name) sessionStorage.setItem(ROOM_NAME_STORAGE_KEY, roomInfo.name);
    else sessionStorage.removeItem(ROOM_NAME_STORAGE_KEY);
    if (roomInfo.code) sessionStorage.setItem(ROOM_CODE_STORAGE_KEY, roomInfo.code);
    else sessionStorage.removeItem(ROOM_CODE_STORAGE_KEY);
  } else {
    sessionStorage.removeItem(PHASE_STORAGE_KEY);
    sessionStorage.removeItem(ROOM_STORAGE_KEY);
    sessionStorage.removeItem(ROOM_TYPE_STORAGE_KEY);
    sessionStorage.removeItem(ROOM_NAME_STORAGE_KEY);
    sessionStorage.removeItem(ROOM_CODE_STORAGE_KEY);
  }
}

function RoomJoinForm({ code, onCodeChange, onSubmit, joining }) {
  return (
    <form className="room-join-form" onSubmit={onSubmit}>
      <span className="room-join-label">Have a room code?</span>
      <div className="room-join-controls">
        <Input
          aria-label="Room code"
          className="room-code-input"
          maxLength={6}
          autoComplete="off"
          placeholder="6-character code"
          value={code}
          variant="secondary"
          onChange={(event) => onCodeChange(event.target.value.toUpperCase())}
        />
        <Button
          className="room-join-button"
          type="submit"
          isDisabled={code.trim().length !== 6 || joining}
        >
          {joining ? "Joining…" : "Join room"}
        </Button>
      </div>
    </form>
  );
}

export default function App() {
  const [sessionId] = useState(getSessionId);
  const [phase, setPhase] = useState(getStoredPhase);
  const [roomId, setRoomId] = useState(getStoredRoomId);
  const [roomInfo, setRoomInfo] = useState(getStoredRoomInfo);
  const [messages, setMessages] = useState([]);
  const [endedRoomType, setEndedRoomType] = useState("random");
  const [draft, setDraft] = useState("");
  const [statusNote, setStatusNote] = useState("");
  const [sending, setSending] = useState(false);
  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [joiningRoom, setJoiningRoom] = useState(false);
  const lastIdRef = useRef(0);
  const sendingRef = useRef(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    storeChatState(phase, roomId, roomInfo);
  }, [phase, roomId, roomInfo]);

  function joinRandomRoom() {
    storeChatState("searching");
    setStatusNote("");
    lastIdRef.current = 0;
    setMessages([]);
    setRoomId(null);
    setRoomInfo({ type: "random", name: "", code: "" });
    setPhase("searching");
  }

  async function leaveRoom(nextPhase = "left", note = "You left the chat.") {
    const currentRoom = roomId;
    setEndedRoomType(roomInfo.type);
    storeChatState(nextPhase);
    setRoomId(null);
    setRoomInfo({ type: "random", name: "", code: "" });
    setMessages([]);
    setPhase(nextPhase);
    setStatusNote(note);

    await fetch("/api/leave", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, roomId: currentRoom }),
    }).catch((error) => {
      console.error("Leaving room failed.", error);
      setStatusNote("You left, but the server could not confirm the room update.");
    });
  }

  useEffect(() => {
    if (phase !== "searching") return;
    let cancelled = false;
    let polling = false;

    const pollMatch = async () => {
      if (polling) return;
      polling = true;
      try {
        const res = await fetch("/api/match", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId }),
        });
        const data = await res.json();
        if (!cancelled && data.status === "matched") {
          const nextRoomInfo = { type: "random", name: "", code: "" };
          storeChatState("chatting", data.roomId, nextRoomInfo);
          setRoomId(data.roomId);
          setRoomInfo(nextRoomInfo);
          setPhase("chatting");
          setStatusNote("Connected to a random stranger.");
        }
      } catch (error) {
        console.error("Matching request failed.", error);
      } finally {
        polling = false;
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
    let polling = false;

    const pollMessages = async () => {
      if (polling) return;
      polling = true;
      try {
        const res = await fetch(
          `/api/messages?roomId=${encodeURIComponent(roomId)}&sessionId=${encodeURIComponent(sessionId)}&afterId=${lastIdRef.current}`
        );
        if (res.status === 403 || res.status === 404) {
          if (!cancelled) {
            setEndedRoomType(roomInfo.type);
            storeChatState("left");
            setRoomId(null);
            setRoomInfo({ type: "random", name: "", code: "" });
            setMessages([]);
            setPhase("left");
            setStatusNote("This room is no longer available to you.");
          }
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        if (data.roomType === "group") {
          setRoomInfo((current) => ({
            ...current,
            type: "group",
            name: data.roomName || current.name,
            participantCount: data.participantCount,
          }));
        }

        if (Array.isArray(data.messages) && data.messages.length > 0) {
          const newMessages = data.messages.filter((message) => message.id > lastIdRef.current);
          if (newMessages.length > 0) {
            lastIdRef.current = newMessages[newMessages.length - 1].id;
            setMessages((prev) => [...prev, ...newMessages]);
          }
        }

        if (data.roomStatus === "closed") {
          setEndedRoomType(roomInfo.type);
          storeChatState("left");
          setRoomId(null);
          setRoomInfo({ type: "random", name: "", code: "" });
          setMessages([]);
          setPhase("left");
          setStatusNote(
            data.closedBy === sessionId ? "You left the chat." : "Stranger disconnected."
          );
        }
      } catch (error) {
        console.error("Message polling failed.", error);
      } finally {
        polling = false;
      }
    };

    pollMessages();
    const timer = setInterval(pollMessages, 1200);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [phase, roomId, roomInfo.type, sessionId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function handleSend(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !roomId || phase !== "chatting" || sendingRef.current) return;

    sendingRef.current = true;
    setSending(true);
    setStatusNote("");
    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId, senderId: sessionId, body: text }),
      });

      if (res.status === 409) {
        setEndedRoomType(roomInfo.type);
        storeChatState("left");
        setRoomId(null);
        setRoomInfo({ type: "random", name: "", code: "" });
        setMessages([]);
        setPhase("left");
        setStatusNote("Stranger disconnected.");
      } else if (!res.ok) {
        throw new Error(`Sending message failed with status ${res.status}.`);
      } else {
        setDraft("");
      }
    } catch (error) {
      console.error("Message send failed.", error);
      setStatusNote("Message could not be sent. Please try again.");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  async function joinGroupRoom(event) {
    event.preventDefault();
    const code = roomCodeInput.trim().toUpperCase();
    if (!code || joiningRoom) return;

    setJoiningRoom(true);
    setStatusNote("");
    try {
      const res = await fetch("/api/room-join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, code }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusNote(data.error || "Could not join that room.");
        return;
      }

      const nextRoomInfo = {
        type: "group",
        name: data.name,
        code: data.code,
        participantCount: data.participantCount,
      };
      lastIdRef.current = 0;
      setMessages([]);
      setRoomInfo(nextRoomInfo);
      setRoomId(data.roomId);
      storeChatState("chatting", data.roomId, nextRoomInfo);
      setPhase("chatting");
      setRoomCodeInput("");
      setStatusNote("");
    } catch (error) {
      console.error("Joining room failed.", error);
      setStatusNote("Could not join the room. Please try again.");
    } finally {
      setJoiningRoom(false);
    }
  }

  const phaseLabel = {
    idle: "Anonymous",
    searching: "Looking for someone",
    chatting: "Connected",
    left: "Chat ended",
  }[phase];
  const phaseColor = phase === "chatting" ? "success" : phase === "searching" ? "warning" : "default";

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
        <a className="admin-link" href="/admin">Admin</a>
      </header>

      <div className={`app-layout app-layout--${phase}`}>
        <aside className="sidebar">
          <h1 className="sidebar-title">Messages</h1>
          {phase === "idle" || phase === "left" ? (
            <Button className="new-chat-button" onPress={joinRandomRoom}>
              <span aria-hidden="true">+</span>
              New conversation
            </Button>
          ) : (
            <Button
              className="new-chat-button new-chat-button--active"
              onPress={() =>
                phase === "searching"
                  ? leaveRoom("idle", "Search cancelled.")
                  : leaveRoom("left", "You left the chat.")
              }
            >
              <span aria-hidden="true">×</span>
              {phase === "searching" ? "Cancel search" : "End conversation"}
            </Button>
          )}

          <div className="sidebar-divider" />
          <div className="sidebar-note">
            <span className="sidebar-note-icon" aria-hidden="true">i</span>
            <div>
              <strong>Private by design</strong>
              <p>No account needed. Random chats are deleted when they end; room chats remain until closed.</p>
            </div>
          </div>
          <div className="sidebar-bottom">
            <span className="sidebar-presence" />
            Anonymous chat
          </div>
        </aside>

        <section className={`conversation-panel conversation-panel--${phase}`}>
          <header className="conversation-header">
            {phase === "chatting" ? (
              <>
                <div className="participant-avatar" aria-hidden="true">
                  {roomInfo.type === "group" ? roomInfo.name.slice(0, 1).toUpperCase() : "?"}
                </div>
                <div className="participant-details">
                  <h2>{roomInfo.type === "group" ? roomInfo.name : "Stranger"}</h2>
                  <p>
                    <span />
                    {roomInfo.type === "group"
                      ? `Room ${roomInfo.code} · ${roomInfo.participantCount || 1} members`
                      : "Connected"}
                  </p>
                </div>
                <Button
                  className="header-action"
                  variant="tertiary"
                  onPress={() => leaveRoom("left", "You left the chat.")}
                >
                  End chat
                </Button>
              </>
            ) : (
              <>
                <div className="conversation-heading">
                  <h2>
                    {phase === "searching"
                      ? "Finding a conversation"
                      : phase === "left"
                        ? "Conversation ended"
                        : "New conversation"}
                  </h2>
                  <p>
                    {phase === "searching"
                      ? "Connecting you with someone new"
                      : phase === "left"
                        ? statusNote || "The other person has left."
                        : "Messages with a stranger"}
                  </p>
                </div>
                {phase === "searching" && (
                  <Button
                    className="header-action"
                    variant="tertiary"
                    onPress={() => leaveRoom("idle", "Search cancelled.")}
                  >
                    Cancel
                  </Button>
                )}
              </>
            )}
          </header>

          {phase === "idle" && (
            <div className="home-view">
              <div className="home-content">
                <span className="home-icon" aria-hidden="true">
                  <svg viewBox="0 0 48 48" fill="none">
                    <path d="M8 10h32v23H22l-9 7v-7H8V10Z" />
                    <path d="M16 19h16M16 25h11" />
                  </svg>
                </span>
                <h1>Say hello to someone new.</h1>
                <p>Start an anonymous one-to-one chat. No account or profile required.</p>
                <Button className="home-start-button" onPress={joinRandomRoom}>
                  Start a conversation
                  <span aria-hidden="true">→</span>
                </Button>
                <RoomJoinForm
                  code={roomCodeInput}
                  onCodeChange={setRoomCodeInput}
                  onSubmit={joinGroupRoom}
                  joining={joiningRoom}
                />
                {statusNote && <p className="home-notice" role="status">{statusNote}</p>}
              </div>
            </div>
          )}

          {phase === "searching" && (
            <div className="waiting-view" role="status">
              <div className="search-spinner" aria-hidden="true" />
              <h2>Looking for someone</h2>
              <p>We’ll connect you as soon as someone is available.</p>
            </div>
          )}

          {phase === "chatting" && (
            <>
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
                      <span className="message-sender">
                        {mine
                          ? "You"
                          : roomInfo.type === "group"
                            ? `Member ${String(message.sender_id).slice(0, 6)}`
                            : "Stranger"}
                      </span>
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
                <Button
                  aria-label="Send message"
                  className="send-button"
                  type="submit"
                  isDisabled={!draft.trim() || sending}
                >
                  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path d="m3 9 14-6-5 14-2-6-7-2Z" />
                    <path d="m10 11 7-8" />
                  </svg>
                </Button>
              </form>
              {statusNote && <p className="send-error" role="status">{statusNote}</p>}
            </>
          )}

          {phase === "left" && (
            <div className="waiting-view ended-view">
              <h2>{statusNote || "This conversation has ended."}</h2>
              <p>
                {endedRoomType === "group"
                  ? "The room remains available to other members until an admin closes it."
                  : "Messages from this conversation have been deleted."}
              </p>
              <RoomJoinForm
                code={roomCodeInput}
                onCodeChange={setRoomCodeInput}
                onSubmit={joinGroupRoom}
                joining={joiningRoom}
              />
              <Button className="home-start-button" onPress={joinRandomRoom}>
                Start another conversation
                <span aria-hidden="true">→</span>
              </Button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
