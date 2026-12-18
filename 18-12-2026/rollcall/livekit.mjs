// LiveKit join tokens for the browser phone, so callers can talk to Percept-1 (Mazed) in a LiveKit room.
// Needs LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET in .env. The secret never leaves this laptop.

import { createHmac, randomBytes } from 'node:crypto';

const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');

export function livekitReady(env = process.env) {
  return Boolean(env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET);
}

// One room per call: "rollcall-<caller>-<random>". The agent reads the caller number from the room name.
export function makeJoin(caller, env = process.env, minutes = 120) {
  if (!livekitReady(env)) return null;
  const now = Math.floor(Date.now() / 1000);
  const room = `rollcall-${caller}-${randomBytes(3).toString('hex')}`;
  const identity = `caller-${caller}-${randomBytes(2).toString('hex')}`;
  const claims = {
    iss: env.LIVEKIT_API_KEY,
    sub: identity,
    name: `Caller ${caller}`,
    nbf: now - 10,
    exp: now + minutes * 60,
    attributes: { 'rollcall.caller': String(caller) },
    video: { room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true },
    // Ask LiveKit to send the ROLLCALL agent into this room.
    roomConfig: { agents: [{ agentName: env.LIVEKIT_AGENT_NAME || 'rollcall' }] },
  };
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64(claims);
  const sig = createHmac('sha256', env.LIVEKIT_API_SECRET).update(`${head}.${body}`).digest('base64url');
  return { url: env.LIVEKIT_URL.trim(), token: `${head}.${body}.${sig}`, room, identity };
}
