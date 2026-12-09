// Family replies over Telegram.
// After an alert, the family member answers the bot with a voice note (or text).
// The elder's phone asks for new replies and plays them: a real, current voice
// instead of only the message recorded at setup.
//
// GET /api/replies?chatId=&since=<unix s>  -> { replies: [{ id, date, from, kind, text?, duration? }] }
// GET /api/reply-audio?chatId=&id=<update id> -> the voice note (audio/ogg)
//
// Uses getUpdates (no webhook, so it also works on a laptop and in Docker).
// offset=-100 keeps only the newest 100 updates; older ones are dropped by Telegram.

import { telegramChat } from './alert.js';

const API = 'https://api.telegram.org';
const fail = (status, error) => ({ status, body: { error } });

// Only chats the server owner allowed (see telegramChat): nobody can read
// another chat's messages by guessing its id.
// Reading replies is a single-family setup (TELEGRAM_REPLIES=on): anyone who can
// reach the server could otherwise read that family's messages.
function config(query) {
  if (process.env.TELEGRAM_REPLIES !== 'on') return { error: fail(503, 'not_configured') };
  const chat = telegramChat(query?.get('chatId'));
  if (chat.error) return chat;
  if (!/^-?\d{3,20}$/.test(chat.chatId)) return { error: fail(400, 'bad_chat_id') };
  return { token: process.env.TELEGRAM_BOT_TOKEN, chatId: chat.chatId };
}

async function recentMessages(token, chatId) {
  const res = await fetch(`${API}/bot${token}/getUpdates?offset=-100&timeout=0&allowed_updates=%5B%22message%22%5D`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw Object.assign(new Error('telegram'), { status: res.status });
  const data = await res.json();
  return (data.result || [])
    .filter((u) => u.message && String(u.message.chat?.id) === chatId)
    .map((u) => ({ id: u.update_id, msg: u.message }));
}

function describe({ id, msg }) {
  const from = msg.from?.first_name || 'Family';
  const voice = msg.voice || msg.audio;
  if (voice) return { id, date: msg.date, from, kind: 'voice', duration: voice.duration || 0, fileId: voice.file_id };
  const text = (msg.text || '').trim();
  if (text && !text.startsWith('/')) return { id, date: msg.date, from, kind: 'text', text: text.slice(0, 500) };
  return null; // /start, stickers, photos...
}

export async function replies(query) {
  const cfg = config(query);
  if (cfg.error) return cfg.error;
  const since = Number(query?.get('since')) || 0;
  try {
    const items = (await recentMessages(cfg.token, cfg.chatId))
      .map(describe)
      .filter((r) => r && r.date >= since)
      .map(({ fileId, ...r }) => r); // file ids stay on the server
    return { status: 200, body: { replies: items } };
  } catch (err) {
    if (err.status === 401 || err.status === 404) return fail(503, 'not_configured');
    if (err.status === 409) return fail(409, 'webhook_set'); // getUpdates is disabled while a webhook exists
    return fail(504, 'telegram_unreachable');
  }
}

export async function replyAudio(query) {
  const cfg = config(query);
  if (cfg.error) return cfg.error;
  const id = Number(query?.get('id'));
  if (!Number.isInteger(id)) return fail(400, 'bad_id');
  try {
    // Only voice notes from this chat can be fetched, never an arbitrary file id.
    const item = (await recentMessages(cfg.token, cfg.chatId)).map(describe).find((r) => r?.id === id);
    if (!item || item.kind !== 'voice') return fail(404, 'not_found');
    const meta = await fetch(`${API}/bot${cfg.token}/getFile?file_id=${encodeURIComponent(item.fileId)}`, {
      signal: AbortSignal.timeout(8000),
    }).then((r) => r.json());
    const path = meta?.result?.file_path;
    if (!path) return fail(502, 'telegram_failed');
    const file = await fetch(`${API}/file/bot${cfg.token}/${path}`, { signal: AbortSignal.timeout(15000) });
    if (!file.ok) return fail(502, 'telegram_failed');
    const audio = Buffer.from(await file.arrayBuffer());
    const type = /\.mp3$/i.test(path) ? 'audio/mpeg' : /\.m4a$/i.test(path) ? 'audio/mp4' : 'audio/ogg';
    return { status: 200, audio, type };
  } catch {
    return fail(504, 'telegram_unreachable');
  }
}
