'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import type Peer from 'peerjs';
import type { DataConnection } from 'peerjs';
import { ClipboardPaste, Copy, Check, Wifi, Users, Send, Menu } from 'lucide-react';

interface ClipItem {
  id: string;
  sender: string;
  text: string;
  timestamp: string;
  isSelf: boolean;
  scope: 'network' | 'direct';
  recipientName?: string;
  peerId?: string;
}

interface ActivePeer {
  peerId: string;
  name: string;
}

const ADJECTIVES = ['Swift', 'Neon', 'Cyber', 'Solar', 'Pixel', 'Silent'];
const NOUNS = ['Fox', 'Falcon', 'Node', 'Spark', 'Wolf', 'Core'];

function generateDeviceName() {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  return `${adj} ${noun}`;
}

export default function NetClipPage() {
  const [deviceName, setDeviceName] = useState('');
  const [myPeerId, setMyPeerId] = useState<string | null>(null);
  const [roomKey, setRoomKey] = useState<string>('Detecting network...');
  const [customRoom, setCustomRoom] = useState('');
  const [connectedCount, setConnectedCount] = useState(0);
  const [activePeers, setActivePeers] = useState<ActivePeer[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<'all' | string>('all');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [clips, setClips] = useState<ClipItem[]>([]);
  const [manualText, setManualText] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const peerRef = useRef<Peer | null>(null);
  const connectionsRef = useRef<Map<string, DataConnection>>(new Map());
  const peerNamesRef = useRef<Map<string, string>>(new Map());
  const deviceNameRef = useRef(deviceName);
  const myPeerIdRef = useRef<string | null>(null);
  const selectedTargetRef = useRef<'all' | string>('all');

  const syncActivePeers = useCallback(() => {
    const connected = Array.from(connectionsRef.current?.entries() ?? [])
      .filter(([, conn]) => conn.open)
      .map(([peerId]) => ({ peerId, name: peerNamesRef.current.get(peerId) || 'Unknown device' }));
    setActivePeers(connected);
    setConnectedCount(connected.length);
  }, []);

  // Broadcast text to all connected peers on the same network
  const broadcastClip = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      const directPeer = selectedTarget !== 'all'
        ? activePeers.find((peer) => peer.peerId === selectedTarget)
        : undefined;
      if (selectedTarget !== 'all' && !directPeer) return;
      const payload: Omit<ClipItem, 'isSelf'> & { recipientPeerId?: string } = {
        id: crypto.randomUUID(),
        sender: deviceNameRef.current,
        text: trimmed,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        scope: directPeer ? 'direct' : 'network',
        ...(directPeer ? { recipientName: directPeer.name, peerId: directPeer.peerId, recipientPeerId: directPeer.peerId } : {}),
      };

      const { recipientPeerId, ...displayPayload } = payload;

      // Add to our own screen immediately
      setClips((prev) => [{ ...displayPayload, isSelf: true }, ...prev]);

      // Send over WebRTC data channels to all peers
      const connections = connectionsRef.current;
      const targets = directPeer
        ? [[directPeer.peerId, connections?.get(directPeer.peerId)] as const]
        : Array.from(connections?.entries() ?? []);
      targets.forEach(([peerId, conn]) => {
        if (conn?.open && (payload.scope !== 'direct' || peerId === recipientPeerId)) {
          try {
            conn.send(payload);
          } catch (error) {
            console.error('Unable to send clip to peer:', error);
          }
        }
      });
    },
    [activePeers, selectedTarget]
  );

  // Wire up incoming/outgoing WebRTC data channels
  const setupConnection = useCallback((conn: DataConnection) => {
    const connections = connectionsRef.current;
    if (!connections) {
      conn.close();
      return;
    }
    const existing = connections.get(conn.peer);
    if (existing && existing !== conn) {
      conn.close();
      return;
    }
    connections.set(conn.peer, conn);
    conn.on('open', () => {
      syncActivePeers();
    });

    conn.on('data', (raw: unknown) => {
      if (!raw || typeof raw !== 'object') return;
      const data = raw as Partial<Omit<ClipItem, 'isSelf'>> & { recipientPeerId?: unknown };
      const addressedToThisPeer = data.scope !== 'direct' || data.recipientPeerId === myPeerIdRef.current;
      if (addressedToThisPeer && typeof data.id === 'string' && typeof data.text === 'string' && typeof data.sender === 'string' && typeof data.timestamp === 'string' && (data.scope === 'network' || data.scope === 'direct')) {
        const incoming: Omit<ClipItem, 'isSelf'> = {
          id: data.id,
          text: data.text,
          sender: data.sender,
          timestamp: data.timestamp,
          scope: data.scope,
          ...(data.scope === 'direct' ? { recipientName: data.sender, peerId: conn.peer } : {}),
        };
        setClips((prev) => {
          if (prev.some((item) => item.id === incoming.id)) return prev;
          return [{ ...incoming, isSelf: false }, ...prev];
        });
      }
    });

    const cleanup = () => {
      const current = connectionsRef.current;
      if (current?.get(conn.peer) === conn) {
        current.delete(conn.peer);
        if (selectedTargetRef.current === conn.peer) {
          selectedTargetRef.current = 'all';
          setSelectedTarget('all');
        }
        syncActivePeers();
      }
    };

    conn.on('close', cleanup);
    conn.on('error', cleanup);
  }, [syncActivePeers]);

  // Initialize PeerJS (dynamic import to avoid SSR window error)
  useEffect(() => {
    let savedName: string;
    try {
      savedName = sessionStorage.getItem('netclip-name') || generateDeviceName();
      sessionStorage.setItem('netclip-name', savedName);
    } catch {
      savedName = generateDeviceName();
    }
    const nameTimer = window.setTimeout(() => {
      deviceNameRef.current = savedName;
      setDeviceName(savedName);
    }, 0);

    let peerInstance: Peer | null = null;
    let cancelled = false;
    const connections = connectionsRef.current;
    const peerNames = peerNamesRef.current;

    void import('peerjs').then(({ default: PeerClass }) => {
      if (cancelled) return;
      const instance = new PeerClass({
        config: {
          iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
        },
      });

      peerInstance = instance;
      peerRef.current = instance;

      instance.on('open', (id) => {
        myPeerIdRef.current = id;
        setMyPeerId(id);
      });

      instance.on('connection', (conn) => {
        // The lower peer ID is the sole initiator for each pair.
        if (myPeerIdRef.current && myPeerIdRef.current > conn.peer) setupConnection(conn);
        else conn.close();
      });
    }).catch((error: unknown) => console.error('Unable to initialize PeerJS:', error));

    return () => {
      cancelled = true;
      window.clearTimeout(nameTimer);
      connections.forEach((conn) => conn.close());
      connections.clear();
      peerNames.clear();
      myPeerIdRef.current = null;
      peerRef.current = null;
      peerInstance?.destroy();
    };
  }, [setupConnection]);

  // Heartbeat to discover peers on the same Wi-Fi/router
  useEffect(() => {
    if (!myPeerId || !deviceName) return;

    const discoverPeers = async () => {
      try {
        const res = await fetch('/api/peers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            peerId: myPeerId,
            name: deviceName,
            customRoom: customRoom.trim() || undefined,
          }),
        });

        if (!res.ok) throw new Error(`Peer discovery failed (${res.status})`);
        const data: { roomKey?: string; peers?: Array<{ peerId: string; name?: string }> } = await res.json();
        if (data.roomKey) setRoomKey(data.roomKey);

        // Connect to any new peers we aren't connected to yet
        if (Array.isArray(data.peers) && peerRef.current) {
          for (const remote of data.peers) {
            if (typeof remote.peerId === 'string' && typeof remote.name === 'string') {
              peerNamesRef.current.set(remote.peerId, remote.name);
            }
            if (myPeerId < remote.peerId && !connectionsRef.current?.has(remote.peerId)) {
              const conn = peerRef.current.connect(remote.peerId, { reliable: true });
              setupConnection(conn);
            }
          }
          syncActivePeers();
        }
      } catch (err) {
        console.error('Peer discovery error:', err);
      }
    };

    discoverPeers();
    const interval = setInterval(discoverPeers, 4000);
    return () => clearInterval(interval);
  }, [myPeerId, deviceName, customRoom, setupConnection, syncActivePeers]);

  // Global Ctrl+V / Cmd+V listener
  useEffect(() => {
    const handleGlobalPaste = (e: ClipboardEvent) => {
      // Ignore if user is typing directly inside the manual textarea
      if (document.activeElement?.tagName === 'TEXTAREA' || document.activeElement?.tagName === 'INPUT') {
        return;
      }
      const pasted = e.clipboardData?.getData('text');
      if (pasted) {
        broadcastClip(pasted);
      }
    };

    window.addEventListener('paste', handleGlobalPaste);
    return () => window.removeEventListener('paste', handleGlobalPaste);
  }, [broadcastClip]);

  const handleClipboardButton = async () => {
    try {
      if (!navigator.clipboard?.readText) throw new Error('Clipboard API unavailable');
      const text = await navigator.clipboard.readText();
      if (text) broadcastClip(text);
    } catch {
      alert('Clipboard access is unavailable here. Tap the text box, paste, then send manually.');
    }
  };

  const handleCopy = async (item: ClipItem) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
      await navigator.clipboard.writeText(item.text);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      alert('Clipboard access is unavailable here. Select and copy the text manually.');
    }
  };

  const selectTarget = (target: 'all' | string) => {
    selectedTargetRef.current = target;
    setSelectedTarget(target);
    setMobileSidebarOpen(false);
  };

  const currentPeer = activePeers.find((peer) => peer.peerId === selectedTarget);
  const isConversationConnected = selectedTarget === 'all' ? connectedCount > 0 : Boolean(currentPeer);
  const conversationClips = clips.filter((clip) => selectedTarget === 'all'
    ? clip.scope === 'network'
    : clip.scope === 'direct' && clip.peerId === selectedTarget);

  return (
    <main className="min-h-screen bg-[#1a051d] p-4 text-white sm:p-6">
      <div className="mx-auto grid min-h-[calc(100vh-2rem)] w-full max-w-7xl grid-cols-1 gap-4 lg:min-h-[calc(100vh-3rem)] lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="flex flex-col gap-5 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
          <header className="border-b border-white/10 pb-4">
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
              <Wifi className="text-[#ff5f1f]" /> NetClip
            </h1>
            <p className="mt-3 text-sm text-white/60">Your device</p>
            <p className="font-semibold text-[#ff5f1f]">{deviceName || 'Connecting…'}</p>
            <p className="mt-3 text-xs text-white/50">Current room</p>
            <code className="break-all rounded bg-white/10 px-2 py-1 text-xs">{roomKey}</code>
          </header>

          <div>
            <label htmlFor="custom-room" className="mb-2 block text-xs font-medium text-white/60">Optional room code</label>
            <input
              id="custom-room"
              type="text"
              value={customRoom}
              onChange={(event) => setCustomRoom(event.target.value)}
              placeholder="Hotspot or VPN room"
              className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white focus:border-[#ff5f1f] focus:outline-none"
            />
          </div>

          <nav aria-label="Conversations" className="space-y-2">
            <button
              type="button"
              onClick={() => selectTarget('all')}
              aria-current={selectedTarget === 'all' ? 'page' : undefined}
              className={`flex w-full items-center justify-between rounded-xl border px-3 py-3 text-left transition ${selectedTarget === 'all' ? 'border-[#ff5f1f]/50 bg-[#ff5f1f]/10' : 'border-transparent bg-white/5 hover:bg-white/10'}`}
            >
              <span className="flex items-center gap-3">
                <Users className="h-4 w-4 text-[#ff5f1f]" />
                <span><span className="block font-medium">Everyone</span><span className="text-xs text-white/50">Network</span></span>
              </span>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs">{connectedCount}</span>
            </button>
            {activePeers.map((peer) => (
              <button
                type="button"
                key={peer.peerId}
                onClick={() => selectTarget(peer.peerId)}
                aria-current={selectedTarget === peer.peerId ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition ${selectedTarget === peer.peerId ? 'border-[#ff5f1f]/50 bg-[#ff5f1f]/10' : 'border-transparent bg-white/5 hover:bg-white/10'}`}
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.55)]" aria-label="Connected" />
                <span className="min-w-0 flex-1 truncate font-medium">{peer.name}</span>
                <span className="text-[10px] uppercase tracking-wide text-emerald-300/80">Online</span>
              </button>
            ))}
            {activePeers.length === 0 && (
              <p className="px-3 py-3 text-xs text-white/40">No other devices connected yet.</p>
            )}
          </nav>
          <div className="mt-auto flex items-center gap-2 border-t border-white/10 pt-4 text-xs text-white/50">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> {connectedCount} connected {connectedCount === 1 ? 'device' : 'devices'}
          </div>
        </aside>

        <section className="flex min-h-[70vh] min-w-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.025]">
          <header className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold">
                {selectedTarget === 'all' ? 'Everyone on Network' : `Direct with ${currentPeer?.name ?? 'device'}`}
              </h2>
              <p className="mt-1 flex items-center gap-2 text-xs text-white/50">
                <span className={`h-2 w-2 rounded-full ${isConversationConnected ? 'bg-emerald-400' : 'bg-white/30'}`} />
                {selectedTarget === 'all' ? `${connectedCount} connected` : isConversationConnected ? 'Connected · Private 1-to-1' : 'Disconnected'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMobileSidebarOpen((open) => !open)}
              className="rounded-lg bg-white/10 p-2 text-white/80 hover:bg-white/20 lg:hidden"
              aria-label="Toggle device list"
              aria-expanded={mobileSidebarOpen}
            >
              <Menu className="h-5 w-5" />
            </button>
          </header>

          {mobileSidebarOpen && (
            <div className="border-b border-white/10 bg-black/20 p-3 lg:hidden">
              <p className="mb-2 px-2 text-xs text-white/50">Switch conversation</p>
              <button type="button" onClick={() => selectTarget('all')} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-white/10">Everyone · {connectedCount}</button>
              {activePeers.map((peer) => (
                <button type="button" key={peer.peerId} onClick={() => selectTarget(peer.peerId)} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-white/10">● {peer.name}</button>
              ))}
            </div>
          )}

          <section className="border-b border-white/10 bg-white/[0.025] p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-white/70">
                Paste anywhere with <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-xs">Ctrl+V</kbd> / <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-xs">⌘V</kbd>
              </span>
              <button type="button" onClick={handleClipboardButton} className="flex items-center gap-2 rounded-xl bg-[#ff5f1f] px-4 py-2 font-medium transition hover:bg-[#ff5f1f]/90">
                <ClipboardPaste className="h-4 w-4" /> Paste from Clipboard
              </button>
            </div>
            <div className="flex gap-2">
              <textarea
                rows={2}
                value={manualText}
                onChange={(event) => setManualText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                    broadcastClip(manualText);
                    setManualText('');
                  }
                }}
                placeholder={selectedTarget === 'all' ? 'Type or paste a message for everyone…' : `Type or paste a private message to ${currentPeer?.name ?? 'this device'}…`}
                className="w-full resize-y rounded-xl border border-white/10 bg-black/30 p-3 text-sm focus:border-[#ff5f1f] focus:outline-none"
              />
              <button type="button" onClick={() => { broadcastClip(manualText); setManualText(''); }} className="flex items-center justify-center rounded-xl bg-white/10 px-4 transition hover:bg-white/20" title="Send" aria-label="Send">
                <Send className="h-4 w-4" />
              </button>
            </div>
          </section>

          <section className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-5" aria-label="Conversation feed">
            {conversationClips.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 py-16 text-center text-white/40">
                {selectedTarget === 'all' ? 'Shared network clips will appear here.' : 'Private clips with this device will appear here.'}
              </div>
            ) : conversationClips.map((item) => (
              <article key={item.id} className="flex items-start justify-between gap-4 rounded-2xl border border-white/10 bg-white/5 p-4">
                <div className="min-w-0 space-y-2 overflow-hidden">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-white/50">
                    <span className={item.isSelf ? 'font-medium text-[#ff5f1f]' : 'font-medium text-emerald-400'}>{item.isSelf ? `${item.sender} (You)` : item.sender}</span>
                    <span>•</span><span>{item.timestamp}</span>
                    <span className={`rounded-full px-2 py-0.5 font-medium ${item.scope === 'direct' ? 'bg-[#ff5f1f]/20 text-[#ff9a70]' : 'bg-white/10 text-white/70'}`}>
                      {item.scope === 'direct' ? item.isSelf ? `Private to ${item.recipientName ?? 'device'}` : 'Private to You' : 'Network'}
                    </span>
                  </div>
                  <pre className="whitespace-pre-wrap break-words font-sans text-sm text-white/90">{item.text}</pre>
                </div>
                <button type="button" onClick={() => handleCopy(item)} className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs transition hover:bg-white/20">
                  {copiedId === item.id ? <><Check className="h-3.5 w-3.5 text-emerald-400" /> Copied</> : <><Copy className="h-3.5 w-3.5" /> Copy</>}
                </button>
              </article>
            ))}
          </section>
        </section>
      </div>
    </main>
  );
}
