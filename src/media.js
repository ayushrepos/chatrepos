const MAX_IMAGE_EDGE = 1600;
const MAX_SOURCE_BYTES = 12 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export const STICKERS = [
  { emoji: "😂", label: "Laughing" },
  { emoji: "😍", label: "Love it" },
  { emoji: "🥳", label: "Celebrate" },
  { emoji: "😎", label: "Cool" },
  { emoji: "🤔", label: "Thinking" },
  { emoji: "😴", label: "Sleepy" },
  { emoji: "😭", label: "Crying" },
  { emoji: "😤", label: "Determined" },
  { emoji: "🤯", label: "Mind blown" },
  { emoji: "🫶", label: "Heart hands" },
  { emoji: "👍", label: "Thumbs up" },
  { emoji: "👏", label: "Applause" },
  { emoji: "🙌", label: "Raised hands" },
  { emoji: "🔥", label: "Fire" },
  { emoji: "✨", label: "Sparkles" },
  { emoji: "💯", label: "One hundred" },
  { emoji: "🎉", label: "Party" },
  { emoji: "☕", label: "Coffee" },
  { emoji: "🍕", label: "Pizza" },
  { emoji: "🌙", label: "Night" },
  { emoji: "⚡", label: "Energy" },
  { emoji: "🫡", label: "Salute" },
  { emoji: "🤝", label: "Deal" },
  { emoji: "💙", label: "Blue heart" },
];

export function formatDuration(milliseconds) {
  const totalSeconds = Math.max(0, Math.round((Number(milliseconds) || 0) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatClock(value) {
  const timestamp = Number(value);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
  return new Date(timestamp).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatCount(value) {
  const number = Number(value) || 0;
  if (number < 1000) return String(number);
  return new Intl.NumberFormat([], {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(number);
}

function loadBitmap(file) {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(file).then((bitmap) => ({
      width: bitmap.width,
      height: bitmap.height,
      draw: (context, width, height) => context.drawImage(bitmap, 0, 0, width, height),
      close: () => bitmap.close?.(),
    }));
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      resolve({
        width: image.naturalWidth,
        height: image.naturalHeight,
        draw: (context, width, height) => context.drawImage(image, 0, 0, width, height),
        close: () => URL.revokeObjectURL(url),
      });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That image could not be read."));
    };
    image.src = url;
  });
}

export async function prepareImage(file) {
  if (!(file instanceof File) || !file.type.startsWith("image/")) {
    throw new Error("Choose an image file.");
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error("That image is larger than 12 MB. Choose a smaller one.");
  }

  if (file.type === "image/gif") {
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new Error("GIFs must be smaller than 4 MB.");
    }
    return file;
  }

  const bitmap = await loadBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("Your browser could not prepare that image.");
  }

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  bitmap.draw(context, width, height);
  bitmap.close();

  const toBlob = (type, quality) =>
    new Promise((resolve) => canvas.toBlob(resolve, type, quality));

  let blob = await toBlob("image/webp", 0.86);
  if (!blob) blob = await toBlob("image/jpeg", 0.86);
  if (!blob) throw new Error("Your browser could not compress that image.");
  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error("That image is still larger than 4 MB after compression.");
  }

  const extension = blob.type === "image/jpeg" ? "jpg" : "webp";
  return new File([blob], `photo-${Date.now()}.${extension}`, { type: blob.type });
}

export function recorderMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}
