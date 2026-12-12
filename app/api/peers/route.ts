import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';

// In-memory store: networkHash -> Map<peerId, { name, lastSeen }>
// Note: Works great for single-region Vercel functions; upgrade to Upstash Redis for heavy traffic.
const networks = new Map<string, Map<string, { name: string; lastSeen: number }>>();

const PEER_TTL_MS = 15_000; // Remove inactive tabs after 15 seconds

function getNetworkId(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : '127.0.0.1';
  // Hash IP so raw IP addresses are never exposed to clients
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 12);
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  const { peerId, name, customRoom } = body as {
    peerId?: unknown;
    name?: unknown;
    customRoom?: unknown;
  };
  if (typeof peerId !== 'string' || peerId.length === 0 || peerId.length > 256) {
    return NextResponse.json({ error: 'Missing peerId' }, { status: 400 });
  }

  const normalizedRoom = typeof customRoom === 'string' ? customRoom.trim().toLowerCase() : '';
  if (normalizedRoom.length > 64) {
    return NextResponse.json({ error: 'customRoom must be 64 characters or fewer' }, { status: 400 });
  }
  // Allow custom room override (useful if testing across VPNs/mobile data).
  const roomKey = normalizedRoom ? `room-${normalizedRoom}` : `lan-${getNetworkId(req)}`;
  const now = Date.now();

  let roomPeers = networks.get(roomKey);
  if (!roomPeers) {
    roomPeers = new Map();
    networks.set(roomKey, roomPeers);
  }
  const safeName = typeof name === 'string' ? name.trim().slice(0, 64) : '';
  roomPeers.set(peerId, { name: safeName || 'Anonymous Device', lastSeen: now });

  // Clean up stale peers & collect active ones
  const activePeers: { peerId: string; name: string }[] = [];
  for (const [id, info] of roomPeers.entries()) {
    if (now - info.lastSeen > PEER_TTL_MS) {
      roomPeers.delete(id);
    } else if (id !== peerId) {
      activePeers.push({ peerId: id, name: info.name });
    }
  }

  return NextResponse.json({
    roomKey,
    peers: activePeers,
  });
}
