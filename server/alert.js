// POST /api/alert -> Telegram message to the family contact.
// Only called after the elder said (or tapped) yes.
import { buildAlertText } from '../src/lib/alertText.js';

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

export async function alert(body) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = (str(body?.chatId, 64) || process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) return { status: 503, body: { error: 'not_configured' } };
  if (!/^-?\d{3,20}$/.test(chatId) && !/^@\w{4,64}$/.test(chatId)) return { status: 400, body: { error: 'bad_chat_id' } };

  const text = buildAlertText({
    elderName: str(body?.elderName, 60),
    risk: ['scam', 'suspicious', 'safe'].includes(body?.risk) ? body.risk : 'suspicious',
    scamType: str(body?.scamType, 40),
    reason: str(body?.reason, 300),
    summary: str(body?.summary, 500),
    transcript: str(body?.transcript, 600),
    timestamp: str(body?.timestamp, 40) || undefined,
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
