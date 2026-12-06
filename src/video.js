const SIGNAL_INTERVAL_MS = 900;
const RTC_CONFIG = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:global.stun.twilio.com:3478" },
  ],
};

const MEDIA_CONSTRAINTS = {
  video: {
    width: { ideal: 1280, max: 1920 },
    height: { ideal: 720, max: 1080 },
    frameRate: { ideal: 30, max: 30 },
    facingMode: "user",
  },
  audio: {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  },
};

/**
 * Room-scoped mesh video call. Signalling rides on /api/video-signal, which
 * stores short-lived messages per room, so the call works on the same polling
 * transport as the chat itself.
 */
export function createVideoCall({ roomId, sessionId, onState, onPeers, onError }) {
  let localStream = null;
  let running = false;
  let pollTimer = null;
  let afterId = 0;
  let micMuted = false;
  let cameraEnabled = true;
  const peers = new Map();

  function emitPeers() {
    onPeers?.(
      [...peers.values()].map((peer) => ({
        id: peer.id,
        stream: peer.stream,
        connected: peer.pc.connectionState === "connected",
      }))
    );
  }

  async function send(kind, to, payload) {
    try {
      await fetch("/api/video-signal", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId, to: to || null, kind, payload: payload ?? null }),
      });
    } catch {
      /* signalling is best-effort; the poll loop retries on the next tick */
    }
  }

  function removePeer(id) {
    const peer = peers.get(id);
    if (!peer) return;
    peers.delete(id);
    try {
      peer.pc.close();
    } catch {
      /* already closed */
    }
    emitPeers();
  }

  function ensurePeer(id) {
    const existing = peers.get(id);
    if (existing) return existing;

    const pc = new RTCPeerConnection(RTC_CONFIG);
    const peer = { id, pc, stream: new MediaStream(), pendingIce: [], remoteReady: false };
    peers.set(id, peer);

    if (localStream) {
      for (const track of localStream.getTracks()) pc.addTrack(track, localStream);
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) send("ice", id, JSON.stringify(event.candidate.toJSON()));
    };
    pc.ontrack = (event) => {
      peer.stream.addTrack(event.track);
      emitPeers();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        removePeer(id);
      } else {
        emitPeers();
      }
    };

    emitPeers();
    return peer;
  }

  async function flushIce(peer) {
    peer.remoteReady = true;
    for (const candidate of peer.pendingIce.splice(0)) {
      try {
        await peer.pc.addIceCandidate(candidate);
      } catch {
        /* a stale candidate is harmless */
      }
    }
  }

  async function makeOffer(id) {
    const peer = ensurePeer(id);
    try {
      const offer = await peer.pc.createOffer();
      await peer.pc.setLocalDescription(offer);
      await send("offer", id, JSON.stringify(offer));
    } catch {
      removePeer(id);
    }
  }

  async function handleSignal(signal) {
    const from = signal.from;
    if (!from || from === sessionId) return;

    if (signal.kind === "hello") {
      if (running) await makeOffer(from);
      return;
    }

    if (signal.kind === "hangup") {
      removePeer(from);
      return;
    }

    if (signal.kind === "offer") {
      const peer = ensurePeer(from);
      try {
        // Both sides may offer at the same moment. The peer with the larger id
        // keeps its own offer; the smaller one rolls back and answers instead,
        // so a pair never ends up with two competing descriptions.
        if (peer.pc.signalingState === "have-local-offer") {
          if (sessionId > from) return;
          await peer.pc.setLocalDescription({ type: "rollback" });
        }
        await peer.pc.setRemoteDescription(JSON.parse(signal.payload));
        await flushIce(peer);
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        await send("answer", from, JSON.stringify(answer));
      } catch {
        removePeer(from);
      }
      return;
    }

    if (signal.kind === "answer") {
      const peer = peers.get(from);
      if (!peer) return;
      try {
        await peer.pc.setRemoteDescription(JSON.parse(signal.payload));
        await flushIce(peer);
      } catch {
        removePeer(from);
      }
      return;
    }

    if (signal.kind === "ice") {
      const peer = ensurePeer(from);
      const candidate = JSON.parse(signal.payload);
      if (peer.remoteReady) {
        try {
          await peer.pc.addIceCandidate(candidate);
        } catch {
          /* ignore */
        }
      } else {
        peer.pendingIce.push(candidate);
      }
    }
  }

  async function poll() {
    if (!running) return;
    try {
      const response = await fetch(
        `/api/video-signal?roomId=${encodeURIComponent(roomId)}&after=${afterId}`,
        { credentials: "same-origin" }
      );
      if (
        response.status === 401 ||
        response.status === 403 ||
        response.status === 404 ||
        response.status === 409
      ) {
        const data = await response.json().catch(() => null);
        stop(false);
        onError?.(data?.error || "The video call ended.");
        return;
      }
      if (response.ok) {
        const data = await response.json();
        for (const signal of data.signals || []) {
          afterId = Math.max(afterId, Number(signal.id) || 0);
          await handleSignal(signal);
        }
      }
    } catch {
      /* keep polling through transient network errors */
    }
    if (running) pollTimer = window.setTimeout(poll, SIGNAL_INTERVAL_MS);
  }

  async function start() {
    if (running) return localStream;
    onState?.("connecting");

    if (!navigator.mediaDevices?.getUserMedia) {
      onState?.("error");
      onError?.("This browser cannot share a camera or microphone.");
      return null;
    }

    try {
      localStream = await navigator.mediaDevices.getUserMedia(MEDIA_CONSTRAINTS);
    } catch (error) {
      onState?.("error");
      onError?.(
        error?.name === "NotAllowedError"
          ? "Camera and microphone access was blocked. Allow it to start the video call."
          : "No camera or microphone was found."
      );
      return null;
    }

    localStream.getAudioTracks().forEach((track) => {
      track.enabled = !micMuted;
    });
    localStream.getVideoTracks().forEach((track) => {
      track.enabled = cameraEnabled;
    });

    running = true;
    onState?.("live");
    // Start from the newest signal in the room. A call that was stopped and
    // restarted (host turned room video off and back on) would otherwise
    // replay the previous call's offers and hangups, clobbering the new peer
    // connections and leaving the other person's video blank.
    try {
      const cursorResponse = await fetch(
        `/api/video-signal?roomId=${encodeURIComponent(roomId)}&cursor=1`,
        { credentials: "same-origin" }
      );
      if (cursorResponse.ok) {
        const cursorData = await cursorResponse.json();
        afterId = Number(cursorData.cursor) || 0;
      }
    } catch {
      /* fall back to reading from the start if the cursor read fails */
    }
    await send("hello", null, null);
    poll();
    return localStream;
  }

  function stop(notify = true) {
    if (notify && running) send("hangup", null, null);
    running = false;
    if (pollTimer) window.clearTimeout(pollTimer);
    pollTimer = null;
    for (const id of [...peers.keys()]) removePeer(id);
    if (localStream) {
      for (const track of localStream.getTracks()) track.stop();
      localStream = null;
    }
  }

  function setMicMuted(nextMuted) {
    micMuted = Boolean(nextMuted);
    if (localStream) {
      localStream.getAudioTracks().forEach((track) => {
        track.enabled = !micMuted;
      });
    }
    return micMuted;
  }

  function setCameraEnabled(nextEnabled) {
    cameraEnabled = Boolean(nextEnabled);
    if (localStream) {
      localStream.getVideoTracks().forEach((track) => {
        track.enabled = cameraEnabled;
      });
    }
    return cameraEnabled;
  }

  return {
    start,
    stop,
    setMicMuted,
    setCameraEnabled,
    getLocalStream: () => localStream,
    isMuted: () => micMuted,
  };
}
