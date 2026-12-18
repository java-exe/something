// Shared memory and the rules that must always hold: routes, cross-checking,
// who gets told, and human approval. Grok suggests; this file decides what is allowed.

const ACTIVE = new Set(['unconfirmed', 'confirmed', 'disputed']);
const OPEN_TASK = new Set(['proposed', 'approved', 'blocked']);
const OFFER_FOR = { evacuation: ['vehicle', 'boat'], medical: ['medical'], security: ['security'] };
export const NEEDS = Object.keys(OFFER_FOR);
export const OFFERS = ['vehicle', 'boat', 'medical', 'security'];

export function createEngine(world, now = Date.now) {
  const s = { people: {}, facts: [], tasks: [], messages: [], log: [], version: 0 };
  let nextId = 1;

  const targetName = (id) => world.places[id]?.name ?? world.links[id]?.name ?? id;
  const person = (id) => s.people[id];
  const log = (type, text, extra = {}) => { s.log.push({ at: now(), type, text, ...extra }); s.version++; };

  function join(id) {
    if (!s.people[id]) {
      const role = world.people[id];
      s.people[id] = {
        id, name: role?.name ?? `Caller ${id}`, location: role?.location ?? null,
        status: 'unknown', needs: [], offers: [], lastSeen: null,
      };
      s.version++;
    }
    return s.people[id];
  }

  // ---- routes ----
  const closedNow = () => new Set(s.facts.filter((f) => ACTIVE.has(f.status)).map((f) => f.target));
  const route = (from, to) => world.route(from, to, closedNow());

  function routeFor(helper, to) {
    const road = route(helper.location, to);
    const boat = helper.offers.includes('boat') && world.boatPlaces.includes(helper.location) && world.boatPlaces.includes(to)
      ? { by: 'boat', minutes: 6, links: [], say: [] } : null;
    if (road && boat) return road.minutes <= boat.minutes ? road : boat;
    return road ?? boat;
  }

  const describe = (r) => r.by === 'boat' ? `by boat, about ${r.minutes} minutes`
    : r.say.length ? `take ${r.say.map(targetName).join(', then ')}, about ${r.minutes} minutes`
    : r.minutes ? `it is close by, about ${r.minutes} minutes` : 'you are already there';

  // ---- messages ----
  function tell(to, text, { factId = null, taskId = null, kind = 'news' } = {}) {
    if (!person(to)) return;
    // Only the latest word on a report or task should be spoken.
    s.messages = s.messages.filter((m) => m.deliveredAt || m.to !== to || m.kind !== kind ||
      !((factId && m.factId === factId) || (taskId && m.taskId === taskId)));
    const fact = s.facts.find((f) => f.id === factId);
    const msgId = nextId++;
    s.messages.push({ id: msgId, to, text, kind, factId, taskId, queuedAt: now(), causeAt: fact?.changedAt ?? now(), deliveredAt: null });
    // msgId, kind, taskId and factStatus are extra detail for the replay panel on the screen.
    log('queue', `To ${person(to).name}: ${text}`, { to, factId, msgId, kind, taskId, factStatus: fact?.status ?? null, said: text });
  }

  function collect(id) {
    const p = join(id);
    p.lastSeen = now();
    const order = { news: 0, task: 1, question: 2 };
    const mine = s.messages.filter((m) => m.to === id && !m.deliveredAt).sort((a, b) => order[a.kind] - order[b.kind] || a.id - b.id);
    for (const m of mine) m.deliveredAt = now();
    s.version++;
    return mine;
  }

  // ---- reports ----
  function computeStatus(f) {
    if (f.override) return f.override;
    // Only a caller with a role in the exercise who said where they are can confirm a danger. Made-up caller
    // numbers can still disagree (which only makes a report disputed), but never confirm one.
    const votes = Object.entries(f.votes).filter(([id, v]) => v !== 'bad' || (world.people[id] && person(id)?.location)).map(([, v]) => v);
    const yes = votes.filter((v) => v === 'bad').length, no = votes.length - yes;
    let status;
    if (!yes) status = f.wasBad ? 'false' : 'clear';
    else if (!no) status = yes >= 2 ? 'confirmed' : 'unconfirmed';
    else status = yes === no ? 'disputed' : yes > no ? 'confirmed' : 'false';
    // Once two callers confirmed a danger, more voices saying "it's fine" can only make it disputed.
    // Clearing it then needs a human on the screen, so a handful of fake callers can't send a van into it.
    if (f.wasConfirmed && (status === 'false' || status === 'clear')) status = 'disputed';
    return status;
  }

  function findFact(r, from) {
    const here = s.facts.filter((f) => f.target === r.target);
    const named = here.find((f) => f.id === Number(r.about));
    if (named) return named;
    if (world.links[r.target]) return here.at(-1); // a road is simply usable or not
    const active = here.filter((f) => ACTIVE.has(f.status));
    if (r.state === 'ok') return active.length === 1 ? active[0] : here.find((f) => f.status === 'clear');
    // One open problem at a place: a second report there is about the same thing (a confirmation, or the same caller again).
    return active.length === 1 ? active[0] : active.find((f) => f.votes[from] === 'bad');
  }

  function report(from, r) {
    if (!['bad', 'ok'].includes(r.state) || !(world.places[r.target] || world.links[r.target])) return null;
    join(from);
    const summary = String(r.summary || '').trim().slice(0, 160) || `Problem at ${targetName(r.target)}`;
    let f = findFact(r, from);
    if (!f) {
      f = { id: nextId++, target: r.target, summary, votes: {}, told: [], asked: [], status: null, wasBad: false, override: null, by: from, at: now(), changedAt: now() };
      s.facts.push(f);
    }
    if (f.override && f.votes[from] !== r.state) f.override = null; // new evidence reopens a manual decision
    if (r.state === 'bad' && !ACTIVE.has(f.status)) { f.summary = summary; f.by = from; }
    if (r.state === 'bad') f.wasBad = true;
    f.votes[from] = r.state;
    settle(f, from);
    return f;
  }

  function settle(f, from = null) {
    const before = f.status;
    f.status = computeStatus(f);
    if (f.status === 'confirmed') f.wasConfirmed = true;
    if (f.status === before) return;
    f.changedAt = now();
    log('fact', `${f.summary} (${f.status})`, { factId: f.id, from });
    announce(f, from);
    proposeRescues();
  }

  const uses = (t, target) => t.to === target || t.route?.links.includes(target) ||
    (world.places[target] && t.route && world.touches(t.route, target) && person(t.helper).location !== target);

  function announce(f, from) {
    if (f.status === 'clear') return;
    const name = targetName(f.target);
    const lead = {
      unconfirmed: `Unconfirmed report: ${f.summary}.`,
      confirmed: `Now confirmed: ${f.summary}.`,
      disputed: `People disagree about this report: ${f.summary}. Please avoid ${name} until we know more.`,
      false: `Correction: an earlier report about ${name} appears to be wrong. ${name} seems to be fine.`,
    }[f.status];

    const notes = new Map(); // person -> extra instruction
    for (const id of f.told) notes.set(id, '');
    if (ACTIVE.has(f.status)) {
      for (const p of Object.values(s.people)) if (p.location === f.target) notes.set(p.id, world.places[f.target] ? 'Please move away if you can do so safely.' : '');
    }
    for (const t of s.tasks.filter((x) => OPEN_TASK.has(x.status))) {
      const affected = uses(t, f.target) || t.status === 'blocked' || f.status === 'false';
      if (!affected) continue;
      const old = t.route && describe(t.route);
      const wasBlocked = t.status === 'blocked';
      const fresh = routeFor(person(t.helper), t.to);
      if (t.status === 'proposed') { if (fresh) t.route = fresh; else t.status = 'cancelled'; continue; }
      t.route = fresh;
      t.status = fresh ? 'approved' : 'blocked';
      if (!fresh) {
        if (!wasBlocked) {
          notes.set(t.helper, 'There is no safe route right now. Please stop somewhere safe and wait.');
          notes.set(t.person, 'Your helper cannot reach you right now. We are looking for another way.');
        }
      } else if (describe(fresh) !== old) {
        notes.set(t.helper, `Change of plan: ${describe(fresh)}.`);
        notes.set(t.person, `Your helper now needs about ${fresh.minutes} minutes.`);
      } else if (ACTIVE.has(f.status) && uses(t, f.target) && !notes.get(t.helper)) {
        notes.set(t.helper, 'This is on your way, so please take care.');
      }
    }
    const reporterNote = from && notes.get(from);
    for (const [id, note] of notes) {
      if (id === from) continue;
      if (!f.told.includes(id)) f.told.push(id);
      tell(id, `${lead} ${note}`.trim(), { factId: f.id });
    }
    if (reporterNote) tell(from, reporterNote, { factId: f.id });

    if (f.status === 'disputed') {
      for (const id of Object.keys(f.votes)) {
        if (id !== from) tell(id, `Someone else describes ${name} differently. What exactly can you see there yourself?`, { factId: f.id, kind: 'question' });
      }
    }
    if (f.status === 'unconfirmed' || f.status === 'disputed') askWitness(f);
  }

  function askWitness(f) {
    const pick = Object.values(s.people)
      .filter((p) => p.location && !(p.id in f.votes) && !f.asked.includes(p.id))
      .map((p) => ({ id: p.id, d: world.distance(p.location, f.target) }))
      .filter((p) => p.d <= world.reach) // asking someone across the city is pointless
      .sort((a, b) => a.d - b.d || a.id.localeCompare(b.id))[0];
    if (!pick) return;
    f.asked.push(pick.id);
    // Neutral on purpose: don't put the first caller's words in their mouth.
    tell(pick.id, `Can you see ${targetName(f.target)} from where you are? What does it look like right now?`, { factId: f.id, kind: 'question' });
  }

  // The street name wasn't clear. Check with the speaker before telling anyone.
  function clarify(from, r) {
    if (!(world.places[r.target] || world.links[r.target])) return;
    join(from).pending = { ...r, sure: true };
    tell(from, `I want to be sure I heard you right. Did you mean ${targetName(r.target)}?`, { kind: 'question' });
  }

  function override(factId, status) {
    const f = s.facts.find((x) => x.id === Number(factId));
    if (!f || !['confirmed', 'false'].includes(status)) return false;
    f.override = status;
    settle(f);
    return true;
  }

  // ---- people and rescues ----
  function updatePerson(id, u = {}) {
    const p = join(id);
    if (world.places[u.location] && u.location !== p.location) {
      p.location = u.location;
      log('person', `${p.name} is at ${targetName(u.location)}`);
      for (const t of s.tasks.filter((x) => x.helper === id && ['approved', 'blocked'].includes(x.status))) {
        if (t.to === u.location) {
          t.status = 'arrived';
          person(t.person).needs = person(t.person).needs.filter((n) => n !== t.need);
          tell(t.person, `${p.name} has arrived to help you.`, { taskId: t.id, kind: 'task' });
        } else {
          t.route = routeFor(p, t.to);
          t.status = t.route ? 'approved' : 'blocked';
        }
      }
    }
    if (['safe', 'danger'].includes(u.status)) p.status = u.status;
    for (const n of u.needs ?? []) if (NEEDS.includes(n) && !p.needs.includes(n)) { p.needs.push(n); log('person', `${p.name} needs ${n}`); }
    for (const o of u.offers ?? []) if (OFFERS.includes(o) && !p.offers.includes(o)) { p.offers.push(o); log('person', `${p.name} offers ${o}`); }
    if (u.unavailable) withdraw(p);
    s.version++;
    proposeRescues();
  }

  function withdraw(p) {
    p.offers = [];
    log('person', `${p.name} can no longer help`);
    for (const t of s.tasks.filter((x) => x.helper === p.id && OPEN_TASK.has(x.status))) {
      const active = t.status !== 'proposed';
      t.status = 'cancelled';
      if (active) tell(t.person, 'Your helper had to stop. We are looking for someone else.', { taskId: t.id, kind: 'task' });
    }
  }

  function proposeRescues() {
    for (const p of Object.values(s.people)) {
      for (const need of p.needs) {
        if (s.tasks.some((t) => t.person === p.id && t.need === need && ['proposed', 'approved'].includes(t.status))) continue;
        const option = Object.values(s.people)
          .filter((h) => h.id !== p.id && h.offers.some((o) => OFFER_FOR[need].includes(o)) &&
            !s.tasks.some((t) => t.helper === h.id && OPEN_TASK.has(t.status)) &&
            !s.tasks.some((t) => t.helper === h.id && t.person === p.id && t.need === need && t.status === 'rejected'))
          .map((h) => ({ h, r: p.location && h.location ? routeFor(h, p.location) : null }))
          .filter((x) => x.r).sort((a, b) => a.r.minutes - b.r.minutes)[0];
        if (!option) continue;
        s.tasks.push({ id: nextId++, helper: option.h.id, person: p.id, need, to: p.location, route: option.r, status: 'proposed' });
        log('task', `Proposed: ${option.h.name} helps ${p.name}`);
      }
    }
  }

  function decide(taskId, approve) {
    const t = s.tasks.find((x) => x.id === Number(taskId));
    if (!t || t.status !== 'proposed') return false;
    t.status = approve ? 'approved' : 'rejected';
    const h = person(t.helper), p = person(t.person);
    log('task', `${approve ? 'Approved' : 'Rejected'}: ${h.name} helps ${p.name}`);
    if (approve) {
      for (const o of s.tasks) if (o !== t && o.person === t.person && o.need === t.need && o.status === 'blocked') {
        o.status = 'cancelled';
        tell(o.helper, `You can stand down. Someone else is now helping ${p.name}.`, { taskId: o.id, kind: 'task' });
      }
      const job = t.need === 'medical' ? `Please give medical help to ${p.name}` : t.need === 'security' ? `Please go to ${p.name} and keep people safe` : `Please pick up ${p.name}`;
      tell(t.helper, `${job} at ${targetName(t.to)}: ${describe(t.route)}.`, { taskId: t.id, kind: 'task' });
      tell(t.person, `${h.name} is coming to help you, in about ${t.route.minutes} minutes.`, { taskId: t.id, kind: 'task' });
    } else proposeRescues();
    return true;
  }

  // Extra people Grok thinks should know. They can inform, never assign.
  function notify(from, to, text, factId) {
    const f = s.facts.find((x) => x.id === factId);
    if (!person(to) || to === from || !f || !ACTIVE.has(f.status) || f.told.includes(to)) return;
    f.told.push(to);
    tell(to, `${f.status === 'confirmed' ? 'Confirmed' : 'Unconfirmed'} report: ${String(text).slice(0, 200)}`, { factId });
  }

  // Places nobody has talked about: ask whoever is closest.
  function askAboutGaps() {
    const busy = new Set(s.messages.filter((m) => !m.deliveredAt && m.kind === 'question').map((m) => m.to));
    let asked = 0;
    for (const id of Object.keys(world.places)) {
      if (s.facts.some((f) => f.target === id) || Object.values(s.people).some((p) => p.location === id && p.lastSeen)) continue;
      const p = Object.values(s.people).filter((x) => x.location && !busy.has(x.id))
        .sort((a, b) => world.distance(a.location, id) - world.distance(b.location, id))[0];
      if (!p) break;
      busy.add(p.id);
      asked++;
      tell(p.id, `We have heard nothing from ${targetName(id)}. Do you know anything about it?`, { kind: 'question' });
    }
    return asked;
  }

  // Only a person on the screen can do this: tell every caller about a report, not just the people it affects.
  function tellEveryone(factId) {
    const f = s.facts.find((x) => x.id === Number(factId));
    if (!f || !ACTIVE.has(f.status)) return false;
    const name = targetName(f.target);
    const text = f.status === 'disputed'
      ? `Announcement for everyone: there may be a problem at ${name}. Please avoid ${name} until we know more.`
      : `Announcement for everyone: ${f.status === 'confirmed' ? '' : 'unconfirmed report: '}${f.summary}. Please stay away from ${name}.`;
    for (const p of Object.values(s.people)) {
      if (!f.told.includes(p.id)) f.told.push(p.id);
      tell(p.id, text, { factId: f.id, kind: 'broadcast' });
    }
    log('fact', `Told everyone: ${f.summary}`, { factId: f.id });
    return true;
  }

  // Skips ahead to the interesting part: the van is already on its way to the flats.
  function presetRescue() {
    for (const id of Object.keys(world.people)) join(id);
    if (world.preset) { // a venue lists who is on duty; nothing has happened yet
      for (const [id, offers] of Object.entries(world.preset.offers ?? {})) updatePerson(id, { offers });
      for (const m of s.messages) m.deliveredAt = now();
      return;
    }
    updatePerson('2', { offers: ['vehicle'] });
    updatePerson('3', { needs: ['evacuation'], status: 'danger' });
    decide(s.tasks.at(-1).id, true);
    for (const m of s.messages) m.deliveredAt = now();
  }

  return { state: s, world, join, report, clarify, updatePerson, collect, decide, override, notify, askAboutGaps, presetRescue, tellEveryone, route, describe, targetName };
}
