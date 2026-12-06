import "./App.css";
import { useEffect, useRef, useState } from "react";
import { Button, Input } from "./ui.jsx";
import { AgeGate, LegalDocumentDialog } from "./LegalDialogs.jsx";
import ThemeToggle from "./ThemeToggle.jsx";
import {
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  ImageIcon,
  LockIcon,
  ChatBubbleIcon,
  MoreIcon,
  MicIcon,
  SendIcon,
  StickerIcon,
  StopIcon,
  UnlockIcon,
  VideoIcon,
  XIcon,
} from "./icons.jsx";
import VideoStage from "./VideoStage.jsx";
import {
  ImageMessage,
  MediaLightbox,
  StickerMessage,
  StickerPicker,
  VoiceMessage,
} from "./MessageMedia.jsx";
import { formatClock, formatCount, formatDuration, prepareImage, recorderMimeType } from "./media.js";
import { useViewportHeight } from "./useViewportHeight.js";
import { getGroupRoomId } from "./group-room.js";
import { PREVIEW_API_MESSAGE, readJson } from "./api.js";

const PHASE_STORAGE_KEY = "chatrepos_phase";
const SESSION_ID_STORAGE_KEY = "chatrepos_session_id";
const AGE_CONFIRMATION_STORAGE_KEY = "chatrepos_age_confirmed_v1";
const ROOM_STORAGE_KEY = "chatrepos_room_id";
const ROOM_TYPE_STORAGE_KEY = "chatrepos_room_type";
const ROOM_NAME_STORAGE_KEY = "chatrepos_room_name";
const ROOM_CODE_STORAGE_KEY = "chatrepos_room_code";
const PRESENCE_CHECK_INTERVAL_MS = 4_000;

function normalizeRoomCode(value) {
  return value.replace(/\D/g, "").slice(0, 8);
}

