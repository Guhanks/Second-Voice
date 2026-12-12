// "Report it for me": a ready-to-file complaint draft for the National Cyber
// Crime Reporting Portal (cybercrime.gov.in) or helpline 1930, written from the
// alert, so the family doesn't have to type the story out under stress.
// It's a draft: the family checks it and files it themselves.

const TYPE_LABEL = {
  digital_arrest: 'Digital arrest scam (fake police / CBI / ED officials)',
  fake_authority: 'Impersonation of government or police officials',
  parcel_drugs: 'Fake courier / parcel with drugs scam',
  fake_kyc: 'Fake KYC / account block scam',
  electricity_disconnection: 'Fake electricity disconnection scam',
  otp_upi_pin: 'OTP / UPI PIN fraud attempt',
  remote_access_app: 'Remote access app (AnyDesk / TeamViewer) fraud attempt',
  lottery_prize: 'Lottery / prize fraud',
  refund_cashback: 'Fake refund / cashback fraud',
  relative_in_trouble: 'Impersonation of a relative in trouble',
  investment_or_job: 'Investment / job / task fraud',
};

const AMOUNT = /(₹|rs\.?|inr|rupees?)\s*[\d,]+(\.\d+)?|[\d,]{3,}\s*(₹|rs\.?|rupees?|lakh|crore)/i;

export function buildReport({ alert, elderName, reporterName, reporterPhone }) {
  const when = new Date(alert.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'long', timeStyle: 'short' });
  const category = TYPE_LABEL[alert.scamType] || 'Phone call fraud attempt';
  const amount = (alert.transcript.match(AMOUNT) || [])[0];
  const lines = [
    alert.moneyAtRisk
      ? 'URGENT: MONEY MAY ALREADY BE AT RISK. Please act within the golden hour.'
      : null,
    `Category: ${category}`,
    `Victim: ${elderName} (senior citizen)`,
    `Reported by: ${reporterName}${reporterPhone ? `, ${reporterPhone}` : ''} (family member)`,
    `Date and time of call: ${when} IST`,
    '',
    'What happened:',
    alert.summary || alert.reason || 'A caller attempted to defraud a senior citizen over the phone.',
    '',
    alert.transcript ? `In the victim's own words (as recorded by the Second Voice app): "${alert.transcript}"` : null,
    alert.moneyAtRisk
      ? `At ${when} IST the victim said they had already given the caller a code (OTP), PIN or bank details, or installed an app the caller asked for.`
      : null,
    amount ? `Amount mentioned: ${amount}` : 'Amount mentioned: [add if money was asked for or sent]',
    'Caller phone number / WhatsApp number: [add from the call log]',
    'Money transferred: [No / Yes: add amount, date, bank and UTR or transaction ID]',
    '',
    alert.moneyAtRisk
      ? 'Requested action: please freeze any transfer from the victim\'s accounts and the receiving accounts at once, register this complaint, and block the number.'
      : 'Requested action: please register this complaint, and block the number and any accounts involved.',
  ];
  return {
    urgent: alert.moneyAtRisk === true,
    text: lines.filter((l) => l !== null).join('\n'),
    portal: 'https://cybercrime.gov.in',
    helpline: '1930',
    note: alert.moneyAtRisk
      ? 'Call 1930 now, and the bank\'s fraud line (on the back of their card) to block cards, UPI and net banking. Reporting within the first hour gives the best chance of freezing the money.'
      : 'If money was already sent, call 1930 immediately: quick reporting gives the best chance of freezing the money.',
  };
}
