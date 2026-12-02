import { fail, required } from './rules.js';

export const INCIDENT_REASONS = Object.freeze({
  SENDER_UNAVAILABLE: 'Sender unavailable',
  ADDRESS_PROBLEM: 'Address problem',
  POINT_CLOSED: 'Storage point closed',
  RECIPIENT_UNAVAILABLE: 'Recipient unavailable',
  OTHER: 'Other problem'
});

export const DISPUTE_CATEGORIES = Object.freeze({
  MISSING: 'Parcel missing',
  DAMAGED: 'Parcel damaged',
  WRONG_POINT: 'Wrong storage point',
  OTHER: 'Other issue'
});

export function requireChoice(value, choices, label) {
  if (!Object.hasOwn(choices,String(value || ''))) fail(`Select a valid ${label}`);
  return String(value);
}

export function requireExplanation(value, label) {
  const text=required(value,label);
  if (text.length > 1000) fail(`${label} must be 1000 characters or fewer`);
  return text;
}
