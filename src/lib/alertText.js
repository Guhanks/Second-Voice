// The family alert message. Shared by the server (Telegram) and the browser
// (WhatsApp / SMS fallback links) so both send the same words.

const LABEL = { scam: 'SCAM', suspicious: 'POSSIBLE SCAM', safe: 'probably safe' };

export function buildAlertText({ elderName, risk, scamType, reason, summary, transcript, timestamp }) {
  const who = elderName?.trim() || 'Your family member';
  const when = new Date(timestamp || Date.now()).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const words = (transcript || '').trim();
  const lines = [
    `⚠️ Second Voice alert: ${who} may be on a scam call`,
    '',
    `Verdict: ${LABEL[risk] || risk}${scamType && scamType !== 'none' && scamType !== 'other' ? ` (${scamType.replace(/_/g, ' ')})` : ''}`,
    reason ? `Why: ${reason}` : null,
    summary ? `What happened: ${summary}` : null,
    words ? `In their words: "${words.length > 500 ? `${words.slice(0, 500)}…` : words}"` : null,
    `Time: ${when} IST`,
    '',
    'Please call them now.',
    `🎙 Or reply to this chat with a voice message: Second Voice will play it to ${elderName?.trim() || 'them'} on their phone.`,
  ];
  return lines.filter((l) => l !== null).join('\n');
}
