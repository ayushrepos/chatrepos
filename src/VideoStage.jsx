import { useEffect, useRef, useState } from "react";
import {
  ChatBubbleIcon,
  CrownIcon,
  MicIcon,
  MicOffIcon,
  SkipIcon,
  VideoIcon,
  VideoOffIcon,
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

function DockButton({ icon, label, badge = 0, active = false, off = false, danger = false, ...props }) {
  return (
    <button
      {...props}
      type="button"
      className={`video-dock-button${active ? " is-active" : ""}${off ? " is-off" : ""}${
        danger ? " video-dock-button--danger" : ""
      }`}
    >
      <span className="video-dock-icon">
        {icon}
        {badge > 0 && (
          <span className="video-dock-badge" aria-hidden="true">
            {badge > 9 ? "9+" : badge}
          </span>
        )}
      </span>
      <span>{label}</span>
    </button>
  );
}

export default function VideoStage({
  roomId,
  sessionId,
  roomLabel,
  isGroup,
  canSkip,
  onSkip,
  onEnd,
  onLeave,
  isHost,
  participants = [],
  micBlocked,
  cameraBlocked,
  hostBusy,
  onHostAction,
  unread = 0,
  onOpenChat,
}) {
  const [status, setStatus] = useState("connecting");
  const [error, setError] = useState("");
  const [peers, setPeers] = useState([]);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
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
  const cameraDisabled = cameraOff || Boolean(cameraBlocked);
  const hostPanelVisible = hostPanelOpen && isHost;

  useEffect(() => {
    callRef.current?.setMicMuted(effectivelyMuted);
  }, [effectivelyMuted]);

  useEffect(() => {
    callRef.current?.setCameraEnabled(!cameraDisabled);
  }, [cameraDisabled]);

  function toggleMic() {
    if (micBlocked) return;
    setMuted((current) => !current);
  }

  function toggleCamera() {
    if (cameraBlocked) return;
    setCameraOff((current) => !current);
  }

  function stopCall() {
    callRef.current?.stop();
    callRef.current = null;
  }

  function leaveCall() {
    stopCall();
    if (isGroup) onLeave?.();
    else onEnd?.();
  }

  function skipCall() {
    stopCall();
    onSkip?.();
  }

  function hostAction(action, participantSessionId) {
    if (hostBusy) return;
    onHostAction?.(action, participantSessionId);
  }

  const statusLabel =
    status === "error"
      ? "Video unavailable"
      : status === "live"
        ? peers.length > 0
          ? `${peers.length} on video`
          : "Waiting for others to join"
        : "Connecting…";

  return (
    <div className="video-stage" role="region" aria-label="Video call">
      <div className="video-stage-head">
        <span className="video-stage-title">
          {roomLabel || "Video call"}
          {isHost && <span className="video-host-badge">Host</span>}
        </span>
        <span className={`video-status video-status--${status}`}>
          <span className="video-status-dot" aria-hidden="true" />
          {statusLabel}
        </span>
      </div>

      {status === "error" && (
        <p className="video-room-note" role="status">
          {error || "The camera could not be started."}
        </p>
      )}
      {micBlocked && (
        <p className="video-room-note video-room-note--info" role="status">
          The host muted your microphone. You’ll hear everyone, but they can’t hear you.
        </p>
      )}
      {cameraBlocked && (
        <p className="video-room-note video-room-note--info" role="status">
          The host turned your camera off. Only the host can turn it back on.
        </p>
      )}

      <div className="video-stage-body">
        {peers.length > 0 ? (
          <div className="video-stage-grid">
            {peers.map((peer) => (
              <RemoteTile key={peer.id} peer={peer} />
            ))}
          </div>
        ) : (
          <div className="video-waiting" role="status">
            <span className="video-waiting-icon">
              <VideoIcon size={22} />
            </span>
            <p>
              {isGroup
                ? "You’re the first one here. Others can join this video call from the room."
                : "Waiting for the other person to turn on their camera."}
            </p>
          </div>
        )}

        <div className={`video-local${peers.length === 0 ? " is-solo" : ""}`}>
          <video ref={localVideoRef} autoPlay playsInline muted />
          {cameraDisabled && (
            <div className="video-local-off">
              <VideoOffIcon size={18} />
              Camera off
            </div>
          )}
          <span className="video-local-label">You</span>
        </div>

        {unread > 0 && onOpenChat && (
          <button type="button" className="video-unread-pill" onClick={onOpenChat}>
            <ChatBubbleIcon size={16} />
            {unread === 1 ? "1 new message" : `${unread > 9 ? "9+" : unread} new messages`}
          </button>
        )}
      </div>

      <div className="video-controls">
        {canSkip && (
          <DockButton icon={<SkipIcon size={19} />} label="Skip" onClick={skipCall} />
        )}
        <DockButton
          icon={<ChatBubbleIcon size={19} />}
          label="Chat"
          badge={unread}
          active={unread === 0}
          onClick={onOpenChat}
        />
        <DockButton
          icon={effectivelyMuted ? <MicOffIcon size={19} /> : <MicIcon size={19} />}
          label={micBlocked ? "Muted" : effectivelyMuted ? "Unmute" : "Mute"}
          off={effectivelyMuted}
          aria-pressed={effectivelyMuted}
          aria-disabled={Boolean(micBlocked)}
          title={micBlocked ? "Muted by the host" : "Toggle microphone"}
          onClick={toggleMic}
        />
        <DockButton
          icon={cameraDisabled ? <VideoOffIcon size={19} /> : <VideoIcon size={19} />}
          label={cameraBlocked ? "Camera off" : cameraDisabled ? "Camera on" : "Camera off"}
          off={cameraDisabled}
          aria-pressed={cameraDisabled}
          aria-disabled={Boolean(cameraBlocked)}
          title={cameraBlocked ? "Turned off by the host" : "Toggle camera"}
          onClick={toggleCamera}
        />
        {isHost && (
          <DockButton
            icon={<CrownIcon size={19} />}
            label="Host"
            active={hostPanelVisible}
            aria-expanded={hostPanelVisible}
            onClick={() => setHostPanelOpen((open) => !open)}
          />
        )}
        <DockButton
          icon={<XIcon size={19} />}
          label={isGroup ? "Leave" : "End"}
          danger
          onClick={leaveCall}
        />
      </div>

      {hostPanelVisible && (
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
            <button type="button" disabled={hostBusy} onClick={() => hostAction("unmute-all")}>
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
                  {participant.micBlocked && <em>Muted</em>}
                  {participant.cameraBlocked && <em>Camera off</em>}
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
    </div>
  );
}
