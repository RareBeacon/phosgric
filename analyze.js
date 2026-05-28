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

function parseJsonFromText(text) {
  if (!text) return null;
  const cleaned = String(text)
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch (_) {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

function normalizeResult(result) {
  return {
    plantName: result.plantName || "Unclear plant",
    confidence: Math.max(0, Math.min(100, Number(result.confidence || 0))),
    likelyDisease: result.likelyDisease || "Unclear",
    severity: result.severity || "Unclear",
    symptoms: Array.isArray(result.symptoms) ? result.symptoms : [],
    recommendations: Array.isArray(result.recommendations) ? result.recommendations : [],
    prevention: Array.isArray(result.prevention) ? result.prevention : [],
    nextSteps: Array.isArray(result.nextSteps) ? result.nextSteps : [],
    disclaimer:
      result.disclaimer ||
      "This is AI-assisted guidance, not a final agronomic diagnosis. Confirm serious crop issues with a local extension agent."
  };
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });

  try {
    const body = parseBody(req);
    const imageBase64 = String(body.imageBase64 || "").trim();
    const mimeType = String(body.mimeType || "image/jpeg").trim();
    const cropNote = String(body.cropNote || "").trim();

    if (!imageBase64) return res.status(400).json({ error: "Image is required." });

    if (imageBase64.length > 7000000) {
      return res.status(413).json({
        error: "Image payload is too large. Upload a smaller or clearer compressed image."
      });
    }

    const prompt = `
You are Phosgric AI, an agritech crop advisory assistant for smallholder farmers in Ogbomoso, Oyo State, Nigeria.

Analyze the uploaded leaf or crop image. Return ONLY valid JSON. Do not wrap it in markdown.

Important:
- You are not a certified agronomist.
- If the image is unclear, say so and ask for a better image.
- Do not overclaim certainty.
- Give practical recommendations suitable for a farmer.
- Recommend extension-agent confirmation for serious or uncertain disease cases.
- If the image is not a plant/leaf/crop image, say that clearly.

Crop note from farmer:
${cropNote || "No note provided."}

Return this exact JSON structure:
{
  "plantName": "string",
  "confidence": 0,
  "likelyDisease": "string",
  "severity": "Low | Moderate | High | Unclear",
  "symptoms": ["string"],
  "recommendations": ["string"],
  "prevention": ["string"],
  "nextSteps": ["string"],
  "disclaimer": "string"
}
`;

    const data = await geminiGenerateWithFallback({
      contents: [
        {
          role: "user",
          parts: [
            { inline_data: { mime_type: mimeType, data: imageBase64 } },
            { text: prompt }
          ]
        }
      ],
      generationConfig: { temperature: 0.25, responseMimeType: "application/json" }
    });

    const text = extractGeminiText(data);
    const parsed = parseJsonFromText(text);

    if (!parsed) {
      return res.status(502).json({
        error: "Gemini returned an unreadable response. Please try another clearer image."
      });
    }

    return res.status(200).json({ result: normalizeResult(parsed) });

  } catch (error) {
    console.error("Analyze backend error:", error);
    return res.status(error.statusCode || 500).json({
      error: error.message || "Plant analysis backend failed."
    });
  }
};
