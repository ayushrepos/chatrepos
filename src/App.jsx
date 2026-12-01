import "./App.css";
import { useEffect, useRef, useState } from "react";
import { Button, Input } from "@heroui/react";
import { AgeGate, LegalDocumentDialog } from "./LegalDialogs.jsx";
import PopcornMark from "./PopcornMark.jsx";

const PHASE_STORAGE_KEY = "chatrepos_phase";
const SESSION_ID_STORAGE_KEY = "chatrepos_session_id";
const AGE_CONFIRMATION_STORAGE_KEY = "chatrepos_age_confirmed_v1";
const ROOM_STORAGE_KEY = "chatrepos_room_id";
const ROOM_TYPE_STORAGE_KEY = "chatrepos_room_type";
const ROOM_NAME_STORAGE_KEY = "chatrepos_room_name";
const ROOM_CODE_STORAGE_KEY = "chatrepos_room_code";
const ROOM_CODE_PATTERN = /[A-HJKMNP-Z2-9]{6}/;

function normalizeRoomCode(value) {
  const upperValue = value.toUpperCase();
  const match = upperValue.match(ROOM_CODE_PATTERN);
  if (match) return match[0];

  const parts = upperValue.match(/[A-Z0-9]+/g) || [];
  for (let start = parts.length - 1; start >= 0; start -= 1) {
    let candidate = "";
    for (let end = start; end < parts.length; end += 1) {
      candidate += parts[end];
      if (candidate.length > 6) break;
      if (candidate.length === 6 && ROOM_CODE_PATTERN.test(candidate)) return candidate;
    }
  }

  return upperValue.replace(/[^A-HJKMNP-Z2-9]/g, "").slice(0, 6);
}

function mergeMessages(currentMessages, incomingMessages) {
  const messagesById = new Map(currentMessages.map((message) => [message.id, message]));
  for (const message of incomingMessages) messagesById.set(message.id, message);

  return [...messagesById.values()].sort((first, second) => {
    const firstId = Number(first.id);
    const secondId = Number(second.id);
    const firstIsSaved = Number.isFinite(firstId);
    const secondIsSaved = Number.isFinite(secondId);

    if (firstIsSaved && secondIsSaved) return firstId - secondId;
    if (firstIsSaved) return -1;
    if (secondIsSaved) return 1;
    return 0;
  });
}

