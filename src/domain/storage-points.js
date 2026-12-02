import { fail, required } from './rules.js';
import { requireDistrict } from './districts.js';

const clock = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validatePoint(input) {
  const name = required(input.name, 'Storage point name');
  const address = required(input.address, 'Address');
  const district = requireDistrict(input.district, 'storage point district');
  const opensAt = required(input.opens_at, 'Opening time');
  const closesAt = required(input.closes_at, 'Closing time');
  if (!clock.test(opensAt) || !clock.test(closesAt) || opensAt >= closesAt)
    fail('Enter valid opening hours, with closing time after opening time');
  return { name, address, district, opensAt, closesAt };
}

export function hongKongTime(date) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Hong_Kong', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).format(date);
}

export function pointIsOpen(point, date) {
  const time = hongKongTime(date);
  return point.active === 1 && !!point.district && time >= point.opens_at && time < point.closes_at;
}

export function requireDeliveryPoint(point, district, date) {
  if (!point || !point.active) fail('Select an active storage point');
  if (point.district !== district) fail('Storage point must be in the destination district');
  if (!pointIsOpen(point, date)) fail('Storage point is currently closed');
  return point;
}
