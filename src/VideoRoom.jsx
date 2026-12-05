import { useEffect, useRef, useState } from "react";
import {
  ChatBubbleIcon,
  CrownIcon,
  MicIcon,
  MicOffIcon,
  SkipIcon,
  VideoIcon,
  XIcon,
} from "./icons.jsx";
import { createVideoCall } from "./video.js";

function RemoteTile({ peer }) {
  const videoRef = useRef(null);

  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    element.srcObject = peer.stream;
    return () => {
      element.srcObject = null;
    };
  }, [peer.stream]);

  return (
    <div className="video-tile">
      <video ref={videoRef} autoPlay playsInline />
    </div>
  );
}

export default function VideoRoom({
  roomId,
  sessionId,
  roomLabel,
  chatOpen,
  unread = 0,
  onToggleChat,
  onEnd,
  onCancel,
  onSkip,
  canSkip,
  isHost,
  participants = [],
  micBlocked,
  cameraBlocked,
  onHostAction,
  hostBusy,
  ended,
  onRestart,
  onExit,
  isGroup,
}) {
  const [status, setStatus] = useState("connecting");
  const [error, setError] = useState("");
  const [peers, setPeers] = useState([]);
  const [muted, setMuted] = useState(false);
  const [hostPanelOpen, setHostPanelOpen] = useState(false);
  const localVideoRef = useRef(null);
  const callRef = useRef(null);

  useEffect(() => {
    if (!roomId) return undefined;

    const call = createVideoCall({
      roomId,
      sessionId,
      onState: setStatus,
      onPeers: setPeers,
      onError: (message) => {
        setError(message);
        setStatus("error");
      },
    });
    callRef.current = call;

    let cancelled = false;
    call.start().then((stream) => {
      if (cancelled || !stream || !localVideoRef.current) return;
      localVideoRef.current.srcObject = stream;
    });

    return () => {
      cancelled = true;
      call.stop();
      callRef.current = null;
    };
  }, [roomId, sessionId]);

  const effectivelyMuted = muted || Boolean(micBlocked);

  useEffect(() => {
    callRef.current?.setMicMuted(effectivelyMuted);
  }, [effectivelyMuted]);

  useEffect(() => {
    callRef.current?.setCameraEnabled(!cameraBlocked);
  }, [cameraBlocked]);

  function toggleMic() {
    if (micBlocked) return;
    setMuted((current) => !current);
  }

  function stopAndEnd() {
    callRef.current?.stop();
    callRef.current = null;
    onEnd?.();
  }

  function hostAction(action, participantSessionId) {
    if (hostBusy) return;
    onHostAction?.(action, participantSessionId);
  }

  if (ended) {
    return (
      <div
        className="video-room video-room--ended"
        role="dialog"
        aria-modal="true"
        aria-label="Meeting ended"
      >
        <div className="video-ended-card">
          <span className="video-ended-icon">
            <VideoIcon size={26} />
          </span>
          <h2>Meeting ended</h2>
          <p>Your video meeting has ended.</p>
          <div className="video-ended-actions">
            <button type="button" className="video-ended-primary" onClick={onRestart}>
              New video chat
            </button>
            <button type="button" onClick={onExit}>
              {isGroup ? "Back to room" : "Back to home"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const statusLabel = !roomId
    ? "Connecting…"
    : status === "error"
      ? "Video unavailable"
      : status === "live"
        ? peers.length > 0
          ? `${peers.length} on video`
          : "Waiting for others to join"
        : "Connecting…";

  return (
    <div className="video-room" role="dialog" aria-modal="true" aria-label="Video call">
      <div className="video-room-head">
        <span className="video-room-title">
          {roomId ? roomLabel || "Video call" : "Video chat"}
          {isHost && <span className="video-host-badge">Host</span>}
        </span>
        <span className={`video-status video-status--${roomId ? status : "connecting"}`}>
          <span className="video-status-dot" aria-hidden="true" />
          {statusLabel}
        </span>
      </div>

      {roomId && status === "error" && (
        <p className="video-room-note" role="status">
          {error || "The camera could not be started."}
        </p>
      )}
      {roomId && micBlocked && (
        <p className="video-room-note video-room-note--info" role="status">
          The host muted your microphone. You’ll hear everyone, but they can’t hear you.
        </p>
      )}
      {roomId && cameraBlocked && (
        <p className="video-room-note video-room-note--info" role="status">
          The host turned your camera off. Only the host can turn it back on.
        </p>
      )}

      {roomId ? (
        <>
          <div className="video-room-stage">
            {peers.map((peer) => (
              <RemoteTile key={peer.id} peer={peer} />
            ))}
          </div>

          <div className={`video-room-self${peers.length === 0 ? " is-solo" : ""}`}>
            <video ref={localVideoRef} autoPlay playsInline muted />
            {cameraBlocked && (
              <div className="video-room-camera-off">
                <VideoIcon size={18} />
                Camera off
              </div>
            )}
          </div>

          {hostPanelOpen && isHost && (
            <div className="video-host-panel" aria-label="Host video controls">
              <div className="video-host-panel-head">
                <strong>Host controls</strong>
                <button
                  type="button"
                  className="video-host-close"
                  onClick={() => setHostPanelOpen(false)}
                  aria-label="Close host controls"
                >
                  <XIcon size={16} />
                </button>
              </div>
              <div className="video-host-actions">
                <button type="button" disabled={hostBusy} onClick={() => hostAction("mute-all")}>
                  Mute everyone
                </button>
                <button
                  type="button"
                  disabled={hostBusy}
                  onClick={() => hostAction("unmute-all")}
                >
                  Unmute everyone
                </button>
                <button
                  type="button"
                  className="is-danger"
                  disabled={hostBusy}
                  onClick={() => hostAction("video-off")}
                >
                  Turn off video for room
                </button>
              </div>
              <ul className="video-host-list">
                {participants.map((participant) => (
                  <li key={participant.sessionId}>
                    <span className="video-host-member">
                      {participant.sessionId === sessionId
                        ? "You (host)"
                        : `Member ${participant.id}`}
                    </span>
                    {participant.sessionId !== sessionId && (
                      <span className="video-host-member-actions">
                        <button
                          type="button"
                          disabled={hostBusy}
                          onClick={() =>
                            hostAction(
                              participant.micBlocked ? "unmute" : "mute",
                              participant.sessionId
                            )
                          }
                        >
                          {participant.micBlocked ? "Unmute" : "Mute"}
                        </button>
                        <button
                          type="button"
                          disabled={hostBusy}
                          onClick={() =>
                            hostAction(
                              participant.cameraBlocked ? "camera-on" : "camera-off",
                              participant.sessionId
                            )
                          }
                        >
                          {participant.cameraBlocked ? "Camera on" : "Camera off"}
                        </button>
                      </span>
                    )}
                    {participant.sessionId === sessionId && (
                      <span className="video-host-member-note">Room owner</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <div className="video-connecting" role="status">
          <div className="video-connecting-spinner" aria-hidden="true" />
          <h2>Connecting to another person</h2>
          <p>Hang tight — we’re pairing you with someone new.</p>
        </div>
      )}

      <div className="video-room-dock">
        {roomId ? (
          <>
            {canSkip && (
              <button type="button" className="video-dock-button" onClick={onSkip}>
                <span className="video-dock-icon">
                  <SkipIcon size={20} />
                </span>
                Skip
              </button>
            )}
            <button
              type="button"
              className={`video-dock-button${chatOpen ? " is-active" : ""}`}
              onClick={onToggleChat}
              aria-pressed={chatOpen}
            >
              <span className="video-dock-icon">
                <ChatBubbleIcon size={20} />
                {unread > 0 && (
                  <span className="video-dock-badge" aria-hidden="true">
                    {unread > 9 ? "9+" : unread}
                  </span>
                )}
              </span>
              Chat
            </button>
            <button
              type="button"
              className={`video-dock-button${effectivelyMuted ? " is-off" : ""}`}
              onClick={toggleMic}
              aria-pressed={effectivelyMuted}
              aria-disabled={Boolean(micBlocked)}
              title={
                micBlocked
                  ? "Muted by the host"
                  : effectivelyMuted
                    ? "Unmute microphone"
                    : "Mute microphone"
              }
            >
              <span className="video-dock-icon">
                {effectivelyMuted ? <MicOffIcon size={20} /> : <MicIcon size={20} />}
              </span>
              {micBlocked ? "Muted" : effectivelyMuted ? "Unmute" : "Mute"}
            </button>
            {isHost && (
              <button
                type="button"
                className={`video-dock-button${hostPanelOpen ? " is-active" : ""}`}
                onClick={() => setHostPanelOpen((open) => !open)}
                aria-expanded={hostPanelOpen}
              >
                <span className="video-dock-icon">
                  <CrownIcon size={20} />
                </span>
                Host
              </button>
            )}
            <button
              type="button"
              className="video-dock-button video-dock-button--danger"
              onClick={stopAndEnd}
            >
              <span className="video-dock-icon">
                <XIcon size={20} />
              </span>
              End
            </button>
          </>
        ) : (
          <button
            type="button"
            className="video-dock-button video-dock-button--danger"
            onClick={onCancel}
          >
            <span className="video-dock-icon">
              <XIcon size={20} />
            </span>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