function getSessionId() {
  const tabId = sessionStorage.getItem(SESSION_ID_STORAGE_KEY);
  const savedPhase = sessionStorage.getItem(PHASE_STORAGE_KEY);
  const tabHasActiveChat =
    savedPhase === "searching" ||
    (savedPhase === "chatting" && sessionStorage.getItem(ROOM_STORAGE_KEY));
  let deviceId = localStorage.getItem(SESSION_ID_STORAGE_KEY);

  if (!deviceId) {
    deviceId = tabId || crypto.randomUUID();
    localStorage.setItem(SESSION_ID_STORAGE_KEY, deviceId);
  }

  if (tabHasActiveChat && tabId && tabId !== deviceId) {
    return tabId;
  }

  sessionStorage.setItem(SESSION_ID_STORAGE_KEY, deviceId);
  return deviceId;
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
          onChange={(event) => onCodeChange(normalizeRoomCode(event.target.value))}
          onPaste={(event) => {
            const pastedCode = normalizeRoomCode(event.clipboardData.getData("text"));
            if (pastedCode.length === 6) {
              event.preventDefault();
              onCodeChange(pastedCode);
            }
          }}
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

function RoomCreateForm({ name, onNameChange, onSubmit, creating }) {
  return (
    <form className="room-join-form" onSubmit={onSubmit}>
      <label className="room-join-label" htmlFor="new-room-name">Room name</label>
      <div className="room-join-controls">
        <Input
          id="new-room-name"
          aria-label="Room name"
          className="room-name-input"
          maxLength={60}
          autoComplete="off"
          placeholder="e.g. Friday plans"
          value={name}
          variant="secondary"
          onChange={(event) => onNameChange(event.target.value)}
        />
        <Button
          className="room-create-button"
          type="submit"
          isDisabled={name.trim().length < 2 || creating}
        >
          {creating ? "Creating…" : "Create"}
        </Button>
      </div>
    </form>
  );
}

export default function App() {
  const [sessionId, setSessionId] = useState(getSessionId);
  const [clientId] = useState(() => crypto.randomUUID());
  const [phase, setPhase] = useState(getStoredPhase);
  const [ageConfirmed, setAgeConfirmed] = useState(
    () => localStorage.getItem(AGE_CONFIRMATION_STORAGE_KEY) === "true"
  );
  const [visitorCountry, setVisitorCountry] = useState(null);
  const [legalDocument, setLegalDocument] = useState(null);
  const [roomId, setRoomId] = useState(getStoredRoomId);
  const [roomInfo, setRoomInfo] = useState(getStoredRoomInfo);
  const [messages, setMessages] = useState([]);
  const [endedRoomType, setEndedRoomType] = useState("random");
  const [draft, setDraft] = useState("");
  const [statusNote, setStatusNote] = useState("");
  const [sending, setSending] = useState(false);
  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [joiningRoom, setJoiningRoom] = useState(false);
  const [roomNameInput, setRoomNameInput] = useState("");
  const [creatingRoom, setCreatingRoom] = useState(false);
  const lastIdRef = useRef(0);
  const lastPresenceCheckRef = useRef(0);
  const sendingRef = useRef(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    if (phase !== "idle") return undefined;
    let cancelled = false;
    fetch("/api/visitor-location")
      .then(async (res) => {
        if (!res.ok) throw new Error(`Country lookup failed with status ${res.status}.`);
        return res.json();
      })
      .then((data) => {
        if (!cancelled) {
          setVisitorCountry(data.countryName ? { name: data.countryName } : null);
        }
      })
      .catch((error) => {
        console.warn("Country lookup unavailable; visitor can enter their country.", error);
      });

    return () => {
      cancelled = true;
    };
  }, [phase]);

  useEffect(() => {
    const syncDeviceIdentity = (deviceId) => {
      if (
        !deviceId ||
        deviceId === sessionId ||
        phase === "searching" ||
        phase === "chatting"
      ) {
        return;
      }

      sessionStorage.setItem(SESSION_ID_STORAGE_KEY, deviceId);
      setSessionId(deviceId);
    };
    const handleStorage = (event) => {
      if (event.key === SESSION_ID_STORAGE_KEY) syncDeviceIdentity(event.newValue);
    };

    syncDeviceIdentity(localStorage.getItem(SESSION_ID_STORAGE_KEY));
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [phase, sessionId]);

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
        const checkPresence = Date.now() - lastPresenceCheckRef.current >= 5000;
        if (checkPresence) lastPresenceCheckRef.current = Date.now();
        const res = await fetch(
          `/api/messages?roomId=${encodeURIComponent(roomId)}&sessionId=${encodeURIComponent(sessionId)}&clientId=${encodeURIComponent(clientId)}&afterId=${lastIdRef.current}${checkPresence ? "&presenceCheck=1" : ""}`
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
            setMessages((prev) => {
              const pending = prev.find(
                (message) =>
                  message.pending &&
                  newMessages.some(
                    (saved) =>
                      saved.sender_id === message.sender_id && saved.body === message.body
                  )
              );
              const withoutPending = pending
                ? prev.filter((message) => message.id !== pending.id)
                : prev;
              return mergeMessages(withoutPending, newMessages);
            });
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

    const handlePageHide = () => {
      const payload = new Blob(
        [JSON.stringify({ roomId, sessionId, clientId })],
        { type: "application/json" }
      );
      if (!navigator.sendBeacon("/api/disconnect", payload)) {
        fetch("/api/disconnect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true,
        }).catch((error) => console.error("Disconnect signal failed.", error));
      }
    };
    const handlePageShow = () => pollMessages();

    pollMessages();
    const timer = setInterval(pollMessages, 250);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [phase, roomId, roomInfo.type, sessionId, clientId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function handleSend(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !roomId || phase !== "chatting" || sendingRef.current) return;

    const optimisticId = `pending-${crypto.randomUUID()}`;
    const optimisticMessage = {
      id: optimisticId,
      sender_id: sessionId,
      body: text,
      created_at: Date.now(),
      pending: true,
    };
    sendingRef.current = true;
    setSending(true);
    setStatusNote("");
    setDraft("");
    setMessages((prev) => mergeMessages(prev, [optimisticMessage]));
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
        const data = await res.json();
        if (!data.message) throw new Error("Message response did not include the saved message.");
        setMessages((prev) =>
          mergeMessages(
            prev.filter((message) => message.id !== optimisticId),
            [data.message]
          )
        );
      }
    } catch (error) {
      console.error("Message send failed.", error);
      setMessages((prev) => prev.filter((message) => message.id !== optimisticId));
      setDraft((current) => current || text);
      setStatusNote("Message could not be sent. Please try again.");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  async function joinGroupRoom(event) {
    event.preventDefault();
    const code = normalizeRoomCode(roomCodeInput);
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

      enterGroupRoom({
        id: data.roomId,
        name: data.name,
        code: data.code,
        participantCount: data.participantCount,
      });
      setRoomCodeInput("");
      setStatusNote("");
    } catch (error) {
      console.error("Joining room failed.", error);
      setStatusNote("Could not join the room. Please try again.");
    } finally {
      setJoiningRoom(false);
    }
  }

  function enterGroupRoom(room) {
    const nextRoomInfo = {
      type: "group",
      name: room.name,
      code: room.code,
      participantCount: room.participantCount,
    };
    lastIdRef.current = 0;
    setMessages([]);
    setRoomInfo(nextRoomInfo);
    setRoomId(room.id);
    storeChatState("chatting", room.id, nextRoomInfo);
    setPhase("chatting");
  }

  async function createGroupRoom(event) {
    event.preventDefault();
    const name = roomNameInput.trim();
    if (name.length < 2 || creatingRoom) return;

    setCreatingRoom(true);
    setStatusNote("");
    try {
      const res = await fetch("/api/room-create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, name }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusNote(data.error || "Could not create the room.");
        return;
      }

      enterGroupRoom(data.room);
      setRoomNameInput("");
    } catch (error) {
      console.error("Creating room failed.", error);
      setStatusNote("Could not create the room. Please try again.");
    } finally {
      setCreatingRoom(false);
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="ChatRepos home">
          <span className="brand-mark">
            <PopcornMark />
          </span>
          <span className="brand-name">ChatRepos</span>
        </a>
        <nav className="landing-nav" aria-label="Legal and page links">
          <button type="button" onClick={() => setLegalDocument("privacy")}>Privacy</button>
          <button type="button" onClick={() => setLegalDocument("terms")}>Terms</button>
          {phase === "idle" && <a href="#faqs">FAQs</a>}
        </nav>
      </header>

      <div className={`app-layout app-layout--${phase}`} inert={!ageConfirmed && phase === "idle"}>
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
                      : "Connected to a random stranger."}
                  </p>
                </div>
                <Button
                  className="header-action header-action--danger"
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
                    className="header-action header-action--danger"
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
              <div className="landing-page">
                <section className="landing-intro">
                  <p className="landing-eyebrow">ONE-TO-ONE OR GROUP CHAT</p>
                  <h1>Talk to someone new.</h1>
                  <p className="landing-description">
                    Start a one-to-one chat or join a group using its room code.
                  </p>
                </section>
                <section className="landing-options" aria-label="Choose a conversation">
                  <article className="landing-option landing-option--random">
                    <span className="landing-option-index">01</span>
                    <div>
                      <h2>Random conversation</h2>
                      <p>Get paired for a one-to-one conversation.</p>
                    </div>
                    <Button className="home-start-button" onPress={joinRandomRoom}>
                      Start a conversation
                      <span aria-hidden="true">→</span>
                    </Button>
                  </article>
                  <article className="landing-option landing-option--group">
                    <span className="landing-option-index">02</span>
                    <div>
                      <h2>Create a group room</h2>
                      <p>Choose a name. We’ll make a code to share.</p>
                    </div>
                    <RoomCreateForm
                      name={roomNameInput}
                      onNameChange={setRoomNameInput}
                      onSubmit={createGroupRoom}
                      creating={creatingRoom}
                    />
                  </article>
                  <article className="landing-option landing-option--join">
                    <span className="landing-option-index">03</span>
                    <div>
                      <h2>Join a group room</h2>
                      <p>Enter the six-character code you were given.</p>
                    </div>
                    <RoomJoinForm
                      code={roomCodeInput}
                      onCodeChange={setRoomCodeInput}
                      onSubmit={joinGroupRoom}
                      joining={joiningRoom}
                    />
                  </article>
                </section>
                <div className="landing-information">
                  <section
                    className="landing-info-section"
                    id="privacy"
                    aria-labelledby="privacy-title"
                  >
                    <div className="landing-info-heading">
                      <p className="landing-eyebrow">PRIVACY</p>
                      <h2 id="privacy-title">Clear about what stays here.</h2>
                    </div>
                    <p className="privacy-intro">
                      No account is required. A random session ID identifies you across tabs in
                      this browser profile. Your age confirmation is saved in this browser until
                      its site data is cleared. Room details, participant IDs, connection
                      timestamps, and message content are stored in Turso to run the service.
                    </p>
                    <div className="privacy-facts">
                      <article>
                        <h3>Who sees messages</h3>
                        <p>
                          People in the room can read its messages. The admin dashboard shows
                          connection details, not message content. Site operators with database
                          credentials can access stored records.
                        </p>
                      </article>
                      <article>
                        <h3>Random chats</h3>
                        <p>
                          Messages are deleted when a participant ends the chat or closes their
                          last active tab. Reloading reconnects during a brief grace period; if
                          the browser cannot signal closure, inactivity is detected within 45
                          seconds.
                        </p>
                      </article>
                      <article>
                        <h3>Group rooms</h3>
                        <p>
                          Messages remain while members are in the room. When the last member
                          leaves, the room closes and its messages are permanently deleted. An
                          admin can also close the room sooner.
                        </p>
                      </article>
                    </div>
                  </section>

                  <section
                    className="landing-info-section"
                    id="faqs"
                    aria-labelledby="faqs-title"
                  >
                    <div className="landing-info-heading">
                      <p className="landing-eyebrow">FAQ</p>
                      <h2 id="faqs-title">A few useful details.</h2>
                    </div>
                    <div className="faq-list">
                      <details>
                        <summary>Do I need to sign up?</summary>
                        <p>
                          No. ChatRepos uses a random session ID in your browser tab instead of
                          an account or profile.
                        </p>
                      </details>
                      <details>
                        <summary>How do I create or join a group?</summary>
                        <p>
                          Choose a room name to create a room; you’ll join it immediately and
                          receive a six-character code to share. To join an existing room, enter
                          its code. Rooms hold up to 10 active members.
                        </p>
                      </details>
                      <details>
                        <summary>What happens when I leave a group room?</summary>
                        <p>
                          The room stays open while other members remain. When the last member
                          leaves, the room closes and its messages are permanently deleted. An
                          admin can also close it sooner.
                        </p>
                      </details>
                      <details>
                        <summary>Can I return to my chat after a reload?</summary>
                        <p>
                          Reloading the same browser tab keeps your current chat. A different
                          device or a new tab does not automatically inherit that session.
                        </p>
                      </details>
                    </div>
                  </section>
                </div>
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
                <div className="message-composer">
                  <span className="message-composer-icon" aria-hidden="true">
                    <svg viewBox="0 0 20 20" fill="none">
                      <path d="M3.5 4.5h13v9h-7l-4 3v-3h-2v-9Z" />
                      <path d="M6.5 8h7M6.5 10.5h4" />
                    </svg>
                  </span>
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
                </div>
              </form>
              {statusNote && <p className="send-error" role="status">{statusNote}</p>}
            </>
          )}

          {phase === "left" && (
            <div className="waiting-view ended-view">
              <h2>{statusNote || "This conversation has ended."}</h2>
              <p>
                {endedRoomType === "group"
                  ? "If other members remain, the room stays open. When the last member leaves, it closes and its messages are permanently deleted."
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
      {phase === "idle" && !ageConfirmed && (
        <AgeGate
          country={visitorCountry}
          onAccept={() => {
            localStorage.setItem(AGE_CONFIRMATION_STORAGE_KEY, "true");
            setAgeConfirmed(true);
          }}
          onOpenPolicy={setLegalDocument}
        />
      )}
      <LegalDocumentDialog
        document={legalDocument}
        onClose={() => setLegalDocument(null)}
      />
    </main>
  );
}
