// Shared by every function. The leading underscore keeps server.js
// from exposing this file as an endpoint of its own.

// gemini-4-hydrogen is Google's default fast, general-purpose model (vision + JSON).
// GEMINI_MODEL overrides it without a code change when Google renames models again.
const MODEL = process.env.GEMINI_MODEL || 'gemini-4-hydrogen'

export const json = (body, status = 200) => Response.json(body, { status })

export const readJson = (request) => request.json().catch(() => null)

// Returns { data } or { error, status }, ready to hand straight back to the browser.
export async function generateJson(parts, schema) {
  const key = process.env.GEMINI_API_KEY
  if (!key) return { status: 500, error: 'GEMINI_API_KEY is not set on the server. Add it to .env.local.' }

  const request = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: schema,
        // Reading a chat or a receipt needs care, not long deliberation; low keeps it fast.
        thinkingConfig: { thinkingLevel: 'low' },
      },
    }),
  }

  let response
  try {
    // Gemini sheds load with 503 ("high demand") and 429 during spikes; one quick
    // retry absorbs most of them instead of showing the seller an error.
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, 1500))
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
        request,
      )
      if (response.status !== 503 && response.status !== 429) break
    }
  } catch {
    return { status: 502, error: 'Could not reach Gemini.' }
  }

  const body = await response.json().catch(() => null)
  if (!response.ok) {
    // Gemini's own message names the problem (bad key, unknown model), so pass it on.
    const detail = body?.error?.message ? `: ${body.error.message}` : '.'
    return { status: 502, error: `Gemini (${MODEL}) returned HTTP ${response.status}${detail}` }
  }

  try {
    return { data: JSON.parse(body?.candidates?.[0]?.content?.parts?.[0]?.text) }
  } catch {
    return { status: 502, error: 'Gemini did not return a readable result.' }
  }
}

export const nullable = (type) => ({ type, nullable: true })
