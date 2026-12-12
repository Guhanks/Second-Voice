// POST /api/alert -> Telegram message to the family contact.
// Only called after the elder said (or tapped) yes.
import { buildAlertText } from '../src/lib/alertText.js';

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

/**
 * The Telegram chat a request may use. The bot only writes to (and reads from)
 * chats the server owner listed in TELEGRAM_CHAT_ID / TELEGRAM_ALLOWED_CHAT_IDS,
 * so a stranger's request can't point it at another chat or read someone else's.
 * Returns { chatId } or { error: response }.
 */
export function telegramChat(requested) {
  const fallback = (process.env.TELEGRAM_CHAT_ID || '').trim();
  const allowed = new Set(
    [fallback, ...String(process.env.TELEGRAM_ALLOWED_CHAT_IDS || '').split(',')].map((s) => s.trim()).filter(Boolean),
  );
  const want = str(requested, 64).trim();
  const chatId = want || fallback;
  if (!process.env.TELEGRAM_BOT_TOKEN || !chatId) return { error: { status: 503, body: { error: 'not_configured' } } };
  if (!/^-?\d{3,20}$/.test(chatId) && !/^@\w{4,64}$/.test(chatId)) return { error: { status: 400, body: { error: 'bad_chat_id' } } };
  if (!allowed.has(chatId)) return { error: { status: 403, body: { error: 'chat_not_allowed' } } };
  return { chatId };
}

export async function alert(body) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = telegramChat(body?.chatId);
  if (chat.error) return chat.error;
  const { chatId } = chat;

  const text = buildAlertText({
    elderName: str(body?.elderName, 60),
    risk: ['scam', 'suspicious', 'safe'].includes(body?.risk) ? body.risk : 'suspicious',
    scamType: str(body?.scamType, 40),
    reason: str(body?.reason, 300),
    summary: str(body?.summary, 500),
    transcript: str(body?.transcript, 600),
    timestamp: str(body?.timestamp, 40) || undefined,
    moneyAtRisk: body?.moneyAtRisk === true,
  });

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { status: 502, body: { error: 'telegram_failed' } };
    return { status: 200, body: { ok: true } };
  } catch {
    return { status: 504, body: { error: 'telegram_unreachable' } };
  }
}