function keepInputVisible(event) {
  const input = event.currentTarget;
  window.setTimeout(() => {
    input.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, 250);
}

async function getApiError(response, fallback) {
  try {
    const data = await response.json();
    return typeof data.error === "string" ? data.error : fallback;
  } catch {
    return fallback;
  }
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

function formatRoomEvent(event) {
  const memberName = (sessionId) => `Member ${String(sessionId || "").slice(0, 6)}`;
  const actorName =
    event.actorType === "admin"
      ? "an admin"
      : event.actorType === "system"
        ? "the system"
        : `${memberName(event.actorSessionId)} (host)`;
  const subjectName = memberName(event.subjectSessionId);

  switch (event.type) {
    case "member_left":
      return event.actorType === "system"
        ? `${subjectName} disconnected.`
        : `${subjectName} left the room.`;
    case "member_removed":
      return `${subjectName} was removed by ${actorName}.`;
    case "room_locked":
      return `Room locked by ${actorName}.`;
    case "room_unlocked":
      return `Room unlocked by ${actorName}.`;
    case "room_closed":
      return event.actorType === "admin"
        ? "Room closed by an admin."
        : "Room closed because no members remain.";
    default:
      return "Room activity updated.";
  }
}

let sessionPromise = null;

function loadSession() {
  if (!sessionPromise) {
    sessionPromise = fetch("/api/session", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async (response) => {
        const data = await readJson(response);
        if (!response.ok || !data) {
          throw new Error(
            response.ok
              ? PREVIEW_API_MESSAGE
              : `Session bootstrap failed with status ${response.status}.`
          );
        }
        if (!data.sessionId) {
          throw new Error("Session bootstrap did not return a session ID.");
        }
        return data.sessionId;
      })
      .catch((error) => {
        sessionPromise = null;
        throw error;
      });
  }

  return sessionPromise;
}

async function apiFetch(input, init = {}) {
  await loadSession();
  return fetch(input, { ...init, credentials: "same-origin" });
}

const MESSAGE_REACTION_OPTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥"];

function reactionsEqual(first, second) {
  if (first.length !== second.length) return false;
  return first.every(
    (reaction, index) =>
      String(reaction.messageId) === String(second[index].messageId) &&
      reaction.sessionId === second[index].sessionId &&
      reaction.emoji === second[index].emoji
  );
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
    isHost: false,
    locked: null,
    participants: [],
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
          maxLength={8}
          inputMode="numeric"
          enterKeyHint="go"
          autoComplete="off"
          placeholder="8-digit code"
          value={code}
          variant="secondary"
          onFocus={keepInputVisible}
          onChange={(event) => onCodeChange(normalizeRoomCode(event.target.value))}
          onPaste={(event) => {
            const pastedCode = normalizeRoomCode(event.clipboardData.getData("text"));
            if (pastedCode.length === 8) {
              event.preventDefault();
              onCodeChange(pastedCode);
            }
          }}
        />
        <Button
          className="room-join-button"
          type="submit"
          isDisabled={code.trim().length !== 8 || joining}
        >
          {joining ? "Requesting…" : "Join room"}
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
          enterKeyHint="done"
          autoComplete="off"
          placeholder="e.g. Friday plans"
          value={name}
          variant="secondary"
          onFocus={keepInputVisible}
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
  useViewportHeight();
  const [sessionId, setSessionId] = useState(
    () => sessionStorage.getItem(SESSION_ID_STORAGE_KEY) || ""
  );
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
  const [roomEvents, setRoomEvents] = useState([]);
  const [joinRequests, setJoinRequests] = useState([]);
  const [roomManagementNotice, setRoomManagementNotice] = useState("");
  const [pendingJoin, setPendingJoin] = useState(null);
  const [decidingJoinRequest, setDecidingJoinRequest] = useState("");
  const [managingRoom, setManagingRoom] = useState("");
  const [roomCodeHidden, setRoomCodeHidden] = useState(false);
  const [roomControlsOpen, setRoomControlsOpen] = useState(false);
  const [videoActive, setVideoActive] = useState(false);
  const [videoWanted, setVideoWanted] = useState(false);
  const [videoUnread, setVideoUnread] = useState(0);
  const [composerFocused, setComposerFocused] = useState(false);
  const [endedRoomType, setEndedRoomType] = useState("random");
  const [draft, setDraft] = useState("");
  const [statusNote, setStatusNote] = useState("");
  const [sending, setSending] = useState(false);
  const [activity, setActivity] = useState(null);
  const [pendingImage, setPendingImage] = useState(null);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [messageMenuId, setMessageMenuId] = useState(null);
  const [messageMenuPosition, setMessageMenuPosition] = useState(null);
  const [messageReactions, setMessageReactions] = useState([]);
  const [lightbox, setLightbox] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [joiningRoom, setJoiningRoom] = useState(false);
  const [roomNameInput, setRoomNameInput] = useState("");
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [roomCue, setRoomCue] = useState(null);
  const lastIdRef = useRef(0);
  const lastRoomEventIdRef = useRef(0);
  const lastPresenceCheckRef = useRef(0);
  const lastJoinRequestCheckRef = useRef(0);
  const sendingRef = useRef(false);
  const bottomRef = useRef(null);
  const imageInputRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const mediaChunksRef = useRef([]);
  const recordingCancelledRef = useRef(false);
  const recordTimerRef = useRef(null);
  const recordStartedRef = useRef(0);
  const roomCueTimerRef = useRef(null);
  const requeueChatRef = useRef(null);
  const videoActiveRef = useRef(false);
  const videoWantedRef = useRef(false);
  const roomVideoEnabledRef = useRef(false);
  const videoChatFocusedRef = useRef(false);
  const sessionIdRef = useRef("");
  const threadRef = useRef(null);
  const composerInputRef = useRef(null);
  const matchCooldownUntilRef = useRef(0);

  useEffect(() => () => window.clearTimeout(roomCueTimerRef.current), []);

  useEffect(() => {
    if (!messageMenuId) return undefined;
    const closeOnOutside = (event) => {
      if (!event.target.closest?.(".message-tools")) setMessageMenuId(null);
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setMessageMenuId(null);
    };
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("scroll", closeOnEscape, true);
    window.addEventListener("resize", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("scroll", closeOnEscape, true);
      window.removeEventListener("resize", closeOnEscape);
    };
  }, [messageMenuId]);

  function scrollToRoom(event, roomTarget) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    event.preventDefault();
    const targetHash = `#${roomTarget}`;
    if (window.location.hash !== targetHash) {
      window.history.pushState(null, "", targetHash);
    }

    setRoomCue(roomTarget);
    window.clearTimeout(roomCueTimerRef.current);
    roomCueTimerRef.current = window.setTimeout(() => setRoomCue(null), 4_800);
    document.getElementById(roomTarget)?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "center",
    });
  }

  useEffect(() => {
    if (phase !== "chatting" || !composerFocused) return undefined;
    const viewport = window.visualViewport;
    const keepLatestVisible = () => {
      bottomRef.current?.scrollIntoView({ block: "end" });
    };
    const frame = window.requestAnimationFrame(keepLatestVisible);
    viewport?.addEventListener("resize", keepLatestVisible);
    return () => {
      window.cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", keepLatestVisible);
    };
  }, [phase, composerFocused]);

  function focusComposer() {
    setVideoUnread(0);
    setComposerFocused(true);
    window.requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ block: "end" }));
    window.setTimeout(() => bottomRef.current?.scrollIntoView({ block: "end" }), 250);
  }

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
    let cancelled = false;

    loadSession()
      .then((serverSessionId) => {
        if (cancelled) return;
        sessionStorage.setItem(SESSION_ID_STORAGE_KEY, serverSessionId);
        setSessionId(serverSessionId);
      })
      .catch((error) => {
        console.error("Session bootstrap failed.", error);
        if (!cancelled) {
          setStatusNote("Could not establish a secure session. Please reload the page.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    storeChatState(phase, roomId, roomInfo);
  }, [phase, roomId, roomInfo]);

  useEffect(() => {
    let cancelled = false;
    let polling = false;
    let timer = null;

    const sendBeat = async () => {
      if (polling || document.visibilityState === "hidden") return;
      polling = true;
      try {
        const res = await apiFetch("/api/activity", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setActivity(data);
      } catch {
        // Presence is decorative; chat keeps working when the heartbeat fails.
      } finally {
        polling = false;
      }
    };

    const leavePresence = () => {
      const payload = new Blob(
        [JSON.stringify({ clientId, leaving: true })],
        { type: "application/json" }
      );
      if (!navigator.sendBeacon("/api/activity", payload)) {
        fetch("/api/activity", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true,
        }).catch((error) => console.error("Presence update failed.", error));
      }
    };

    sendBeat();
    timer = window.setInterval(sendBeat, 3_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") sendBeat();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leavePresence);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leavePresence);
    };
  }, [clientId]);

  useEffect(() => {
    if (!pendingImage?.previewUrl) return undefined;
    const previewUrl = pendingImage.previewUrl;
    return () => URL.revokeObjectURL(previewUrl);
  }, [pendingImage]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    if (!pendingJoin) return undefined;
    let cancelled = false;
    let polling = false;

    const pollJoinRequest = async () => {
      if (polling) return;
      polling = true;
      try {
        const res = await apiFetch(
          `/api/room-requests?roomId=${encodeURIComponent(pendingJoin.roomId)}`
        );
        if (res.status === 404) {
          if (!cancelled) {
            setPendingJoin(null);
            setStatusNote("This join request is no longer available. Check the room code and try again.");
          }
          return;
        }
        if (!res.ok) throw new Error(`Checking join request failed with status ${res.status}.`);
        const data = await res.json();
        if (cancelled) return;

        if (data.status === "approved") {
          setPendingJoin(null);
          enterGroupRoom(data);
        } else if (data.status === "rejected") {
          setPendingJoin(null);
          setStatusNote(
            data.locked
              ? "This room is locked. Ask the host to unlock it."
              : "The host declined your request."
          );
        } else if (data.status === "closed") {
          setPendingJoin(null);
          setStatusNote("This room is no longer available.");
        } else if (data.status === "cancelled") {
          setPendingJoin(null);
          setStatusNote("Join request cancelled.");
        }
      } catch (error) {
        console.error("Join request polling failed.", error);
      } finally {
        polling = false;
      }
    };

    pollJoinRequest();
    const timer = setInterval(pollJoinRequest, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pendingJoin]);

  function joinRandomRoom() {
    stopRecording(false);
    setPendingImage(null);
    setStickerOpen(false);
    setMessageMenuId(null);
    storeChatState("searching");
    setStatusNote("");
    lastIdRef.current = 0;
    lastRoomEventIdRef.current = 0;
    setMessages([]);
    setRoomEvents([]);
    setRoomId(null);
    setRoomInfo({ type: "random", name: "", code: "" });
    setVideoActive(false);
    setVideoUnread(0);
    setPhase("searching");
  }

  // Queue straight back into matching after the other person ends or skips a
  // random chat, so a skip never leaves either side stranded.
  function requeueForNewChat() {
    stopRecording(false);
    setPendingImage(null);
    setStickerOpen(false);
    setLightbox(null);
    setJoinRequests([]);
    setRoomControlsOpen(false);
    setComposerFocused(false);
    setMessageMenuId(null);
    setStatusNote("");
    lastIdRef.current = 0;
    lastRoomEventIdRef.current = 0;
    setMessages([]);
    setRoomEvents([]);
    setRoomId(null);
    setRoomInfo({ type: "random", name: "", code: "" });
    setVideoActive(false);
    setVideoUnread(0);
    storeChatState("searching");
    setPhase("searching");
  }

  // Polling effects call this through a ref so they keep a stable dependency list.
  requeueChatRef.current = requeueForNewChat;
  videoActiveRef.current = videoActive;
  videoWantedRef.current = videoWanted;
  videoChatFocusedRef.current = composerFocused;
  sessionIdRef.current = sessionId;

  async function reactToMessage(messageId, emoji) {
    if (!roomId) return;
    setMessageMenuId(null);
    setMessageReactions((current) => {
      const mine = current.find(
        (reaction) =>
          String(reaction.messageId) === String(messageId) && reaction.sessionId === sessionId
      );
      const rest = current.filter(
        (reaction) =>
          !(String(reaction.messageId) === String(messageId) && reaction.sessionId === sessionId)
      );
      return mine?.emoji === emoji ? rest : [...rest, { messageId, sessionId, emoji }];
    });

    try {
      await apiFetch("/api/message-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId, messageId, action: "react", emoji }),
      });
    } catch (error) {
      console.error("Reaction failed.", error);
      setStatusNote("Could not send that reaction.");
    }
  }

  async function unsendMessage(messageId) {
    if (!roomId) return;
    setMessageMenuId(null);
    try {
      const res = await apiFetch("/api/message-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId, messageId, action: "unsend" }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Unsend failed.");
      setMessages((current) =>
        current.filter((message) => String(message.id) !== String(messageId))
      );
      setMessageReactions((current) =>
        current.filter((reaction) => String(reaction.messageId) !== String(messageId))
      );
    } catch (error) {
      console.error("Unsend failed.", error);
      setStatusNote("Could not unsend that message.");
    }
  }

  async function skipConversation() {
    const currentRoom = roomId;
    setEndedRoomType("random");
    setPendingImage(null);
    setStickerOpen(false);
    setLightbox(null);
    setJoinRequests([]);
    setRoomControlsOpen(false);
    setComposerFocused(false);
    setStatusNote("");

    // Release the room first so the next match cannot pair us back with the
    // same stranger.
    if (currentRoom) {
      await apiFetch("/api/leave", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId: currentRoom }),
      }).catch((error) => console.error("Leaving room failed.", error));
    }

    // Give the other person a moment to pick up someone else before we rejoin
    // the queue, instead of instantly pairing with them again.
    matchCooldownUntilRef.current = Date.now() + 2500;
    joinRandomRoom();
  }

  async function leaveRoom(nextPhase = "left", note = "You left the chat.") {
    const currentRoom = roomId;
    setEndedRoomType(roomInfo.type);
    stopRecording(false);
    setPendingImage(null);
    setStickerOpen(false);
    setLightbox(null);
    storeChatState(nextPhase);
    setRoomId(null);
    setRoomInfo({ type: "random", name: "", code: "" });
    setMessages([]);
    setJoinRequests([]);
    setRoomControlsOpen(false);
    setVideoActive(false);
    setVideoWanted(false);
    setVideoUnread(0);
    setComposerFocused(false);
    setMessageMenuId(null);
    setPhase(nextPhase);
    setStatusNote(note);

    await apiFetch("/api/leave", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId: currentRoom }),
    }).catch((error) => {
      console.error("Leaving room failed.", error);
      setStatusNote("You left, but the server could not confirm the room update.");
    });
  }

  function backToHome() {
    storeChatState("idle");
    setRoomId(null);
    setRoomInfo({ type: "random", name: "", code: "" });
    setMessages([]);
    setRoomEvents([]);
    setJoinRequests([]);
    setPendingJoin(null);
    setVideoActive(false);
    setVideoWanted(false);
    setVideoUnread(0);
    setStatusNote("");
    setPhase("idle");
  }

  function startRandomChat() {
    setVideoActive(false);
    setVideoWanted(false);
    setVideoUnread(0);
    joinRandomRoom();
  }

  function startRandomVideoChat() {
    setVideoActive(false);
    setVideoWanted(true);
    setVideoUnread(0);
    joinRandomRoom();
  }

  async function startVideo() {
    if (!roomId || phase !== "chatting") return;
    setStatusNote("");
    if (roomInfo.type === "group") {
      if (!roomInfo.isHost && !roomInfo.videoEnabled) {
        setStatusNote("The host has not enabled video in this room.");
        return;
      }
      if (!roomInfo.videoEnabled) {
        const enabled = await controlRoom("video-on");
        if (!enabled) return;
      }
    } else {
      setVideoWanted(true);
    }
    setVideoUnread(0);
    roomVideoEnabledRef.current = true;
    setVideoActive(true);
  }

  function leaveVideoCall() {
    setVideoActive(false);
    setVideoUnread(0);
    if (roomInfo.type === "group") {
      setRoomManagementNotice("You left the video call. The room chat is still open.");
    }
  }

  function endVideoChat() {
    setVideoActive(false);
    setVideoUnread(0);
    if (roomInfo.type === "random") {
      // For random video, just hide video and stay in chatting phase;
      // don't switch to text chat.
      return;
    }
    leaveRoom("left", "You ended the video chat.");
  }

  function skipVideoChat() {
    setVideoActive(false);
    setVideoUnread(0);
    if (roomInfo.type === "random") {
      // For random video, just hide video and stay in chatting phase;
      // don't switch to text chat. Re-join the video queue after a moment.
      matchCooldownUntilRef.current = Date.now() + 2500;
      return;
    }
    skipConversation();
  }

  function openChatFromVideo() {
    setVideoUnread(0);
    setComposerFocused(true);
    threadRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    window.setTimeout(() => {
      composerInputRef.current?.focus({ preventScroll: true });
      bottomRef.current?.scrollIntoView({ block: "end" });
    }, 80);
  }

  useEffect(() => {
    if (phase !== "searching") return;
    let cancelled = false;
    let polling = false;

    const pollMatch = async () => {
      if (polling || Date.now() < matchCooldownUntilRef.current) return;
      polling = true;
      try {
        const res = await apiFetch("/api/match", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        const data = await res.json();
        if (!cancelled && data.status === "matched") {
          const nextRoomInfo = {
            type: "random",
            name: "",
            code: "",
          };
          storeChatState("chatting", data.roomId, nextRoomInfo);
          setRoomId(data.roomId);
          setRoomInfo(nextRoomInfo);
          setVideoUnread(0);
          setVideoActive(videoWantedRef.current);
          setPhase("chatting");
        }
      } catch (error) {
        console.error("Matching request failed.", error);
      } finally {
        polling = false;
      }
    };

    pollMatch();
    const timer = setInterval(pollMatch, 1000);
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
        const checkPresence =
          Date.now() - lastPresenceCheckRef.current >= PRESENCE_CHECK_INTERVAL_MS;
        const checkJoinRequests = Date.now() - lastJoinRequestCheckRef.current >= 2000;
        if (checkPresence) lastPresenceCheckRef.current = Date.now();
        if (checkJoinRequests) lastJoinRequestCheckRef.current = Date.now();
        const res = await apiFetch(
          `/api/messages?roomId=${encodeURIComponent(roomId)}&clientId=${encodeURIComponent(clientId)}&afterId=${lastIdRef.current}&afterEventId=${lastRoomEventIdRef.current}${checkPresence ? "&presenceCheck=1" : ""}${checkJoinRequests ? "&includeRequests=1" : ""}`
        );
        if (res.status === 403 || res.status === 404) {
          const note = await getApiError(
            res,
            "This conversation has ended. Its room data was deleted."
          );
          if (!cancelled) {
            setEndedRoomType(roomInfo.type);
            if (roomInfo.type === "random") {
              requeueChatRef.current?.();
              return;
            }
            stopRecording(false);
            setPendingImage(null);
            setStickerOpen(false);
            setLightbox(null);
            storeChatState("left");
            setRoomId(null);
            setRoomInfo({ type: "random", name: "", code: "" });
            setMessages([]);
            setPhase("left");
            setStatusNote(note);
          }
          return;
        }
        if (!res.ok) {
          setStatusNote(
            await getApiError(res, `Could not refresh chat (HTTP ${res.status}).`)
          );
          return;
        }
        const data = await res.json();
        if (cancelled) return;
        if (data.roomType === "group") {
          const wasVideoEnabled = roomVideoEnabledRef.current;
          roomVideoEnabledRef.current = Boolean(data.videoEnabled);
          if (wasVideoEnabled && !data.videoEnabled && videoActiveRef.current) {
            setVideoActive(false);
            setVideoUnread(0);
            setRoomManagementNotice("The host turned video off for this room.");
          }
          if (!wasVideoEnabled && data.videoEnabled) {
            setRoomManagementNotice("The host turned video on for this room. You can join the video call.");
            setVideoActive(true);
          }
          setRoomInfo((current) => {
            const nextParticipants = Array.isArray(data.participants)
              ? data.participants
              : current.participants || [];
            const currentParticipants = current.participants || [];
            const participantsChanged =
              nextParticipants.length !== currentParticipants.length ||
              nextParticipants.some((participant, index) => {
                const previous = currentParticipants[index];
                return (
                  participant.sessionId !== previous?.sessionId ||
                  participant.joinedAt !== previous?.joinedAt ||
                  participant.online !== previous?.online ||
                  participant.micBlocked !== previous?.micBlocked ||
                  participant.cameraBlocked !== previous?.cameraBlocked ||
                  participant.isCohost !== previous?.isCohost
                );
              });
            const nextName = data.roomName || current.name;
            const nextParticipantCount = data.participantCount;
            const nextIsHost = Boolean(data.isHost);
            const nextLocked = Boolean(data.locked);
            const nextVideoEnabled = Boolean(data.videoEnabled);
            const nextMicBlocked = Boolean(data.myMicBlocked);
            const nextCameraBlocked = Boolean(data.myCameraBlocked);
            const nextChatLocked = Boolean(data.chatLocked);
            const nextAudioLocked = Boolean(data.audioLocked);
            const nextCohost = Boolean(data.myCohost);

            if (
              current.type === "group" &&
              current.name === nextName &&
              current.participantCount === nextParticipantCount &&
              current.isHost === nextIsHost &&
              current.locked === nextLocked &&
              Boolean(current.videoEnabled) === nextVideoEnabled &&
              Boolean(current.myMicBlocked) === nextMicBlocked &&
              Boolean(current.myCameraBlocked) === nextCameraBlocked &&
              Boolean(current.chatLocked) === nextChatLocked &&
              Boolean(current.audioLocked) === nextAudioLocked &&
              Boolean(current.myCohost) === nextCohost &&
              !participantsChanged
            ) {
              return current;
            }

            return {
              ...current,
              type: "group",
              name: nextName,
              participantCount: nextParticipantCount,
              isHost: nextIsHost,
              locked: nextLocked,
              videoEnabled: nextVideoEnabled,
              myMicBlocked: nextMicBlocked,
              myCameraBlocked: nextCameraBlocked,
              chatLocked: nextChatLocked,
              audioLocked: nextAudioLocked,
              myCohost: nextCohost,
              participants: nextParticipants,
            };
          });
          if (checkJoinRequests) {
            setJoinRequests((current) => {
              const next = Array.isArray(data.joinRequests) ? data.joinRequests : [];
              const requestsChanged =
                current.length !== next.length ||
                next.some(
                  (request, index) =>
                    request.sessionId !== current[index]?.sessionId ||
                    request.createdAt !== current[index]?.createdAt
                );
              return requestsChanged ? next : current;
            });
          }
        }

        if (Array.isArray(data.reactions)) {
          const nextReactions = data.reactions;
          setMessageReactions((current) =>
            reactionsEqual(current, nextReactions) ? current : nextReactions
          );
        }

        if (Array.isArray(data.messages) && data.messages.length > 0) {
          const newMessages = data.messages.filter((message) => message.id > lastIdRef.current);
          if (newMessages.length > 0) {
            lastIdRef.current = newMessages[newMessages.length - 1].id;
            const incomingCount = newMessages.filter(
              (message) => message.sender_id !== sessionIdRef.current
            ).length;
            if (incomingCount > 0 && videoActiveRef.current && !videoChatFocusedRef.current) {
              const compactView = window.matchMedia("(max-width: 900px)").matches;
              if (compactView || document.visibilityState !== "visible") {
                setVideoUnread((count) => count + incomingCount);
              }
            }
            setMessages((prev) => {
              const pending = prev.find(
                (message) =>
                  message.pending &&
                  newMessages.some(
                    (saved) =>
                      saved.sender_id === message.sender_id &&
                      saved.body === message.body &&
                      (saved.kind || "text") === (message.kind || "text")
                  )
              );
              const withoutPending = pending
                ? prev.filter((message) => message.id !== pending.id)
                : prev;
              return mergeMessages(withoutPending, newMessages);
            });
          }
        }

        if (Array.isArray(data.messageIds)) {
          const activeIds = new Set(data.messageIds.map((id) => String(id)));
          setMessages((prev) => {
            const next = prev.filter(
              (message) => message.pending || activeIds.has(String(message.id))
            );
            return next.length === prev.length ? prev : next;
          });
        }

        if (Array.isArray(data.roomEvents) && data.roomEvents.length > 0) {
          const newEvents = data.roomEvents.filter(
            (event) => event.id > lastRoomEventIdRef.current
          );
          if (newEvents.length > 0) {
            lastRoomEventIdRef.current = newEvents[newEvents.length - 1].id;
            setRoomEvents((current) => [...current, ...newEvents]);
          }
        }

        if (data.roomStatus === "closed") {
          setEndedRoomType(roomInfo.type);
          stopRecording(false);
          setPendingImage(null);
          setStickerOpen(false);
          setLightbox(null);

          // A random chat that the other person ended or skipped should put us
          // straight back in the queue instead of ending our session.
          if (roomInfo.type === "random" && data.closedBy === "other") {
            requeueChatRef.current?.();
            return;
          }

          storeChatState("left");
          setRoomId(null);
          setRoomInfo({ type: "random", name: "", code: "" });
          setMessages([]);
          setPhase("left");
          setStatusNote(
            roomInfo.type === "group"
              ? data.roomEvents?.some(
                  (event) => event.type === "room_closed" && event.actorType === "admin"
                )
                ? "An admin closed this room."
                : "This group room closed because no members remain."
              : data.closedBy === "you"
                ? "You left the chat."
                : data.closedBy === "admin"
                  ? "An admin ended this chat."
                : "Stranger disconnected."
          );
        }
      } catch (error) {
        console.error("Message polling failed.", error);
        setStatusNote("Chat connection interrupted. Retrying…");
      } finally {
        polling = false;
      }
    };

    const handlePageHide = () => {
      const payload = new Blob(
        [JSON.stringify({ roomId, clientId })],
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
    const timer = setInterval(pollMessages, 1000);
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

  async function uploadAttachment(blob, kind, durationMs = null) {
    if (!roomId) throw new Error("Reconnect to a room before sending media.");
    const params = new URLSearchParams({ roomId, kind });
    if (durationMs) params.set("durationMs", String(Math.round(durationMs)));
    const fallbackType = kind === "image" ? "image/jpeg" : "audio/webm";
    const res = await apiFetch(`/api/media?${params.toString()}`, {
      method: "POST",
      headers: { "Content-Type": blob.type || fallbackType },
      body: blob,
    });
    if (!res.ok) {
      const message = await getApiError(
        res,
        res.status === 413
          ? "That file is too large. Choose a smaller one."
          : `Upload failed (HTTP ${res.status}).`
      );
      throw new Error(message);
    }
    const data = await res.json();
    if (!data.media) throw new Error("The upload did not return a media file.");
    return data.media;
  }

  async function sendMessagePayload({ kind = "text", body = "", mediaId = "", optimisticMedia = null }) {
    if (!roomId || phase !== "chatting" || sendingRef.current) return false;

    const optimisticId = `pending-${crypto.randomUUID()}`;
    const optimisticMessage = {
      id: optimisticId,
      sender_id: sessionId,
      body,
      kind,
      media: optimisticMedia,
      created_at: Date.now(),
      pending: true,
    };

    sendingRef.current = true;
    setSending(true);
    setStatusNote("");
    setMessages((prev) => mergeMessages(prev, [optimisticMessage]));

    try {
      const res = await apiFetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId,
          body,
          kind,
          ...(mediaId ? { mediaId } : {}),
        }),
      });

      const data = res.ok
        ? await res.json()
        : await getApiError(res, `Sending message failed (HTTP ${res.status}).`);
      if (res.status === 404 || res.status === 409) {
        setEndedRoomType(roomInfo.type);
        stopRecording(false);
        setPendingImage(null);
        setStickerOpen(false);
        setLightbox(null);
        storeChatState("left");
        setRoomId(null);
        setRoomInfo({ type: "random", name: "", code: "" });
        setMessages([]);
        setPhase("left");
        setStatusNote(
          res.status === 404
            ? typeof data === "string"
              ? data
              : "This conversation has ended. Its room data was deleted."
            : roomInfo.type === "group"
            ? typeof data === "string"
              ? data
              : "This group room is no longer available."
            : "Stranger disconnected."
        );
        return false;
      }
      if (!res.ok) throw new Error(data);
      if (!data.message) throw new Error("Message response did not include the saved message.");

      setMessages((prev) =>
        mergeMessages(
          prev.filter((message) => message.id !== optimisticId),
          [data.message]
        )
      );
      return true;
    } catch (error) {
      console.error("Message send failed.", error);
      setMessages((prev) => prev.filter((message) => message.id !== optimisticId));
      if (kind === "text") setDraft((current) => current || body);
      setStatusNote(error.message || "Message could not be sent. Please try again.");
      return false;
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  async function handleSend(event) {
    event.preventDefault();
    if (sendingRef.current || uploading) return;

    if (pendingImage) {
      const image = pendingImage;
      const caption = draft.trim();
      setUploading(true);
      setStatusNote("");
      try {
        const media = await uploadAttachment(image.file, "image");
        const sent = await sendMessagePayload({
          kind: "image",
          body: caption,
          mediaId: media.id,
          optimisticMedia: { ...media, url: image.previewUrl },
        });
        if (sent) {
          setDraft("");
          setPendingImage(null);
        }
      } catch (error) {
        setStatusNote(error.message || "The photo could not be sent.");
      } finally {
        setUploading(false);
      }
      return;
    }

    const text = draft.trim();
    if (!text) return;
    const sent = await sendMessagePayload({ kind: "text", body: text });
    if (sent) setDraft("");
  }

  async function handleImageSelected(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploading || sending) return;
    setStatusNote("");
    setStickerOpen(false);
    try {
      const prepared = await prepareImage(file);
      setPendingImage({
        file: prepared,
        previewUrl: URL.createObjectURL(prepared),
        name: prepared.name,
        size: prepared.size,
      });
      setComposerFocused(true);
    } catch (error) {
      setStatusNote(error.message || "That image could not be prepared.");
    }
  }

  async function sendSticker(sticker) {
    setStickerOpen(false);
    if (!roomId || sendingRef.current) return;
    await sendMessagePayload({ kind: "sticker", body: sticker.emoji });
  }

  async function startRecording() {
    if (recording || uploading || sending) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setStatusNote("Voice notes are not supported in this browser.");
      return;
    }

    setStatusNote("");
    setStickerOpen(false);
    setComposerFocused(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const mimeType = recorderMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mediaStreamRef.current = stream;
      mediaChunksRef.current = [];
      recordingCancelledRef.current = false;

      recorder.ondataavailable = (chunkEvent) => {
        if (chunkEvent.data?.size) mediaChunksRef.current.push(chunkEvent.data);
      };

      recorder.onstop = async () => {
        const cancelled = recordingCancelledRef.current;
        const chunks = mediaChunksRef.current;
        const durationMs = Date.now() - recordStartedRef.current;
        const blobType = recorder.mimeType || mimeType || "audio/webm";

        mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        mediaChunksRef.current = [];
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        setRecording(false);
        setRecordSeconds(0);

        if (cancelled || chunks.length === 0) return;
        const blob = new Blob(chunks, { type: blobType });
        if (blob.size > 4 * 1024 * 1024) {
          setStatusNote("That voice note is too long. Keep it under 3 minutes.");
          return;
        }

        let previewUrl = "";
        setUploading(true);
        try {
          previewUrl = URL.createObjectURL(blob);
          const media = await uploadAttachment(blob, "voice", durationMs);
          await sendMessagePayload({
            kind: "voice",
            body: "",
            mediaId: media.id,
            optimisticMedia: { ...media, url: previewUrl },
          });
        } catch (error) {
          setStatusNote(error.message || "The voice note could not be sent.");
        } finally {
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          setUploading(false);
        }
      };

      recordStartedRef.current = Date.now();
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - recordStartedRef.current;
        setRecordSeconds(Math.floor(elapsed / 1000));
        if (elapsed >= 120_000) stopRecording(true);
      }, 250);
    } catch (error) {
      console.error("Microphone access failed.", error);
      setStatusNote("Microphone access was blocked. Allow it in your browser and try again.");
    }
  }

  function stopRecording(send = true) {
    recordingCancelledRef.current = !send;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        setRecording(false);
        setRecordSeconds(0);
      }
      return;
    }
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
    setRecording(false);
    setRecordSeconds(0);
  }

  async function joinGroupRoom(event) {
    event.preventDefault();
    const code = normalizeRoomCode(roomCodeInput);
    if (!code || joiningRoom) return;

    setJoiningRoom(true);
    setStatusNote("");
    try {
      const res = await apiFetch("/api/room-join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusNote(
          data.code === "room_locked"
            ? "This room is locked."
            : data.error || "Could not join that room."
        );
        return;
      }

      if (data.status === "pending") {
        setPendingJoin(data);
        setRoomCodeInput("");
        return;
      }

      enterGroupRoom({
        id: data.roomId,
        name: data.name,
        code: data.code,
        participantCount: data.participantCount,
        isHost: Boolean(data.isHost),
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
    const activeRoomId = getGroupRoomId(room);
    if (!activeRoomId) {
      console.error("Could not enter group room: response is missing a room ID.");
      setPendingJoin(null);
      setStatusNote("Could not open the room. Please enter the room code and try again.");
      return;
    }

    const nextRoomInfo = {
      type: "group",
      name: room.name,
      code: room.code,
      participantCount: room.participantCount,
      isHost: Boolean(room.isHost),
      videoEnabled: Boolean(room.videoEnabled),
      locked: typeof room.locked === "boolean" ? room.locked : null,
      participants: [],
    };
    lastIdRef.current = 0;
    lastRoomEventIdRef.current = 0;
    setMessages([]);
    setRoomEvents([]);
    setJoinRequests([]);
    setPendingJoin(null);
    setRoomManagementNotice("");
    setRoomCodeHidden(false);
    setRoomControlsOpen(false);
    setComposerFocused(false);
    setPendingImage(null);
    setStickerOpen(false);
    setLightbox(null);
    setVideoActive(false);
    setVideoWanted(false);
    setVideoUnread(0);
    setRoomInfo(nextRoomInfo);
    setRoomId(activeRoomId);
    storeChatState("chatting", activeRoomId, nextRoomInfo);
    setPhase("chatting");
  }

  async function cancelJoinRequest() {
    if (!pendingJoin) return;
    try {
      const res = await apiFetch("/api/room-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId: pendingJoin.roomId,
          decision: "cancel",
        }),
      });
      if (!res.ok) throw new Error(`Cancelling join request failed with status ${res.status}.`);
      const data = await res.json();
      if (data.status === "approved") {
        enterGroupRoom(data);
        return;
      }
      setPendingJoin(null);
      setStatusNote(
        data.status === "closed"
          ? "This room is no longer available."
          : data.status === "cancelled"
            ? "Join request cancelled."
            : "Your request is no longer pending."
      );
    } catch (error) {
      console.error("Cancelling join request failed.", error);
      setStatusNote("Could not cancel the join request. Please try again.");
    }
  }

  async function decideJoinRequest(requesterSessionId, decision) {
    if (!roomId || !roomInfo.isHost || decidingJoinRequest) return;
    setDecidingJoinRequest(requesterSessionId);
    setStatusNote("");
    try {
      const res = await apiFetch("/api/room-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId,
          requesterSessionId,
          decision,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Join request decision failed (${res.status}).`);
      setJoinRequests((current) =>
        current.filter((request) => request.sessionId !== requesterSessionId)
      );
    } catch (error) {
      console.error("Join request decision failed.", error);
      setStatusNote(error.message || "Could not update the join request.");
    } finally {
      setDecidingJoinRequest("");
    }
  }

  async function manageGroupRoom(action, participantSessionId = "") {
    if (!roomId || !roomInfo.isHost || managingRoom) return;
    if (
      action === "lock" &&
      !window.confirm(
        "Lock this room? New participants will be blocked and pending requests declined."
      )
    ) {
      return;
    }
    if (
      action === "kick" &&
      !window.confirm(
        `Kick participant ${participantSessionId.slice(0, 8)} from this room?`
      )
    ) {
      return;
    }

    setManagingRoom(action);
    setStatusNote("");
    setRoomManagementNotice("");
    try {
      const res = await apiFetch("/api/room-manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          roomId,
          ...(participantSessionId ? { participantSessionId } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update room settings.");
      if (action === "lock" || action === "unlock") {
        setRoomInfo((current) => ({ ...current, locked: action === "lock" }));
      }
      setRoomManagementNotice(
        action === "lock"
          ? "Room locked."
          : action === "unlock"
            ? "Room unlocked."
            : `Participant ${participantSessionId.slice(0, 8)} was removed.`
      );
      if (action === "lock") setJoinRequests([]);
    } catch (error) {
      setStatusNote(error.message || "Could not update room settings.");
    } finally {
      setManagingRoom("");
    }
  }

  async function controlRoom(action, participantSessionId = "") {
    if (roomInfo.type !== "group" || !roomId || !roomInfo.isHost || managingRoom) {
      return false;
    }
    setManagingRoom(action);
    setStatusNote("");
    try {
      const res = await apiFetch("/api/room-control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          roomId,
          ...(participantSessionId ? { participantSessionId } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update room controls.");

      if (action === "video-on" || action === "video-off") {
        const nextEnabled = action === "video-on";
        roomVideoEnabledRef.current = nextEnabled;
        setRoomInfo((current) => ({ ...current, videoEnabled: nextEnabled }));
        if (nextEnabled) {
          setVideoActive(true);
          setVideoUnread(0);
        } else {
          setVideoActive(false);
          setVideoUnread(0);
        }
        setRoomManagementNotice(
          nextEnabled
            ? "Video is on for this room."
            : "Video is off for everyone in this room."
        );
      } else if (action === "mute-all" || action === "audio-lock") {
        setRoomInfo((current) => ({
          ...current,
          audioLocked: true,
          participants: (current.participants || []).map((participant) =>
            participant.sessionId === sessionId
              ? participant
              : { ...participant, micBlocked: true }
          ),
        }));
        setRoomManagementNotice(
          "Everyone was muted. Only you and co-hosts can turn mics back on."
        );
      } else if (action === "unmute-all" || action === "audio-unlock") {
        setRoomInfo((current) => ({
          ...current,
          audioLocked: false,
          participants: (current.participants || []).map((participant) => ({
            ...participant,
            micBlocked: false,
          })),
        }));
        setRoomManagementNotice("Everyone can use their microphone again.");
      } else if (action === "mute" || action === "unmute") {
        const blocked = action === "mute";
        setRoomInfo((current) => ({
          ...current,
          participants: (current.participants || []).map((participant) =>
            participant.sessionId === participantSessionId
              ? { ...participant, micBlocked: blocked }
              : participant
          ),
        }));
        setRoomManagementNotice(blocked ? "Participant muted." : "Participant unmuted.");
      } else if (action === "camera-off" || action === "camera-on") {
        const blocked = action === "camera-off";
        setRoomInfo((current) => ({
          ...current,
          participants: (current.participants || []).map((participant) =>
            participant.sessionId === participantSessionId
              ? { ...participant, cameraBlocked: blocked }
              : participant
          ),
        }));
        setRoomManagementNotice(
          blocked ? "Participant’s camera turned off." : "Participant’s camera turned on."
        );
      } else if (action === "chat-lock" || action === "chat-unlock") {
        const locked = action === "chat-lock";
        setRoomInfo((current) => ({ ...current, chatLocked: locked }));
        setRoomManagementNotice(locked ? "Chat locked." : "Chat unlocked.");
      } else if (action === "cohost-add" || action === "cohost-remove") {
        setRoomManagementNotice(
          action === "cohost-add" ? "Co-host added." : "Co-host removed."
        );
      } else if (action === "make-host") {
        setRoomManagementNotice("Ownership transferred to that participant.");
      }
      return true;
    } catch (error) {
      console.error("Room control failed.", error);
      setStatusNote(error.message || "Could not update room controls.");
      return false;
    } finally {
      setManagingRoom("");
    }
  }

  async function copyRoomCode() {
    try {
      await navigator.clipboard.writeText(roomInfo.code);
      setStatusNote("");
      setRoomManagementNotice("Room code copied.");
    } catch (error) {
      setStatusNote(`Could not copy the room code: ${error.message}`);
    }
  }

  async function createGroupRoom(event) {
    event.preventDefault();
    const name = roomNameInput.trim();
    if (name.length < 2 || creatingRoom) return;

    setCreatingRoom(true);
    setStatusNote("");
    try {
      const res = await apiFetch("/api/room-create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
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

  const composing = composerFocused && phase === "chatting";
  const isHost = roomInfo.type === "group" && Boolean(roomInfo.isHost);
  const canModerateRoom = isHost;
  const chatLocked =
    phase === "chatting" && Boolean(roomInfo.chatLocked) && !canModerateRoom;
  const micLocked =
    Boolean(roomInfo.myMicBlocked) ||
    (Boolean(roomInfo.audioLocked) && !canModerateRoom);
  const isRandomRoom = roomInfo.type === "random";
  const videoOpen = Boolean(
    videoActive &&
      phase === "chatting" &&
      roomId &&
      (isRandomRoom ? videoActive : Boolean(roomInfo.videoEnabled) || Boolean(roomInfo.isHost))
  );
  const canUseVideo =
    phase === "chatting" &&
    Boolean(roomId) &&
    (isRandomRoom || Boolean(roomInfo.videoEnabled) || Boolean(roomInfo.isHost));
  const chatEntries = [
    ...messages
      .map((message) => ({
        type: "message",
        key: `message-${message.id}`,
        createdAt: Number(message.created_at) || 0,
        message,
      })),
    ...roomEvents.map((event) => ({
      type: "event",
      key: `event-${event.id}`,
      createdAt: Number(event.createdAt) || 0,
      event,
    })),
  ].sort((first, second) => first.createdAt - second.createdAt);

  return (
    <main className={`app-shell${composing ? " app-shell--composing" : ""}`}>
      <header className="topbar">
        <a className="brand" href="/" aria-label="ChatRepos home">
          <img className="brand-mark" src="/favicon.svg?v=asterisk" alt="" />
          <span className="brand-name">ChatRepos</span>
        </a>
        <div className="topbar-actions">
          <nav className="landing-nav" aria-label="Site information">
            <button type="button" onClick={() => setLegalDocument("privacy")}>Privacy</button>
            <button type="button" onClick={() => setLegalDocument("terms")}>Terms</button>
            {phase === "idle" && <a href="#faqs">FAQs</a>}
          </nav>
          <ThemeToggle />
        </div>
      </header>

      <div className={`app-layout app-layout--${phase}`} inert={!ageConfirmed && phase === "idle"}>
        <section
          className={`conversation-panel conversation-panel--${phase}${
            videoOpen ? " is-video-call" : ""
          }`}
        >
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
                    {roomInfo.type === "group" && roomInfo.locked === true && (
                      <strong className="room-locked-label"> · Locked</strong>
                    )}
                    {roomInfo.type === "group" && roomInfo.isHost &&
                      " · You’re host"}
                  </p>
                </div>
                <div className="conversation-actions">
                  {roomInfo.type === "random" && (
                    <Button
                      className="header-action header-action--skip"
                      variant="secondary"
                      onPress={skipConversation}
                    >
                      Skip
                    </Button>
                  )}
                  <Button
                    className="header-action header-action--danger"
                    variant="ghost"
                    onPress={() => leaveRoom("left", "You left the chat.")}
                  >
                    End chat
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="conversation-heading">
                  <h2>
                    {phase === "searching"
                      ? "Connecting to another person"
                      : phase === "left"
                        ? "Conversation ended"
                        : "New conversation"}
                  </h2>
                  <p>
                    {phase === "searching"
                      ? videoWanted
                        ? "Pairing you for a video chat"
                        : "Pairing you with someone new"
                      : phase === "left"
                        ? statusNote || "The other person has left."
                        : "Messages with a stranger"}
                  </p>
                </div>
                {phase === "searching" && (
                  <Button
                    className="header-action header-action--danger"
                    variant="ghost"
                    onPress={() => leaveRoom("idle", "")}
                  >
                    Cancel
                  </Button>
                )}
                {phase === "left" && (
                  <Button
                    className="header-action"
                    variant="secondary"
                    onPress={backToHome}
                  >
                    Back to home
                  </Button>
                )}
              </>
            )}
          </header>

          {videoOpen && (
            <VideoStage
              roomId={roomId}
              sessionId={sessionId}
              roomLabel={
                roomInfo.type === "group" ? roomInfo.name || "Room video" : "Random video chat"
              }
              isGroup={roomInfo.type === "group"}
              canSkip={roomInfo.type === "random"}
              onSkip={skipVideoChat}
              onEnd={endVideoChat}
              onLeave={leaveVideoCall}
              isHost={roomInfo.type === "group" && Boolean(roomInfo.isHost)}
              participants={roomInfo.participants || []}
              micBlocked={micLocked}
              cameraBlocked={Boolean(roomInfo.myCameraBlocked)}
              hostBusy={Boolean(managingRoom)}
              onHostAction={controlRoom}
              unread={videoUnread}
              onOpenChat={openChatFromVideo}
            />
          )}

          <div className="conversation-thread" ref={threadRef}>
          {phase === "idle" && !pendingJoin && (
            <div className="home-view">
              <div className="landing-page">
                <section className="landing-intro">
                  <div className="landing-intro-copy">
                    <h1>
                      Say hello to
                      <br />
                      <span>someone new.</span>
                    </h1>
                    <p className="landing-description">
                      Meet someone new or bring your friends together in a private room.
                    </p>
                    <div className="hero-actions" aria-label="Start, create, or join a conversation">
                      <Button
                        variant="primary"
                        className="hero-action hero-action--primary"
                        onPress={startRandomChat}
                      >
                        Start chatting
                        <ArrowRightIcon size={16} />
                      </Button>
                      <Button
                        variant="secondary"
                        className="hero-action hero-action--video"
                        onPress={startRandomVideoChat}
                      >
                        <VideoIcon size={16} />
                        Video chat
                      </Button>
                      <a
                        className="hero-action hero-action--create"
                        href="#create-room"
                        onClick={(event) => scrollToRoom(event, "create-room")}
                      >
                        Create a room
                      </a>
                      <a
                        className="hero-action hero-action--join"
                        href="#join-room"
                        onClick={(event) => scrollToRoom(event, "join-room")}
                      >
                        Join a room
                      </a>
                    </div>
                    <div className="hero-stats" aria-label="Live site activity">
                      <div>
                        <strong>{activity ? formatCount(activity.onlineVisitors) : "—"}</strong>
                        <span>online</span>
                      </div>
                      <div>
                        <strong>{activity ? formatCount(activity.activeChatters) : "—"}</strong>
                        <span>in chats</span>
                      </div>
                      <div>
                        <strong>{activity ? formatCount(activity.waitingUsers) : "—"}</strong>
                        <span>waiting</span>
                      </div>
                      <div>
                        <strong>{activity ? formatCount(activity.activeRooms) : "—"}</strong>
                        <span>rooms</span>
                      </div>
                    </div>
                  </div>
                </section>
                <div className="hero-marquee" aria-hidden="true">
                  <div className="hero-marquee-track">
                    {[0, 1, 2, 3].map((copy) => (
                      <span className="hero-marquee-set" key={copy}>
                        <span>No sign-up</span>
                        <b>✦</b>
                        <span>Photos</span>
                        <b>✦</b>
                        <span>Voice notes</span>
                        <b>✦</b>
                        <span>Stickers</span>
                        <b>✦</b>
                        <span>Private rooms</span>
                        <b>✦</b>
                        <span>Instant matching</span>
                        <b>✦</b>
                      </span>
                    ))}
                  </div>
                </div>
                <section className="landing-options" aria-label="Choose a conversation">
                  <article className="landing-option landing-option--random">
                    <div className="landing-option-top">
                      <span className="landing-option-index">01</span>
                    </div>
                    <div>
                      <h2>Random conversation</h2>
                      <p>Get paired one-to-one with someone new, instantly.</p>
                    </div>
                    <Button variant="primary" className="home-start-button" onPress={startRandomChat}>
                      Start a conversation
                      <ArrowRightIcon size={18} />
                    </Button>
                  </article>
                  <article
                    className={`landing-option landing-option--group${
                      roomCue === "create-room" ? " is-cued" : ""
                    }`}
                    id="create-room"
                  >
                    <div className="landing-option-top">
                      <span className="landing-option-index">02</span>
                    </div>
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
                  <article
                    className={`landing-option landing-option--join${
                      roomCue === "join-room" ? " is-cued" : ""
                    }`}
                    id="join-room"
                  >
                    <div className="landing-option-top">
                      <span className="landing-option-index">03</span>
                    </div>
                    <div>
                      <h2>Join a group room</h2>
                      <p>Enter the 8-digit code you were given.</p>
                    </div>
                    <RoomJoinForm
                      code={roomCodeInput}
                      onCodeChange={setRoomCodeInput}
                      onSubmit={joinGroupRoom}
                      joining={joiningRoom}
                    />
                  </article>
                </section>
                <section className="feature-strip" aria-label="What you can share">
                  <div>
                    <span className="feature-icon"><ImageIcon size={19} /></span>
                    <div>
                      <strong>Photos with captions</strong>
                      <span>Crisp images automatically optimised for fast delivery.</span>
                    </div>
                  </div>
                  <div>
                    <span className="feature-icon"><MicIcon size={19} /></span>
                    <div>
                      <strong>Voice notes</strong>
                      <span>Tap the mic and speak. Audio is shared only when you send it.</span>
                    </div>
                  </div>
                  <div>
                    <span className="feature-icon"><StickerIcon size={19} /></span>
                    <div>
                      <strong>Stickers</strong>
                      <span>React quickly with a curated sticker tray.</span>
                    </div>
                  </div>
                </section>
                <div className="landing-information">
                  <section
                    className="landing-info-section"
                    id="privacy"
                    aria-labelledby="privacy-title"
                  >
                    <div className="landing-info-heading">
                      <h2 id="privacy-title">Privacy: clear about what stays here.</h2>
                    </div>
                    <p className="privacy-intro">
                      No account is required. A random session ID identifies you across tabs in
                      this browser profile. Your age confirmation is saved in this browser until
                      its site data is cleared. While a conversation is active, room details,
                      participant IDs, connection timestamps, message content, photos, and voice
                      notes are stored in Turso. When it ends, all room-linked records, including
                      media, are deleted from the live database. Provider backups or operational
                      logs may have separate retention.
                    </p>
                    <div className="privacy-facts">
                      <article>
                        <h3>Who sees messages</h3>
                        <p>
                          People in the room can read its messages. The admin dashboard shows
                          connection details, not message content. Site operators with database
                          credentials can access records while the conversation is active.
                        </p>
                      </article>
                      <article>
                        <h3>Random chats</h3>
                        <p>
                          Room and message records are deleted when a participant ends the chat.
                          Closing the last active tab starts the same process after a brief
                          reconnect grace period; if the browser cannot signal closure,
                          inactivity is detected within about 10 seconds. Provider backups or logs may
                          have separate retention.
                        </p>
                      </article>
                      <article>
                        <h3>Group rooms</h3>
                        <p>
                          Messages and room records remain while members are in the room. When the
                          last member leaves, or an admin closes the room, all room-linked records
                          are deleted from the live database.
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
                      <h2 id="faqs-title">Frequently asked questions.</h2>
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
                          receive an 8-digit code to share. New members need the host’s approval.
                          Rooms hold up to 10 active members.
                        </p>
                      </details>
                      <details>
                        <summary>What happens when I leave a group room?</summary>
                        <p>
                          The room stays open while other members remain. When the last member
                          leaves or an admin closes it, all room-linked records are deleted from
                          the live database. If the host leaves first, host controls transfer to
                          the earliest remaining member.
                        </p>
                      </details>
                      <details>
                        <summary>Can I return to my chat after a reload?</summary>
                        <p>
                          Reloading the same browser tab keeps your current chat. A different
                          device or a new tab does not automatically inherit that session.
                        </p>
                      </details>
                      <details>
                        <summary>Can I send photos, voice notes, and stickers?</summary>
                        <p>
                          Yes. Use the photo, mic, and sticker buttons beside the message field.
                          Photos are compressed in your browser before upload, voice notes are
                          capped at three minutes, and media is stored only while the conversation
                          is active.
                        </p>
                      </details>
                      <details>
                        <summary>Can I make a video call?</summary>
                        <p>
                          Yes. In a random chat, use the video button beside the message field to
                          open a split video call; the text thread stays beside it. In a group
                          room, the host starts video from the room controls and members can then
                          join the call. Ending or skipping a random video call never drops you
                          into that room’s text chat.
                        </p>
                      </details>
                      <details>
                        <summary>What does “people online” mean?</summary>
                        <p>
                          It is an approximate count of browser sessions with a visible tab that
                          sent a heartbeat in the last 15 seconds. Closing the last active tab
                          clears its presence immediately; it is not an identity or account count.
                        </p>
                      </details>
                    </div>
                  </section>
                </div>
                {statusNote && <p className="home-notice" role="status">{statusNote}</p>}
              </div>
            </div>
          )}

          {phase === "idle" && pendingJoin && (
            <div className="waiting-view join-pending-view" role="status">
              <div className="search-spinner" aria-hidden="true" />
              <h2>Requesting</h2>
              <p>Requesting to join {pendingJoin.name}.</p>
              {statusNote && <p className="home-notice" role="status">{statusNote}</p>}
              <Button
                className="header-action header-action--danger"
                variant="ghost"
                onPress={cancelJoinRequest}
              >
                Cancel request
              </Button>
            </div>
          )}

          {phase === "searching" && (
            <div className="waiting-view" role="status">
              <div className="search-spinner" aria-hidden="true" />
              <h2>
                {videoWanted ? "Finding someone for video" : "Connecting to another person"}
              </h2>
              <p>
                {videoWanted
                  ? "Your split video call opens as soon as someone is paired."
                  : "Hang tight — we’re pairing you with someone new."}
              </p>
            </div>
          )}

          {phase === "chatting" && (
            <>
              {roomInfo.type === "group" && (
                <section className="room-tools" aria-label="Group room details">
                  <div className="room-code-card">
                    <div className="room-code-stamp">
                      <span>ROOM CODE</span>
                      <strong>
                        {roomCodeHidden
                          ? "•••• ••••"
                          : `${roomInfo.code.slice(0, 4)} ${roomInfo.code.slice(4)}`}
                      </strong>
                    </div>
                    <div className="room-code-actions">
                      <Button variant="secondary" size="sm" onPress={copyRoomCode}>
                        <CopyIcon size={14} />
                        Copy
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onPress={() => setRoomCodeHidden((hidden) => !hidden)}
                      >
                        {roomCodeHidden ? <EyeIcon size={14} /> : <EyeOffIcon size={14} />}
                        {roomCodeHidden ? "Show" : "Hide"}
                      </Button>
                    </div>
                  </div>
                  {canModerateRoom && (
                    <>
                      <button
                        type="button"
                        className="room-controls-toggle"
                        aria-expanded={roomControlsOpen}
                        aria-controls="room-host-controls"
                        onClick={() => setRoomControlsOpen((open) => !open)}
                      >
                        <span>Host controls &amp; participants</span>
                        <span aria-hidden="true">{roomControlsOpen ? "−" : "+"}</span>
                      </button>
                      <div
                        id="room-host-controls"
                        className={`room-controls${roomControlsOpen ? " room-controls--open" : ""}`}
                      >
                        <div className="room-host-controls">
                          <div>
                            <h3>
                              {roomInfo.locked ? <LockIcon size={15} /> : <UnlockIcon size={15} />}
                              Host controls
                            </h3>
                            <p>
                              {roomInfo.locked === null
                                ? "Checking room access…"
                                : roomInfo.locked
                                ? "Locked · New participants cannot join."
                                : "Open · New participants can request to join."}
                            </p>
                          </div>
                          <Button
                            className="room-lock-button"
                            variant={roomInfo.locked ? "primary" : "secondary"}
                            size="sm"
                            isDisabled={Boolean(managingRoom) || roomInfo.locked === null}
                            onPress={() => manageGroupRoom(roomInfo.locked ? "unlock" : "lock")}
                          >
                            {roomInfo.locked === null
                              ? "Checking…"
                              : managingRoom
                              ? "Updating…"
                              : roomInfo.locked
                                ? <><UnlockIcon size={14} /> Unlock room</>
                                : <><LockIcon size={14} /> Lock room</>}
                          </Button>
                        </div>
                        {roomInfo.isHost && (
                          <div className="room-host-controls">
                            <div>
                              <h3>
                                <VideoIcon size={15} />
                                Video call
                              </h3>
                              <p>
                                {roomInfo.videoEnabled
                                  ? videoOpen
                                    ? "On · You are in the video call."
                                    : "On · Members can join the video call."
                                  : "Off · Start a call to turn video on for this room."}
                              </p>
                            </div>
                            <div className="room-lock-buttons">
                              <Button
                                className="room-lock-button"
                                variant={roomInfo.videoEnabled ? "secondary" : "primary"}
                                size="sm"
                                isDisabled={Boolean(managingRoom)}
                                onPress={() => (videoOpen ? leaveVideoCall() : startVideo())}
                              >
                                <VideoIcon size={14} />
                                {videoOpen
                                  ? "Leave call"
                                  : roomInfo.videoEnabled
                                    ? "Join video"
                                    : "Start video"}
                              </Button>
                              {roomInfo.videoEnabled && (
                                <Button
                                  className="room-lock-button"
                                  variant="ghost"
                                  size="sm"
                                  isDisabled={Boolean(managingRoom)}
                                  onPress={() => controlRoom("video-off")}
                                >
                                  Turn off
                                </Button>
                              )}
                            </div>
                          </div>
                        )}
                        <div className="room-host-controls">
                          <div>
                            <h3>
                              <MicIcon size={15} />
                              Audio
                            </h3>
                            <p>
                              {roomInfo.audioLocked
                                ? "Muted · Only you and co-hosts can turn microphones back on."
                                : "Open · Participants can use their microphone."}
                            </p>
                          </div>
                          <Button
                            className="room-lock-button"
                            variant={roomInfo.audioLocked ? "primary" : "secondary"}
                            size="sm"
                            isDisabled={Boolean(managingRoom)}
                            onPress={() =>
                              controlRoom(roomInfo.audioLocked ? "unmute-all" : "mute-all")
                            }
                          >
                            {roomInfo.audioLocked ? "Unmute everyone" : "Mute everyone"}
                          </Button>
                        </div>
                        <div className="room-host-controls">
                          <div>
                            <h3>
                              <ChatBubbleIcon size={15} />
                              Chat lock
                            </h3>
                            <p>
                              {roomInfo.chatLocked
                                ? "Locked · Only you and co-hosts can send messages."
                                : "Open · Everyone can send messages."}
                            </p>
                          </div>
                          <Button
                            className="room-lock-button"
                            variant={roomInfo.chatLocked ? "primary" : "secondary"}
                            size="sm"
                            isDisabled={Boolean(managingRoom)}
                            onPress={() =>
                              controlRoom(roomInfo.chatLocked ? "chat-unlock" : "chat-lock")
                            }
                          >
                            {roomInfo.chatLocked ? "Unlock chat" : "Lock chat"}
                          </Button>
                        </div>
                        <div className="room-roster">
                          <h3>
                            Participants <span>{roomInfo.participantCount || 0}</span>
                          </h3>
                          {roomInfo.participants?.length ? (
                            <ul>
                              {roomInfo.participants.map((participant) => (
                                <li key={participant.sessionId}>
                                  <span className={participant.online ? "participant-dot participant-dot--online" : "participant-dot"} />
                                  <span>
                                    {participant.sessionId === sessionId
                                      ? "You (host)"
                                      : `Member ${participant.id}`}
                                  </span>
                                  <span>{participant.online ? "Online" : "Inactive"}</span>
                                  {participant.micBlocked && (
                                    <span className="participant-flag">Muted</span>
                                  )}
                                  {participant.cameraBlocked && (
                                    <span className="participant-flag">Camera off</span>
                                  )}
                                  {participant.isCohost && (
                                    <span className="participant-flag">Co-host</span>
                                  )}
                                  {roomInfo.isHost && participant.sessionId !== sessionId && (
                                    <>
                                      <Button
                                        className="room-kick-button"
                                        variant="secondary"
                                        size="sm"
                                        isDisabled={Boolean(managingRoom)}
                                        onPress={() =>
                                          controlRoom(
                                            participant.micBlocked ? "unmute" : "mute",
                                            participant.sessionId
                                          )
                                        }
                                      >
                                        {participant.micBlocked ? "Unmute" : "Mute"}
                                      </Button>
                                      <Button
                                        className="room-kick-button"
                                        variant="secondary"
                                        size="sm"
                                        isDisabled={Boolean(managingRoom)}
                                        onPress={() =>
                                          controlRoom(
                                            participant.cameraBlocked ? "camera-on" : "camera-off",
                                            participant.sessionId
                                          )
                                        }
                                      >
                                        {participant.cameraBlocked ? "Camera on" : "Camera off"}
                                      </Button>
                                      <Button
                                        className="room-kick-button"
                                        variant="secondary"
                                        size="sm"
                                        isDisabled={Boolean(managingRoom)}
                                        onPress={() =>
                                          controlRoom(
                                            participant.isCohost ? "cohost-remove" : "cohost-add",
                                            participant.sessionId
                                          )
                                        }
                                      >
                                        {participant.isCohost ? "Remove co-host" : "Co-host"}
                                      </Button>
                                      <Button
                                        className="room-kick-button"
                                        variant="secondary"
                                        size="sm"
                                        isDisabled={Boolean(managingRoom)}
                                        onPress={() =>
                                          controlRoom("make-host", participant.sessionId)
                                        }
                                      >
                                        Make host
                                      </Button>
                                    </>
                                  )}
                                  {participant.sessionId !== sessionId && (
                                    <Button
                                      className="room-kick-button"
                                      variant="danger"
                                      size="sm"
                                      isDisabled={Boolean(managingRoom)}
                                      onPress={() => manageGroupRoom("kick", participant.sessionId)}
                                    >
                                      Kick
                                    </Button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            roomInfo.participantCount <= 1 && (
                              <p>No other participants yet.</p>
                            )
                          )}
                        </div>
                      </div>
                    </>
                  )}
                  {roomManagementNotice && (
                    <p className="room-management-notice" role="status">
                      {roomManagementNotice}
                    </p>
                  )}
                </section>
              )}
              {roomInfo.type === "group" &&
                roomInfo.isHost &&
                joinRequests.length > 0 && (
                  <section className="join-requests" aria-label="Room join requests">
                    <h3>Requests to join</h3>
                    <ul>
                      {joinRequests.map((request) => (
                        <li key={request.sessionId}>
                          <span>
                            Member {String(request.sessionId).slice(0, 6)} wants to join.
                          </span>
                          <div>
                            <Button
                              className="join-request-approve"
                              variant="primary"
                              size="sm"
                              isDisabled={Boolean(decidingJoinRequest)}
                              onPress={() => decideJoinRequest(request.sessionId, "approve")}
                            >
                              <CheckIcon size={14} />
                              Approve
                            </Button>
                            <Button
                              className="join-request-reject"
                              variant="secondary"
                              size="sm"
                              isDisabled={Boolean(decidingJoinRequest)}
                              onPress={() => decideJoinRequest(request.sessionId, "reject")}
                            >
                              <XIcon size={14} />
                              Decline
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              <div className="message-list" role="log" aria-live="polite" aria-label="Chat messages">
                {chatEntries.length === 0 && (
                  <div className="empty-chat">
                    <span className="empty-chat-icon"><ChatBubbleIcon size={22} /></span>
                    <p>No messages yet</p>
                    <span>Say hello, share a photo, or send a voice note.</span>
                  </div>
                )}
                {chatEntries.map((entry) => {
                  if (entry.type === "event") {
                    return (
                      <p className="room-event" key={entry.key}>
                        {formatRoomEvent(entry.event)}
                      </p>
                    );
                  }
                  const { message } = entry;
                  const mine = message.pending || message.sender_id === sessionId;
                  const kind = message.kind || "text";
                  const isImage = kind === "image" && message.media;
                  const isVoice = kind === "voice" && message.media;
                  const isSticker = kind === "sticker";
                  const groupedReactions = MESSAGE_REACTION_OPTIONS.map((emoji) => ({
                    emoji,
                    users: messageReactions.filter(
                      (reaction) =>
                        String(reaction.messageId) === String(message.id) &&
                        reaction.emoji === emoji
                    ),
                  })).filter((entry) => entry.users.length > 0);
                  return (
                    <div
                      className={`message-row${mine ? " message-row--mine" : ""}${isSticker ? " message-row--sticker" : ""}`}
                      key={entry.key}
                    >
                      <span className="message-sender">
                        <span>
                          {mine
                            ? "You"
                            : roomInfo.type === "group"
                              ? `Member ${String(message.sender_id).slice(0, 6)}`
                              : "Stranger"}
                        </span>
                        <time>{message.pending ? "Sending…" : formatClock(message.created_at)}</time>
                      </span>
                      <div className="message-body">
                        {isSticker ? (
                          <StickerMessage emoji={message.body} />
                        ) : (
                          <div
                            className={`message-bubble${isImage ? " message-bubble--image" : ""}${isVoice ? " message-bubble--voice" : ""}`}
                          >
                            {isImage && (
                              <ImageMessage
                                media={message.media}
                                caption={message.body}
                                onOpen={setLightbox}
                              />
                            )}
                            {isVoice && <VoiceMessage media={message.media} />}
                            {!isImage && !isVoice && (
                              <span className="message-text">{message.body}</span>
                            )}
                            {isImage && message.body && (
                              <span className="message-caption">{message.body}</span>
                            )}
                          </div>
                        )}
                        {!message.pending && (
                          <div className="message-tools">
                            <button
                              type="button"
                              className="message-menu-button"
                              aria-label="Message options"
                              aria-haspopup="menu"
                              aria-expanded={messageMenuId === message.id}
                              onClick={(event) => {
                                if (messageMenuId === message.id) {
                                  setMessageMenuId(null);
                                  return;
                                }
                                const rect = event.currentTarget.getBoundingClientRect();
                                const menuWidth = 210;
                                const menuHeight = mine ? 122 : 88;
                                const margin = 8;
                                const gap = 6;
                                let top = rect.top - menuHeight - gap;
                                if (top < margin) top = rect.bottom + gap;
                                const left = Math.max(
                                  margin,
                                  Math.min(
                                    rect.right - menuWidth,
                                    window.innerWidth - menuWidth - margin
                                  )
                                );
                                top = Math.max(
                                  margin,
                                  Math.min(top, window.innerHeight - menuHeight - margin)
                                );
                                setMessageMenuPosition({ top, left });
                                setMessageMenuId(message.id);
                              }}
                            >
                              <MoreIcon size={16} />
                            </button>
                            {messageMenuId === message.id && (
                              <div
                                className="message-menu message-menu--floating"
                                role="menu"
                                style={
                                  messageMenuPosition
                                    ? {
                                        top: `${messageMenuPosition.top}px`,
                                        left: `${messageMenuPosition.left}px`,
                                      }
                                    : undefined
                                }
                              >
                                <span className="message-menu-label">React message</span>
                                <div
                                  className="message-menu-reactions"
                                  role="group"
                                  aria-label="React message"
                                >
                                  {MESSAGE_REACTION_OPTIONS.map((emoji) => (
                                    <button
                                      key={emoji}
                                      type="button"
                                      className="message-menu-emoji"
                                      aria-label={`React with ${emoji}`}
                                      onClick={() => reactToMessage(message.id, emoji)}
                                    >
                                      {emoji}
                                    </button>
                                  ))}
                                </div>
                                {mine && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="message-menu-item"
                                    onClick={() => unsendMessage(message.id)}
                                  >
                                    Unsend message
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      {groupedReactions.length > 0 && (
                        <div className="message-reactions">
                          {groupedReactions.map(({ emoji, users }) => (
                            <button
                              key={emoji}
                              type="button"
                              className={`message-reaction${
                                users.some((user) => user.sessionId === sessionId)
                                  ? " is-mine"
                                  : ""
                              }`}
                              aria-label={`${emoji} reaction, ${users.length}`}
                              onClick={() => reactToMessage(message.id, emoji)}
                            >
                              {emoji} {users.length}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>
              {chatLocked && (
                <div className="chat-lock-bar" role="status">
                  <LockIcon size={16} />
                  The host locked the chat.
                </div>
              )}
              {!chatLocked && (
              <form className="message-form" onSubmit={handleSend}>
                {pendingImage && (
                  <div className="attachment-preview">
                    <img src={pendingImage.previewUrl} alt="Photo ready to send" />
                    <div className="attachment-meta">
                      <strong>Photo ready to send</strong>
                      <span>{Math.max(1, Math.round(pendingImage.size / 1024))} KB</span>
                    </div>
                    <button
                      type="button"
                      className="attachment-remove"
                      onClick={() => setPendingImage(null)}
                      aria-label="Remove photo"
                    >
                      <XIcon size={16} />
                    </button>
                  </div>
                )}
                {recording ? (
                  <div className="recording-bar" role="status">
                    <span className="recording-dot" aria-hidden="true" />
                    <span className="recording-time">{formatDuration(recordSeconds * 1000)}</span>
                    <span className="recording-label">Recording voice note…</span>
                    <div className="recording-actions">
                      <Button variant="ghost" size="sm" onPress={() => stopRecording(false)}>
                        <XIcon size={15} />
                        Cancel
                      </Button>
                      <Button variant="primary" size="sm" onPress={() => stopRecording(true)}>
                        <StopIcon size={13} />
                        Send
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="message-composer">
                    <input
                      ref={imageInputRef}
                      className="visually-hidden"
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                      onChange={handleImageSelected}
                      tabIndex={-1}
                    />
                    <div className="composer-tools">
                      <button
                        type="button"
                        className="composer-icon"
                        onClick={() => imageInputRef.current?.click()}
                        aria-label="Attach a photo"
                        title="Photo"
                        disabled={uploading || sending}
                      >
                        <ImageIcon size={20} />
                      </button>
                      <button
                        type="button"
                        className={`composer-icon${stickerOpen ? " is-active" : ""}`}
                        onClick={() => setStickerOpen((open) => !open)}
                        aria-label="Send a sticker"
                        aria-expanded={stickerOpen}
                        title="Sticker"
                      >
                        <StickerIcon size={20} />
                      </button>
                      <button
                        type="button"
                        className="composer-icon"
                        onClick={startRecording}
                        aria-label="Record a voice note"
                        title="Voice note"
                        disabled={uploading || sending}
                      >
                        <MicIcon size={20} />
                      </button>
                    </div>
                    <Input
                      ref={composerInputRef}
                      aria-label="Your message"
                      className="message-input"
                      maxLength={1000}
                      enterKeyHint="send"
                      autoComplete="off"
                      placeholder={pendingImage ? "Add a caption…" : "Write a message…"}
                      value={draft}
                      onFocus={focusComposer}
                      onBlur={() => setComposerFocused(false)}
                      onChange={(event) => setDraft(event.target.value)}
                    />
                    {canUseVideo && (
                      <button
                        type="button"
                        className={`composer-icon composer-icon--video${
                          videoOpen ? " is-active" : ""
                        }`}
                        onClick={() =>
                          videoOpen
                            ? roomInfo.type === "group"
                              ? leaveVideoCall()
                              : endVideoChat()
                            : startVideo()
                        }
                        aria-label={videoOpen ? (isRandomRoom ? "Switch to chat mode" : "Leave video call") : "Start video call"}
                        aria-pressed={videoOpen}
                        title={
                          videoOpen
                            ? isRandomRoom
                              ? "Switch to chat mode"
                              : "Leave video call"
                            : roomInfo.type === "group" && !roomInfo.videoEnabled
                              ? "Enable video for this room"
                              : "Start video call"
                        }
                        disabled={uploading || sending || Boolean(managingRoom)}
                      >
                        <VideoIcon size={20} />
                        {videoOpen && videoUnread > 0 && (
                          <span className="composer-badge" aria-hidden="true">
                            {videoUnread > 9 ? "9+" : videoUnread}
                          </span>
                        )}
                      </button>
                    )}
                    <Button
                      aria-label="Send message"
                      className="send-button"
                      type="submit"
                      isDisabled={sending || uploading || (!draft.trim() && !pendingImage)}
                    >
                      {uploading ? (
                        <span className="send-spinner" aria-hidden="true" />
                      ) : (
                        <SendIcon size={18} />
                      )}
                    </Button>
                  </div>
                )}
                {stickerOpen && (
                  <StickerPicker
                    onPick={sendSticker}
                    onClose={() => setStickerOpen(false)}
                  />
                )}
                {statusNote && <p className="send-error" role="status">{statusNote}</p>}
              </form>
              )}
            </>
          )}

          {phase === "left" && (
            <div className="waiting-view ended-view">
              <h2>{statusNote || "This conversation has ended."}</h2>
              <p>
                {endedRoomType === "group"
                  ? "If other members remain, the room stays open. When the last member leaves or an admin closes it, all room data is deleted from the live database."
                  : "Room and message data from this conversation has been deleted from the live database."}
              </p>
              <RoomJoinForm
                code={roomCodeInput}
                onCodeChange={setRoomCodeInput}
                onSubmit={joinGroupRoom}
                joining={joiningRoom}
              />
              <Button className="home-start-button" variant="primary" onPress={startRandomChat}>
                Start another conversation
                <ArrowRightIcon size={18} />
              </Button>
            </div>
          )}
          </div>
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
      <MediaLightbox item={lightbox} onClose={() => setLightbox(null)} />
      <LegalDocumentDialog
        document={legalDocument}
        onClose={() => setLegalDocument(null)}
      />
    </main>
  );
}
