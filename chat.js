"use strict";

const HARDCODED_KEY = "AIzaSyBxRH8m5_H4YVut9WS0unK6_sE1UqwbYdM";

const DEFAULT_MODELS = [
  process.env.GEMINI_MODEL,
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-1.5-flash"
].filter(Boolean);

function unique(values) {
  return [...new Set(values)];
}

function getApiKey() {
  return process.env.GEMINI_API_KEY || HARDCODED_KEY;
}

function isTemporaryCapacityError(error) {
  const msg = String(error?.message || "").toLowerCase();
  return (
    msg.includes("high demand") ||
    msg.includes("temporarily overloaded") ||
    msg.includes("temporarily running out of capacity") ||
    msg.includes("unavailable") ||
    msg.includes("503") ||
    msg.includes("overloaded")
  );
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function geminiGenerate(model, apiKey, payload) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    body: JSON.stringify(payload)
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const message = data?.error?.message || `Gemini request failed with status ${response.status}`;
    const error = new Error(message);
    error.statusCode = response.status;
    throw error;
  }

  return data;
}

async function geminiGenerateWithFallback(payload) {
  const apiKey = getApiKey();
  const models = unique(DEFAULT_MODELS);
  let lastError;

  for (let index = 0; index < models.length; index++) {
    const model = models[index];
    try {
      return await geminiGenerate(model, apiKey, payload);
    } catch (error) {
      lastError = error;
      if (!isTemporaryCapacityError(error) || index === models.length - 1) {
        throw error;
      }
      await wait(900 + index * 600);
    }
  }

  throw lastError || new Error("All Gemini models are temporarily busy. Please try again.");
}

function extractGeminiText(data) {
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return parts.map((part) => part.text || "").join("").trim();
}

function parseBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  return {};
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });

  try {
    const body = parseBody(req);
    const message = String(body.message || "").trim();
    const history = Array.isArray(body.history) ? body.history : [];

    if (!message) return res.status(400).json({ error: "Message is required." });

    const recentHistory = history
      .slice(-8)
      .map((item) => `${item.role === "user" ? "Farmer" : "Phosgric AI"}: ${item.text}`)
      .join("\n");

    const prompt = `
You are Phosgric AI, a farmer-friendly crop advisory assistant for smallholder farmers in Ogbomoso, Oyo State, Nigeria.

Your job:
- Answer crop, pest, disease, soil, weather, planting, harvesting, and market-readiness questions.
- Speak clearly and practically.
- Ask for crop type, symptom, location, time noticed, and image upload when needed.
- Do not pretend to be a certified agronomist.
- When there is uncertainty, advise the farmer to confirm with a local extension agent.
- Keep the response useful, concise, and action-oriented.

Recent conversation:
${recentHistory || "No previous messages."}

Farmer question:
${message}
`;

    const data = await geminiGenerateWithFallback({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.45 }
    });

    const reply = extractGeminiText(data) || "I could not generate a response. Please try again.";
    return res.status(200).json({ reply });

  } catch (error) {
    console.error("Chat backend error:", error);
    return res.status(error.statusCode || 500).json({
      error: error.message || "Chat backend failed."
    });
  }
};
