import { useEffect, useRef, useState } from "react";
import { MicIcon, MicOffIcon, VideoIcon, XIcon } from "./icons.jsx";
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

export default function VideoStage({ roomId, sessionId, onClose }) {
  const [status, setStatus] = useState("connecting");
  const [error, setError] = useState("");
  const [peers, setPeers] = useState([]);
  const [muted, setMuted] = useState(false);
  const localVideoRef = useRef(null);
  const callRef = useRef(null);

  useEffect(() => {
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

  function toggleMic() {
    const next = !muted;
    setMuted(next);
    callRef.current?.setMicMuted(next);
  }

  function endCall() {
    callRef.current?.stop();
    callRef.current = null;
    onClose?.();
  }

  return (
    <section className="video-stage" aria-label="Video call">
      <div className="video-stage-head">
        <span className={`video-status video-status--${status}`}>
          <span className="video-status-dot" aria-hidden="true" />
          {status === "live"
            ? peers.length > 0
              ? `${peers.length} on video`
              : "Waiting for others to join"
            : status === "error"
              ? "Video unavailable"
              : "Connecting…"}
        </span>
        <span className="video-quality">HD · 720p</span>
      </div>

      <div className="video-stage-grid">
        {peers.map((peer) => (
          <RemoteTile key={peer.id} peer={peer} />
        ))}
        {peers.length === 0 && (
          <div className="video-waiting">
            <span className="video-waiting-icon" aria-hidden="true">
              <VideoIcon size={22} />
            </span>
            <p>
              {status === "error"
                ? error || "The camera could not be started."
                : "You are on video. Anyone who joins this room appears here."}
            </p>
          </div>
        )}
      </div>

      <div className="video-local" aria-hidden="true">
        <video ref={localVideoRef} autoPlay playsInline muted />
      </div>

      <div className="video-controls">
        <button
          type="button"
          className={`video-button${muted ? " is-off" : ""}`}
          onClick={toggleMic}
          aria-pressed={muted}
          title={muted ? "Unmute microphone" : "Mute microphone"}
        >
          {muted ? <MicOffIcon size={18} /> : <MicIcon size={18} />}
          {muted ? "Unmute" : "Mute"}
        </button>
        <button type="button" className="video-button video-button--danger" onClick={endCall}>
          <XIcon size={18} />
          End video
        </button>
      </div>
    </section>
  );
}
