/* eslint-disable react-refresh/only-export-components */
import { useEffect, useRef, useState } from "react";
import { PauseIcon, PlayIcon, XIcon } from "./icons.jsx";
import { STICKERS, formatDuration } from "./media.js";

export function mediaUrl(media) {
  return `/api/media?id=${encodeURIComponent(media.id)}`;
}

export function ImageMessage({ media, caption, onOpen }) {
  const src = media?.url || mediaUrl(media);
  return (
    <button
      type="button"
      className="image-message"
      onClick={() => onOpen?.({ src, caption })}
      aria-label={caption ? `Open photo: ${caption}` : "Open shared photo"}
    >
      <img src={src} alt={caption || "Shared photo"} loading="lazy" decoding="async" />
    </button>
  );
}

export function VoiceMessage({ media }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentMs, setCurrentMs] = useState(0);
  const src = media?.url || mediaUrl(media);
  const totalMs = Number(media?.durationMs) || 0;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;

    const update = () => {
      const duration = Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration * 1000
        : totalMs;
      const current = Number.isFinite(audio.currentTime) ? audio.currentTime * 1000 : 0;
      setCurrentMs(current);
      setProgress(duration > 0 ? Math.min(100, (current / duration) * 100) : 0);
    };
    const onEnded = () => {
      setPlaying(false);
      setProgress(0);
      setCurrentMs(0);
    };
    const onPause = () => setPlaying(false);
    const onPlay = () => setPlaying(true);

    audio.addEventListener("timeupdate", update);
    audio.addEventListener("loadedmetadata", update);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("play", onPlay);
    return () => {
      audio.removeEventListener("timeupdate", update);
      audio.removeEventListener("loadedmetadata", update);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("play", onPlay);
    };
  }, [totalMs]);

  async function togglePlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      try {
        await audio.play();
      } catch {
        setPlaying(false);
      }
    } else {
      audio.pause();
    }
  }

  return (
    <div className="voice-message">
      <audio ref={audioRef} src={src} preload="metadata" />
      <button
        type="button"
        className="voice-play"
        onClick={togglePlayback}
        aria-label={playing ? "Pause voice note" : "Play voice note"}
      >
        {playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
      </button>
      <span className="voice-track" aria-hidden="true">
        <span style={{ width: `${progress}%` }} />
        {Array.from({ length: 18 }, (_, index) => (
          <i
            key={index}
            style={{
              height: `${28 + ((index * 37) % 62)}%`,
              opacity: progress >= ((index + 1) / 18) * 100 ? 1 : 0.45,
            }}
          />
        ))}
      </span>
      <span className="voice-time">
        {playing || currentMs > 0
          ? formatDuration(currentMs)
          : formatDuration(totalMs)}
      </span>
    </div>
  );
}

export function StickerMessage({ emoji }) {
  return (
    <span className="sticker-message" role="img" aria-label={emoji}>
      {emoji}
    </span>
  );
}

export function StickerPicker({ onPick, onClose }) {
  const panelRef = useRef(null);

  useEffect(() => {
    const handlePointer = (event) => {
      if (panelRef.current && !panelRef.current.contains(event.target)) onClose();
    };
    const handleKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  return (
    <div className="sticker-picker" ref={panelRef} role="dialog" aria-label="Choose a sticker">
      <div className="sticker-picker-header">
        <span>Stickers</span>
        <button type="button" className="sticker-close" onClick={onClose} aria-label="Close stickers">
          <XIcon size={16} />
        </button>
      </div>
      <div className="sticker-grid">
        {STICKERS.map((sticker) => (
          <button
            type="button"
            key={sticker.emoji}
            className="sticker-option"
            title={sticker.label}
            aria-label={sticker.label}
            onClick={() => onPick(sticker)}
          >
            {sticker.emoji}
          </button>
        ))}
      </div>
    </div>
  );
}

export function MediaLightbox({ item, onClose }) {
  useEffect(() => {
    const handleKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  if (!item) return null;

  return (
    <div className="media-lightbox" role="dialog" aria-modal="true" onClick={onClose}>
      <figure onClick={(event) => event.stopPropagation()}>
        <img src={item.src} alt={item.caption || "Shared photo"} />
        {item.caption && <figcaption>{item.caption}</figcaption>}
      </figure>
      <button type="button" className="lightbox-close" onClick={onClose} aria-label="Close photo">
        <XIcon size={22} />
      </button>
    </div>
  );
}
