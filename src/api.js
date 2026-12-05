export const PREVIEW_API_MESSAGE =
  "The chat API is unavailable in this preview. Start the full app with npm run dev.";

export async function readJson(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
