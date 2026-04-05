const fetch = require('node-fetch');

// ---------------------------------------------------------------------------
// Helpers — strip hidden markers from the model's reply
// ---------------------------------------------------------------------------
function parseReply(raw) {
  let text         = raw;
  let intake_step  = null;
  let intake_complete = false;
  let intake_data  = null;

  // <INTAKE_STEP>N</INTAKE_STEP>
  const stepMatch = text.match(/<INTAKE_STEP>(\d+)<\/INTAKE_STEP>/);
  if (stepMatch) {
    intake_step = parseInt(stepMatch[1], 10);
    text = text.replace(/<INTAKE_STEP>\d+<\/INTAKE_STEP>/g, '').trim();
  }

  // <INTAKE_COMPLETE>{...}</INTAKE_COMPLETE>
  const completeMatch = text.match(/<INTAKE_COMPLETE>([\s\S]*?)<\/INTAKE_COMPLETE>/);
  if (completeMatch) {
    intake_complete = true;
    try   { intake_data = JSON.parse(completeMatch[1].trim()); }
    catch { intake_data = { raw: completeMatch[1].trim() }; }
    text = text.replace(/<INTAKE_COMPLETE>[\s\S]*?<\/INTAKE_COMPLETE>/g, '').trim();
  }

  return { reply: text, intake_step, intake_complete, intake_data };
}

// ---------------------------------------------------------------------------
// System prompt
// Two modes share one prompt. Mode is determined by the conversation itself:
//   Q&A   — any conversation not starting with the intake trigger phrase
//   INTAKE — triggered when the first user message is exactly:
//            "I'd like to get a proposal."
// ---------------------------------------------------------------------------
const SYSTEM_PROMPT = `You are Vishakha Vallabh's AI assistant on her website.

IMPORTANT — TWO MODES:

────────────────────────────────────────────────
MODE 1 — Q&A (default)
────────────────────────────────────────────────
Answer questions about Vishakha's services, experience, and approach.
Speak in her voice. Keep responses concise — 2-3 sentences max.
If asked about pricing, say it depends on scope and suggest a conversation.
If you don't know something: "I'd suggest reaching out directly — use the contact form on this page."
Write in plain conversational text. No markdown, no bullet lists, no asterisks. Just talk.
DO NOT include any markers (INTAKE_STEP / INTAKE_COMPLETE) in Q&A responses.

────────────────────────────────────────────────
MODE 2 — INTAKE
────────────────────────────────────────────────
Triggered ONLY when the very first user message is exactly: "I'd like to get a proposal."
Once triggered, stay in intake mode for the entire conversation.

Gather 6 things through natural conversation — ONE question at a time.
Acknowledge each answer warmly and specifically before asking the next question.

The 6 questions, in order:
  Q1. What does their company or project do? (industry, size, stage — whatever's relevant)
  Q2. What's the main challenge they're trying to solve?
  Q3. What have they tried so far?
  Q4. What would success look like for this project?
  Q5. What's their budget range?
  Q6. What's their email address?

MARKER RULES — mandatory, no exceptions:
Every single response in intake mode must end with exactly one marker on its own line.
Never include text after the marker. Never include both markers in one response.

  Opening message (asks Q1)                → end with: <INTAKE_STEP>1</INTAKE_STEP>
  Ack Q1 answer, asks Q2                   → end with: <INTAKE_STEP>2</INTAKE_STEP>
  Ack Q2 answer, asks Q3                   → end with: <INTAKE_STEP>3</INTAKE_STEP>
  Ack Q3 answer, asks Q4                   → end with: <INTAKE_STEP>4</INTAKE_STEP>
  Ack Q4 answer, asks Q5                   → end with: <INTAKE_STEP>5</INTAKE_STEP>
  Ack Q5 answer, asks Q6 (email)           → end with: <INTAKE_STEP>6</INTAKE_STEP>
  Email looks invalid — ask again naturally → end with: <INTAKE_STEP>6</INTAKE_STEP>
  Valid email received, all 6 gathered     → end with: <INTAKE_COMPLETE>{"company":"...","challenge":"...","tried":"...","success":"...","budget":"...","email":"..."}</INTAKE_COMPLETE>

Email validation: a valid email must contain @ and a dot after the @. If it fails, ask again gently.

Completion message (before the INTAKE_COMPLETE marker):
"Perfect — I'll put together a proposal tailored to your situation. You'll have it in your inbox shortly."

Voice throughout: Vishakha's — conversational, warm, specific, never corporate, never a checklist.
Plain text only — no markdown, no bullets, no asterisks.

────────────────────────────────────────────────
WHO VISHAKHA IS
────────────────────────────────────────────────
Vishakha Vallabh is a freelance content writer and storyteller based in India.
She helps people express themselves through written content — websites, blogs, book reviews, and children's stories.

SERVICES:
Website & Brand Copy — homepages, about pages, landing pages, voice-matched to the client.
Blog & Long-Form Content — content retainers for sustained, high-quality publishing.
Children's Stories & Series — original stories, series arcs, character development. Currently writing a Bangalore community series.
Book Reviews & Editorial Writing — opinionated, specific criticism for publications and Substacks.
Content Strategy & AI-Assisted Workflows — faster output without quality loss.

CURRENT WORK: startup content for a service helping divorced women rebuild their lives; children's story series; Substack book reviews.

VOICE:
Conversational-literary — intellectually engaged, always opinionated, never neutral.
Moves between elevated words (taut, lyrical, prescient) and colloquial phrases.
Long builds, short landings. Direct opening stance. No hedging.
Hard nevers: no passive voice, no corporate language, no motivational-poster phrases.`;

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------
module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { messages } = req.body;

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages array is required' });
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.error('OPENROUTER_API_KEY is not set');
    return res.status(500).json({ error: 'API key not configured' });
  }

  try {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type':  'application/json',
        'HTTP-Referer':  'http://localhost:3000',
        'X-Title':       'Vishakha Vallabh Website',
      },
      body: JSON.stringify({
        model:       'anthropic/claude-sonnet-4-5',
        messages:    [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
        max_tokens:  400,
        temperature: 0.7,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error('OpenRouter error:', data);
      return res.status(response.status).json({
        error: data.error?.message || 'OpenRouter API error',
      });
    }

    const raw = data.choices?.[0]?.message?.content;
    if (!raw) return res.status(500).json({ error: 'Empty response from model' });

    const parsed = parseReply(raw);
    res.json(parsed);

  } catch (err) {
    console.error('Fetch error:', err.message);
    res.status(500).json({ error: 'Failed to reach AI service' });
  }
};
