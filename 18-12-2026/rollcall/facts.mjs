// Facts that the voice model (Mazed Percept-1) already understood, turned into the brain's change format.
// Percept-1 hears the caller and fills in place, what happened, blocked or clear, and how sure it is.
// The map still decides which real place or road is meant, and the engine still decides who is told.

import { NEEDS, OFFERS } from './engine.mjs';

const NEED_WORDS = { evacuation: /evacu|stuck|trapped|pick.?up|rescue|get out|raus|abhol/i, medical: /medic|doctor|hurt|injur|bleed|ambulance|unconscious|collaps|faint|passed out|arzt|verletz|bewusstlos/i, security: /secur|police|knife|weapon|threat|attack|fight|polizei|messer|waffe/i };
const OFFER_WORDS = { vehicle: /vehicle|van|car|truck|bus|taxi|drive|auto|transporter/i, boat: /boat|boot/i, medical: /medic|doctor|nurse|paramedic|ambulance|first aid|arzt|ärzt|pfleg|sanit/i, security: /security|guard|police|polizei/i };
const pick = (text, table, allowed) => Object.keys(table).filter((k) => allowed.includes(k) && table[k].test(String(text || '')));

// Roads people are probably talking about: on a rescue route or already reported.
const likelyRoads = (state) => [...state.facts.filter((f) => f.status !== 'clear').map((f) => f.target).reverse(),
  ...state.tasks.filter((t) => t.route).flatMap((t) => t.route.links)];

export function cleanFacts(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const s = (v, n = 200) => String(v ?? '').trim().slice(0, n);
  const state = s(raw.state, 10).toLowerCase();
  return {
    place: s(raw.place), what: s(raw.what, 300),
    state: ['bad', 'ok'].includes(state) ? state : '',
    sure: raw.sure !== false && raw.sure !== 'false',
    myLocation: s(raw.my_location ?? raw.myLocation),
    needs: s(raw.needs), offers: s(raw.offers),
    cannotHelp: raw.cannot_help === true || raw.cannot_help === 'true',
    camera: raw.camera === true,
    answer: /^(yes|ja)$/i.test(s(raw.answer, 5)) ? 'yes' : /^(no|nein)$/i.test(s(raw.answer, 5)) ? 'no' : '',
  };
}

// Returns { changes, missed } where missed names a place the map could not find.
export function factsToChanges(world, state, from, f) {
  const out = { person: { location: null, status: null, needs: [], offers: [], unavailable: false }, reports: [], notify: [] };
  const me = state.people[from];
  let missed = null;

  if (f.myLocation) {
    const hit = world.hear(f.myLocation, { near: me?.location }).find((h) => world.places[h.id]);
    if (hit) out.person.location = hit.id;
  }
  out.person.needs = pick(f.needs, NEED_WORDS, NEEDS);
  out.person.offers = pick(f.offers, OFFER_WORDS, OFFERS);
  if (out.person.needs.length) out.person.status = 'danger';
  out.person.unavailable = f.cannotHelp;

  const near = out.person.location ?? me?.location;
  // A camera picture with no place named shows where the caller is.
  if (f.camera && !f.place && near && world.places[near]) f.place = world.places[near].name;
  if (f.place && f.state) {
    let hit = world.hear(f.place, { near, likely: likelyRoads(state) })[0];
    // A camera shows the spot in front of the caller, not a whole street: report it at their place.
    if (hit && f.camera && near && world.places[near] && world.links[hit.id] && !world.links[hit.id].bridge) hit = { id: near, sure: true };
    if (!hit) missed = f.place;
    else {
      const name = (world.places[hit.id] ?? world.links[hit.id]).name;
      const summary = f.what.replace(/[.!\s]+$/, '') || `${name} ${f.state === 'bad' ? 'is blocked or damaged' : 'is open'}`;
      out.reports.push({ target: hit.id, state: f.state, summary, about: null, sure: f.sure && hit.sure });
    }
  }
  return { changes: out, missed };
}
