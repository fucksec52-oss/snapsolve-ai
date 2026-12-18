const DEFAULT_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-4-hydrogen'
];

function isModelDeprecationOrNotFound(status, message) {
  const lower = (message || '').toLowerCase();
  return (
    status === 404 ||
    lower.includes('no longer available') ||
    lower.includes('not found') ||
    lower.includes('deprecated') ||
    lower.includes('not supported for generatecontent')
  );
}

export default async (req) => {
  if (req.method !== 'POST') {
    return Response.json(
      { error: { message: 'Method not allowed. Use POST.' } },
      { status: 405 }
    );
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return Response.json(
      {
        error: {
          message:
            'Shared server API key is not configured yet. Add GEMINI_API_KEY in Netlify Environment Variables, or tap "Add API Key" below to use your own free Google AI Studio key.'
        }
      },
      { status: 503 }
    );
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json(
      { error: { message: 'Invalid JSON request body.' } },
      { status: 400 }
    );
  }

  const payload = body?.payload;
  if (!payload || !Array.isArray(payload.contents)) {
    return Response.json(
      { error: { message: 'Missing valid Gemini payload.' } },
      { status: 400 }
    );
  }

  const modelsToTry =
    Array.isArray(body.models) && body.models.length > 0
      ? body.models
      : DEFAULT_MODELS;

  let lastStatus = 502;
  let lastMessage = 'Unable to reach Gemini API.';

  for (let i = 0; i < modelsToTry.length; i++) {
    const modelName = modelsToTry[i];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelName
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    try {
      const upstream = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await upstream.json().catch(() => ({}));

      if (!upstream.ok) {
        lastStatus = upstream.status;
        lastMessage =
          data?.error?.message || `Gemini request failed (${upstream.status})`;

        if (
          i < modelsToTry.length - 1 &&
          isModelDeprecationOrNotFound(lastStatus, lastMessage)
        ) {
          continue;
        }

        return Response.json(
          { error: { message: lastMessage } },
          { status: lastStatus }
        );
      }

      const text = data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('')
        .trim();

      if (!text) {
        return Response.json(
          { error: { message: 'No answer returned by Gemini. Please retry.' } },
          { status: 502 }
        );
      }

      return Response.json({ text }, { status: 200 });
    } catch (err) {
      lastStatus = 502;
      lastMessage = err?.message || 'Network error contacting Gemini API.';
    }
  }

  return Response.json(
    { error: { message: lastMessage } },
    { status: lastStatus }
  );
};
