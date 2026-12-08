// api/ai-exercise.js — P2-24 hosted AI exercise maker for everyone.
// The app sends what the user typed (and up to 4 frames of a photo/video);
// this server builds the prompts itself, calls OpenRouter with the OWNER's
// key and returns only the answer. The key never leaves the server:
// OPENROUTER_API_KEY in the Vercel project settings (give that key a credit
// limit in OpenRouter: it is the hard spending cap). Because the server
// writes every prompt, the endpoint cannot be used as a free general AI.
// Limits per IP and per server instance keep one person from using it all.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { checkRateLimit } from './_supabase.js';
import { setCors, handlePreflight, sendJson, readJsonBody } from './_http.js';

const OR_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const TEXT_MODEL = 'google/gemini-3.8-flash';
export const IMAGE_MODEL = 'google/gemini-nano-banana-2.1';
export const MUSCLES = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Forearms', 'Core', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Full body'];
export const EQUIPMENT = ['Barbell', 'Dumbbell', 'Machine', 'Cable', 'Bodyweight', 'Kettlebell', 'Band', 'Other'];
export const LIMITS = { describe: [10, 3600000], draw: [20, 3600000], check: [20, 3600000] };
const INSTANCE_LIMIT = [300, 3600000];
const IMG_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

function clean(s, n) {
  return String(s === null || s === undefined ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
}

function cleanImage(u, maxLen) {
  return typeof u === 'string' && u.length <= maxLen && IMG_RE.test(u) ? u : '';
}

/* Pure prompt builders, exported for tests. */
/* Owner 2026-12-08: when he edits an exercise and gives only a correction
   ("he throws the ball to the top, it is a bigger ball"), the model must know the
   exercise and its picture and treat the words as a correction, not a new move. */
export function currentText(cur) {
  if (!cur || !cur.name) return '';
  return 'Name: ' + cur.name + '; equipment: ' + (cur.equipment || '?') + '; main muscle: ' + (cur.primary || '?')
    + (cur.secondary && cur.secondary.length ? '; also: ' + cur.secondary.join(', ') : '') + '; type: ' + (cur.type || '?')
    + (cur.setup ? '; setup: ' + cur.setup : '') + (cur.move ? '; move: ' + cur.move : '') + (cur.avoid ? '; avoid: ' + cur.avoid : '');
}

export function describeMessages(desc, gear, names, media, cur, curPic) {
  const system = 'You are a strength and mobility coach filling in one exercise card for a workout app. Answer with ONE JSON object only, no other text. Fields: '
    + '"known" (true if this movement already has an established name in training), '
    + '"name" (the real established name if known, otherwise a short clear original name, max 6 words, Title Case), '
    + '"same_as" (the exact name from the app list below if it is the same movement, else ""), '
    + '"equipment" (one of: ' + EQUIPMENT.join(', ') + '), '
    + '"primary" (one of: ' + MUSCLES.join(', ') + '), '
    + '"secondary" (0 to 2 of the same muscle list), '
    + '"type" (weight_reps if extra load is lifted, bodyweight_reps for bodyweight reps, assisted if a band or machine helps, duration for a hold or timed stretch), '
    + '"setup", "move", "avoid" (each one plain sentence, max 25 words: the start position, the movement, the most common mistake), '
    + '"image_start" and "image_end" (the body position in the first and last moment, for an illustrator, max 40 words each, naming the equipment). '
    + 'Use only the equipment the user has. Keep it safe and simple; no medical advice. If the input is not a physical exercise, answer {"name": ""}. App list: ' + names.join('; ');
  const editing = currentText(cur);
  const text = (editing ? 'EDITING AN EXISTING EXERCISE. Current version: ' + editing + '.' + (curPic ? ' The first picture below is its current illustration.' : '')
      + '\nMy correction (change only what this says, keep everything else that is still right; if it names a known exercise, use its real name): ' + (desc || '(see the pictures)')
    : 'My move: ' + (desc || '(see the pictures)')) + '\nEquipment I have: ' + (gear.length ? gear.join(', ') : 'bodyweight only')
    + (media.length ? '\nThe ' + (media.length > 1 ? media.length + ' pictures are frames from a video of me doing it, in order.' : 'picture shows me doing it.') + ' Name and describe the movement you see.' : '');
  const pics = (curPic ? [curPic] : []).concat(media);
  const user = pics.length ? [{ type: 'text', text: text }].concat(pics.map(u => ({ type: 'image_url', image_url: { url: u } }))) : text;
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

export function drawPrompt(name, start, end, fix, correction, hasPrev) {
  return 'Wide 16:9 exercise instruction picture, two panels side by side separated by a thin light vertical gap. Use the reference image for the character and the room: '
    + 'the SAME person (same face, short dark hair and beard, same 3D animated style, same lime-green t-shirt with "PLZ Train" on the chest, same dark navy ankle-length training pants, same white shoes) '
    + 'and the SAME place (plain dark grey wall, dark rubber floor, soft even light). Only the exercise changes. '
    + 'Exercise: ' + name + '. LEFT panel = START position: ' + start + '. RIGHT panel = END position: ' + end + '. '
    + 'Correct safe technique, anatomically correct body, realistic hands with five fingers, only the equipment needed, drawn solid and realistic. '
    + 'No text, no numbers, no arrows, no labels, no logos except the t-shirt print, no other people.'
    + (hasPrev ? ' The second image is the OLD picture of this exercise: keep its good parts but redraw it with this correction: ' + (correction || 'match the description above') + '.' : '')
    + (fix ? ' Fix this mistake from the last try: ' + fix + '.' : '');
}

export function checkMessages(name, start, end, steps, pic) {
  return [{ role: 'system', content: 'You check one exercise instruction picture for a workout app. Answer with ONE JSON object only: {"ok": true or false, "problem": "short reason if not ok, else empty"}. '
    + 'It is ok only if ALL are true: two panels side by side, LEFT = start and RIGHT = end of the described exercise; the same man in both panels facing the same way; the body position in each panel matches the description and is correct, safe form (for example a handstand is stacked straight over the hands with the head between the arms, arms straight when they should be); the movement goes in the right direction; the equipment is the described one and in the right place; normal hands and feet; no text or labels.' },
  { role: 'user', content: [
    { type: 'text', text: 'Exercise: ' + name + '\nStart: ' + start + '\nEnd: ' + end + '\nSteps: ' + steps },
    { type: 'image_url', image_url: { url: pic } }
  ] }];
}

function clientIp(req) {
  const f = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return f || String(req.headers['x-real-ip'] || '') || 'unknown';
}

let referenceCache = '';
async function referenceImage() {
  if (referenceCache) return referenceCache;
  try {
    const b = await readFile(path.join(process.cwd(), 'assets', 'exercises', 'cx_lsit.webp'));
    referenceCache = 'data:image/webp;base64,' + b.toString('base64');
  } catch (e) { referenceCache = ''; }
  return referenceCache;
}

async function callOpenRouter(key, body, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(OR_URL, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json', 'X-Title': 'PLZ Train' },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    let data = null;
    try { data = await r.json(); } catch (e) {}
    return { ok: r.ok, status: r.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function messageOf(data) {
  return data && data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message : null;
}

export default async function handler(req, res) {
  setCors(res, 'POST, OPTIONS', 'Content-Type');
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') { sendJson(res, 405, { error: 'POST only' }); return; }
  const key = process.env.OPENROUTER_API_KEY || '';
  if (!key) { sendJson(res, 503, { error: 'The exercise maker is not switched on yet.' }); return; }
  const parsed = readJsonBody(req);
  if (!parsed.ok) { sendJson(res, 400, { error: 'Invalid JSON body' }); return; }
  const b = parsed.body;
  const step = b.step;
  if (!LIMITS[step]) { sendJson(res, 400, { error: 'Unknown step' }); return; }
  const ip = clientIp(req);
  const lim = checkRateLimit('aix:' + step + ':' + ip, LIMITS[step][0], LIMITS[step][1]);
  const all = lim.allowed ? checkRateLimit('aix:all', INSTANCE_LIMIT[0], INSTANCE_LIMIT[1]) : lim;
  if (!lim.allowed || !all.allowed) {
    const wait = Math.ceil((lim.allowed ? all : lim).retryAfter / 60);
    sendJson(res, 429, { error: 'You made a lot of exercises in the last hour. Try again in about ' + wait + ' min.' }, { 'Retry-After': String((lim.allowed ? all : lim).retryAfter) });
    return;
  }
  const textModel = clean(process.env.OPENROUTER_TEXT_MODEL, 100) || TEXT_MODEL;
  const imageModel = clean(process.env.OPENROUTER_IMAGE_MODEL, 100) || IMAGE_MODEL;
  try {
    if (step === 'describe') {
      const desc = clean(b.desc, 600);
      const gear = (Array.isArray(b.gear) ? b.gear : []).slice(0, 25).map(g => clean(g, 30)).filter(Boolean);
      const names = (Array.isArray(b.names) ? b.names : []).slice(0, 600).map(n => clean(n, 80)).filter(Boolean);
      const media = (Array.isArray(b.media) ? b.media : []).slice(0, 4).map(u => cleanImage(u, 400000)).filter(Boolean);
      const c = b.current && typeof b.current === 'object' ? b.current : null;
      const cur = c ? { name: clean(c.name, 80), equipment: clean(c.equipment, 30), primary: clean(c.primary, 30), secondary: (Array.isArray(c.secondary) ? c.secondary : []).slice(0, 2).map(x => clean(x, 30)), type: clean(c.type, 30), setup: clean(c.setup, 400), move: clean(c.move, 400), avoid: clean(c.avoid, 400) } : null;
      const curPic = cur ? cleanImage(b.currentPic, 300000) : '';
      if (desc.length < 8 && !media.length) { sendJson(res, 400, { error: 'Describe the move, or add a photo or video.' }); return; }
      const r = await callOpenRouter(key, { model: textModel, temperature: 0.3, response_format: { type: 'json_object' }, messages: describeMessages(desc, gear, names, media, cur, curPic) }, 40000);
      if (!r.ok) { sendJson(res, 502, { error: 'The AI did not answer (' + r.status + '). Try again.' }); return; }
      const m = messageOf(r.data);
      sendJson(res, 200, { ok: true, content: m && typeof m.content === 'string' ? m.content.slice(0, 8000) : '' });
      return;
    }
    if (step === 'draw') {
      const name = clean(b.name, 80), start = clean(b.start, 300), end = clean(b.end, 300), fix = clean(b.fix, 200);
      const prev = cleanImage(b.prev, 300000), correction = clean(b.correction, 600);
      if (!name || !start || !end) { sendJson(res, 400, { error: 'Missing exercise' }); return; }
      const ref = await referenceImage();
      const content = [{ type: 'text', text: drawPrompt(name, start, end, fix, correction, !!(prev && ref)) }];
      if (ref) content.push({ type: 'image_url', image_url: { url: ref } });
      if (prev && ref) content.push({ type: 'image_url', image_url: { url: prev } });
      const r = await callOpenRouter(key, { model: imageModel, modalities: ['image', 'text'], messages: [{ role: 'user', content: content }] }, 55000);
      if (!r.ok) { sendJson(res, 502, { error: 'The picture could not be drawn (' + r.status + ').' }); return; }
      const m = messageOf(r.data);
      const url = m && m.images && m.images[0] && m.images[0].image_url ? m.images[0].image_url.url : '';
      const image = cleanImage(url, 4000000);
      if (!image) { sendJson(res, 502, { error: 'No picture came back.' }); return; }
      sendJson(res, 200, { ok: true, image: image });
      return;
    }
    // check
    const pic = cleanImage(b.pic, 300000);
    const name = clean(b.name, 80);
    if (!pic || !name) { sendJson(res, 400, { error: 'Missing picture' }); return; }
    const r = await callOpenRouter(key, { model: textModel, temperature: 0, response_format: { type: 'json_object' }, messages: checkMessages(name, clean(b.start, 300), clean(b.end, 300), clean(b.steps, 900), pic) }, 40000);
    if (!r.ok) { sendJson(res, 502, { error: 'The picture check did not answer (' + r.status + ').' }); return; }
    const m = messageOf(r.data);
    sendJson(res, 200, { ok: true, content: m && typeof m.content === 'string' ? m.content.slice(0, 2000) : '' });
  } catch (e) {
    sendJson(res, 502, { error: e && e.name === 'AbortError' ? 'The AI took too long. Try again.' : 'The AI is not reachable.' });
  }
}
