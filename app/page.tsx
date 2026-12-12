'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import Link from 'next/link';
import type Peer from 'peerjs';
import type { DataConnection } from 'peerjs';
import { ArrowLeft, ClipboardPaste, Copy, Check, Info, Menu, Search, Wifi, Users, Send, X, BookOpen, Code2, ExternalLink } from 'lucide-react';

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
  const [mobileConversationOpen, setMobileConversationOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [peerSearch, setPeerSearch] = useState('');
  const [clips, setClips] = useState<ClipItem[]>([]);
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [manualText, setManualText] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const peerRef = useRef<Peer | null>(null);
  const connectionsRef = useRef<Map<string, DataConnection>>(new Map());
  const peerNamesRef = useRef<Map<string, string>>(new Map());
  const deviceNameRef = useRef(deviceName);
  const myPeerIdRef = useRef<string | null>(null);
  const selectedTargetRef = useRef<'all' | string>('all');
  const feedEndRef = useRef<HTMLDivElement | null>(null);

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
        const threadId = data.scope === 'network' ? 'all' : conn.peer;
        if (selectedTargetRef.current !== threadId) {
          setUnreadCounts((prev) => ({ ...prev, [threadId]: (prev[threadId] ?? 0) + 1 }));
        }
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
    setUnreadCounts((prev) => ({ ...prev, [target]: 0 }));
    setMobileConversationOpen(true);
  };

  const filteredPeers = activePeers.filter((peer) => peer.name.toLowerCase().includes(peerSearch.trim().toLowerCase()));

  const currentPeer = activePeers.find((peer) => peer.peerId === selectedTarget);
  const isConversationConnected = selectedTarget === 'all' ? connectedCount > 0 : Boolean(currentPeer);
  const conversationClips = clips.filter((clip) => selectedTarget === 'all'
    ? clip.scope === 'network'
    : clip.scope === 'direct' && clip.peerId === selectedTarget);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [selectedTarget, conversationClips.length]);

  return (
    <main className="flex h-screen w-screen flex-col overflow-hidden bg-[#1a051d] text-white md:flex-row">
      <aside className={`${mobileConversationOpen ? 'hidden md:flex' : 'flex'} ${sidebarCollapsed ? 'md:hidden' : ''} h-full w-full shrink-0 flex-col border-r border-white/10 bg-white/[0.035] md:w-80`}>
        <header className="relative flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-4">
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight"><Wifi className="text-[#ff5f1f]" /> NetClip</h1>
          <button type="button" onClick={() => setInfoOpen((open) => !open)} aria-label="Device and room information" aria-expanded={infoOpen} className="rounded-lg p-2 text-white/70 transition hover:bg-white/10 hover:text-white"><Info className="h-5 w-5" /></button>
          {infoOpen && (
            <section className="absolute left-3 right-3 top-16 z-50 space-y-4 rounded-xl border border-white/10 bg-[#260a2b] p-4 shadow-2xl md:left-3 md:right-auto md:w-72" aria-label="Device and room information">
              <div><p className="text-xs text-white/50">Your device</p><p className="font-medium text-[#ff5f1f]">{deviceName || 'Connecting…'}</p></div>
              <div><p className="text-xs text-white/50">Room</p><code className="break-all text-sm">{roomKey}</code></div>
              <div><label htmlFor="custom-room" className="mb-2 block text-xs font-medium text-white/60">Optional custom room code</label><input id="custom-room" type="text" value={customRoom} onChange={(event) => setCustomRoom(event.target.value)} placeholder="Hotspot or VPN room" className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white focus:border-[#ff5f1f] focus:outline-none" /></div>
              <div className="space-y-1 border-t border-white/10 pt-3">
                <Link href="/info" onClick={() => setInfoOpen(false)} className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-white/80 hover:bg-white/10 hover:text-white"><BookOpen className="h-4 w-4 text-[#ff5f1f]" /> About NetClip</Link>
                <a href="https://github.com/Ingeri/net-clip" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-white/80 hover:bg-white/10 hover:text-white"><Code2 className="h-4 w-4 text-[#ff5f1f]" /> GitHub repository <ExternalLink className="ml-auto h-3.5 w-3.5 text-white/40" /></a>
                <p className="px-2 pt-1"><span className="inline-flex rounded-full border border-[#ff5f1f]/30 bg-[#ff5f1f]/10 px-2 py-1 text-[11px] font-medium text-[#ffb18f]">GNU GPLv3</span></p>
              </div>
            </section>
          )}
        </header>

        <div className="shrink-0 border-b border-white/10 p-3">
          <label htmlFor="peer-search" className="sr-only">Search connected devices</label>
          <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/30 px-3">
            <Search className="h-4 w-4 shrink-0 text-white/40" />
            <input id="peer-search" type="search" value={peerSearch} onChange={(event) => setPeerSearch(event.target.value)} placeholder="Search devices" className="min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none placeholder:text-white/35" />
            {peerSearch && <button type="button" onClick={() => setPeerSearch('')} aria-label="Clear search" className="rounded p-1 text-white/50 hover:text-white"><X className="h-4 w-4" /></button>}
          </div>
        </div>

        <nav aria-label="Conversations" className="flex-1 space-y-1 overflow-y-auto p-3">
          <button type="button" onClick={() => selectTarget('all')} aria-current={selectedTarget === 'all' ? 'page' : undefined} className={`flex w-full items-center justify-between rounded-xl border px-3 py-3 text-left transition ${selectedTarget === 'all' ? 'border-[#ff5f1f]/50 bg-[#ff5f1f]/10' : 'border-transparent bg-white/5 hover:bg-white/10'}`}>
            <span className="flex items-center gap-3"><Users className="h-4 w-4 text-[#ff5f1f]" /><span><span className="block font-medium">Everyone</span><span className="text-xs text-white/50">Network</span></span></span>
            <span className="flex items-center gap-2">{!!unreadCounts.all && <span className="rounded-full bg-[#ff5f1f] px-2 py-0.5 text-xs">{unreadCounts.all}</span>}<span className="rounded-full bg-white/10 px-2 py-0.5 text-xs">{connectedCount}</span></span>
          </button>
          {filteredPeers.map((peer) => (
            <button type="button" key={peer.peerId} onClick={() => selectTarget(peer.peerId)} aria-current={selectedTarget === peer.peerId ? 'page' : undefined} className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition ${selectedTarget === peer.peerId ? 'border-[#ff5f1f]/50 bg-[#ff5f1f]/10' : 'border-transparent bg-white/5 hover:bg-white/10'}`}>
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.55)]" aria-label="Connected" />
              <span className="min-w-0 flex-1 truncate font-medium">{peer.name}</span>
              {!!unreadCounts[peer.peerId] && <span className="rounded-full bg-[#ff5f1f] px-2 py-0.5 text-xs">{unreadCounts[peer.peerId]}</span>}
              <span className="text-[10px] uppercase tracking-wide text-emerald-300/80">Online</span>
            </button>
          ))}
          {filteredPeers.length === 0 && <p className="px-3 py-3 text-xs text-white/40">{activePeers.length ? 'No devices match your search.' : 'No other devices connected yet.'}</p>}
        </nav>
      </aside>

      <section className={`${mobileConversationOpen ? 'flex' : 'hidden md:flex'} h-full min-h-0 min-w-0 flex-1 flex-col`}>
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-3 py-3 sm:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button type="button" onClick={() => setMobileConversationOpen(false)} aria-label="Back to conversations" className="shrink-0 rounded-lg p-2 text-white/70 hover:bg-white/10 md:hidden"><ArrowLeft className="h-5 w-5" /></button>
            <button type="button" onClick={() => setSidebarCollapsed((collapsed) => !collapsed)} aria-label={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'} aria-expanded={!sidebarCollapsed} className="hidden shrink-0 rounded-lg p-2 text-white/70 hover:bg-white/10 md:inline-flex"><Menu className="h-5 w-5" /></button>
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold sm:text-lg">{selectedTarget === 'all' ? 'Everyone on Network' : `Direct with ${currentPeer?.name ?? 'device'}`}</h2>
              <p className="flex items-center gap-2 truncate text-xs text-white/50"><span className={`h-2 w-2 shrink-0 rounded-full ${isConversationConnected ? 'bg-emerald-400' : 'bg-white/30'}`} />{selectedTarget === 'all' ? `${connectedCount} connected` : isConversationConnected ? 'Connected · Private 1-to-1' : 'Disconnected'}</p>
            </div>
          </div>
          <p className="max-w-[36%] shrink truncate text-right text-[10px] text-white/55 sm:max-w-[45%] sm:text-xs">Paste anywhere <kbd className="rounded bg-white/10 px-1 sm:px-1.5">Ctrl+V</kbd> / <kbd className="rounded bg-white/10 px-1 sm:px-1.5">⌘V</kbd></p>
        </header>

        <section className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-5" aria-label="Conversation feed">
          {conversationClips.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 py-16 text-center text-white/40">{selectedTarget === 'all' ? 'Shared network clips will appear here.' : 'Private clips with this device will appear here.'}</div>
          ) : [...conversationClips].reverse().map((item) => (
            <article key={item.id} className={`flex w-full flex-col gap-2 ${item.isSelf ? 'ml-auto items-end' : 'mr-auto items-start'}`}>
              <div className={`max-w-[min(88%,48rem)] rounded-2xl border p-4 ${item.isSelf ? 'border-[#ff5f1f]/30 bg-[#ff5f1f]/15' : 'border-white/10 bg-white/5 backdrop-blur-sm'}`}>
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-white/60">
                  <span className={item.isSelf ? 'font-medium text-[#ff9a70]' : 'font-medium text-emerald-300'}>{item.isSelf ? `${item.sender} (You)` : item.sender}</span>
                  <span>•</span><span>{item.timestamp}</span>
                  <span className={`rounded-full px-2 py-0.5 font-medium ${item.scope === 'direct' ? 'bg-[#ff5f1f]/20 text-[#ffb18f]' : 'bg-white/10 text-white/70'}`}>{item.scope === 'direct' ? item.isSelf ? `Private to ${item.recipientName ?? 'device'}` : 'Private to You' : 'Network'}</span>
                </div>
                <pre className="whitespace-pre-wrap break-words font-sans text-sm text-white/90">{item.text}</pre>
              </div>
              <button type="button" onClick={() => handleCopy(item)} className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs transition hover:bg-white/20">
                {copiedId === item.id ? <><Check className="h-3.5 w-3.5 text-emerald-400" /> Copied</> : <><Copy className="h-3.5 w-3.5" /> Copy</>}
              </button>
            </article>
          ))}
          <div ref={feedEndRef} />
        </section>

        <section className="shrink-0 border-t border-white/10 bg-white/[0.035] p-3 sm:p-4">
          <div className="flex items-end gap-2 rounded-2xl border border-white/10 bg-black/25 p-2">
            <button type="button" onClick={handleClipboardButton} aria-label="Paste from clipboard" title="Paste from Clipboard" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#ff5f1f] text-white transition hover:bg-[#ff5f1f]/90"><ClipboardPaste className="h-5 w-5" /></button>
            <textarea
              rows={2}
              value={manualText}
              onChange={(event) => setManualText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  broadcastClip(manualText);
                  setManualText('');
                }
              }}
              placeholder={selectedTarget === 'all' ? 'Type or paste a message for everyone…' : `Type or paste a private message to ${currentPeer?.name ?? 'this device'}…`}
              className="max-h-32 min-h-10 w-full resize-none bg-transparent p-2 text-sm focus:outline-none"
            />
            <button type="button" onClick={() => { broadcastClip(manualText); setManualText(''); }} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 transition hover:bg-white/20" title="Send" aria-label="Send"><Send className="h-5 w-5" /></button>
          </div>
        </section>
      </section>
    </main>
  );
}
