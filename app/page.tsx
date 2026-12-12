'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import type Peer from 'peerjs';
import type { DataConnection } from 'peerjs';
import { ClipboardPaste, Copy, Check, Wifi, Users, Send } from 'lucide-react';

interface ClipItem {
  id: string;
  sender: string;
  text: string;
  timestamp: string;
  isSelf: boolean;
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
  const [clips, setClips] = useState<ClipItem[]>([]);
  const [manualText, setManualText] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const peerRef = useRef<Peer | null>(null);
  const connectionsRef = useRef<Map<string, DataConnection>>(new Map());
  const deviceNameRef = useRef(deviceName);
  const myPeerIdRef = useRef<string | null>(null);

  // Broadcast text to all connected peers on the same network
  const broadcastClip = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      const payload = {
        id: crypto.randomUUID(),
        sender: deviceNameRef.current,
        text: trimmed,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      // Add to our own screen immediately
      setClips((prev) => [{ ...payload, isSelf: true }, ...prev]);

      // Send over WebRTC data channels to all peers
      connectionsRef.current?.forEach((conn) => {
        if (conn.open) {
          try {
            conn.send(payload);
          } catch (error) {
            console.error('Unable to send clip to peer:', error);
          }
        }
      });
    },
    []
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
      if (connectionsRef.current?.get(conn.peer) === conn) {
        setConnectedCount(connectionsRef.current.size);
      }
    });

    conn.on('data', (raw: unknown) => {
      if (!raw || typeof raw !== 'object') return;
      const data = raw as Partial<Omit<ClipItem, 'isSelf'>>;
      if (typeof data.id === 'string' && typeof data.text === 'string' && typeof data.sender === 'string' && typeof data.timestamp === 'string') {
        const incoming: Omit<ClipItem, 'isSelf'> = {
          id: data.id,
          text: data.text,
          sender: data.sender,
          timestamp: data.timestamp,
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
        setConnectedCount(current.size);
      }
    };

    conn.on('close', cleanup);
    conn.on('error', cleanup);
  }, []);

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
            if (myPeerId < remote.peerId && !connectionsRef.current?.has(remote.peerId)) {
              const conn = peerRef.current.connect(remote.peerId, { reliable: true });
              setupConnection(conn);
            }
          }
        }
      } catch (err) {
        console.error('Peer discovery error:', err);
      }
    };

    discoverPeers();
    const interval = setInterval(discoverPeers, 4000);
    return () => clearInterval(interval);
  }, [myPeerId, deviceName, customRoom, setupConnection]);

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

  return (
    <main className="min-h-screen bg-[#1a051d] text-white p-6 flex flex-col items-center">
      <div className="w-full max-w-2xl space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <Wifi className="text-[#ff5f1f]" /> NetClip
            </h1>
            <p className="text-xs text-white/60 mt-1">
              You are <span className="text-[#ff5f1f] font-semibold">{deviceName}</span> • Room:{' '}
              <code className="bg-white/10 px-1.5 py-0.5 rounded">{roomKey}</code>
            </p>
          </div>

          <div className="flex items-center gap-2 bg-white/5 border border-white/10 px-3 py-1.5 rounded-full text-sm">
            <Users className="w-4 h-4 text-[#ff5f1f]" />
            <span>
              {connectedCount} {connectedCount === 1 ? 'device' : 'devices'} connected
            </span>
          </div>
        </header>

        {/* Paste Controls */}
        <section className="bg-white/5 backdrop-blur-md border border-white/10 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-white/80">
              Press <kbd className="bg-white/10 px-1.5 py-0.5 rounded text-xs">Ctrl+V</kbd> anywhere or tap Paste
            </span>
            <button
              onClick={handleClipboardButton}
              className="flex items-center gap-2 bg-[#ff5f1f] hover:bg-[#ff5f1f]/90 text-white font-medium px-4 py-2 rounded-xl transition cursor-pointer"
            >
              <ClipboardPaste className="w-4 h-4" /> Paste from Clipboard
            </button>
          </div>

          <div className="flex gap-2">
            <textarea
              rows={2}
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder="Or type / paste text here to send to devices on this network..."
              className="w-full bg-black/30 border border-white/10 rounded-xl p-3 text-sm focus:outline-none focus:border-[#ff5f1f]"
            />
            <button
              onClick={() => {
                broadcastClip(manualText);
                setManualText('');
              }}
              className="bg-white/10 hover:bg-white/20 px-4 rounded-xl flex items-center justify-center transition cursor-pointer"
              title="Send"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>

          {/* Optional manual room override */}
          <div className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={customRoom}
              onChange={(e) => setCustomRoom(e.target.value)}
              placeholder="Optional room code (if on hotspot/VPN)"
              className="bg-black/20 border border-white/10 rounded-lg px-3 py-1 text-xs text-white/80 focus:outline-none focus:border-[#ff5f1f] w-64"
            />
          </div>
        </section>

        {/* Live Feed */}
        <section className="space-y-3">
          {clips.length === 0 ? (
            <div className="text-center py-12 text-white/40 border border-dashed border-white/10 rounded-2xl">
              Open this page on another device on the same Wi-Fi and paste something!
            </div>
          ) : (
            clips.map((item) => (
              <div
                key={item.id}
                className="bg-white/5 border border-white/10 rounded-2xl p-4 flex items-start justify-between gap-4"
              >
                <div className="space-y-1 overflow-hidden">
                  <div className="flex items-center gap-2 text-xs text-white/50">
                    <span className={item.isSelf ? 'text-[#ff5f1f] font-medium' : 'text-emerald-400 font-medium'}>
                      {item.isSelf ? `${item.sender} (You)` : item.sender}
                    </span>
                    <span>•</span>
                    <span>{item.timestamp}</span>
                  </div>
                  <pre className="text-sm whitespace-pre-wrap break-words font-sans text-white/90">{item.text}</pre>
                </div>

                <button
                  onClick={() => handleCopy(item)}
                  className="shrink-0 flex items-center gap-1.5 bg-white/10 hover:bg-white/20 px-3 py-1.5 rounded-lg text-xs transition cursor-pointer"
                >
                  {copiedId === item.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copy
                    </>
                  )}
                </button>
              </div>
            ))
          )}
        </section>
      </div>
    </main>
  );
}
