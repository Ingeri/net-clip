# NetClip v0

NetClip is a small, browser-based pasteboard for sharing text between devices. It discovers peers in a room and transfers clips over WebRTC data channels.

## Features

- **Automatic same-network discovery:** peers are grouped using the public-facing IP address observed by the peer directory. The returned room key is a shortened SHA-256 hash, displayed as `lan-<hash>`.
- **Network sharing:** choose **Everyone** to send a clip to all connected peers in the current room.
- **Private sharing:** choose a connected device to send a clip only to that device over its WebRTC data channel.
- **Custom room codes:** connect peers across hotspots or VPNs by entering the same optional room code on each device. A room code groups peers; it is not a password.
- **Responsive split-pane UI:** browse conversations, search for devices, and view separate network or direct clip histories.
- **Clipboard fallbacks:** use the global `Ctrl+V` / `⌘V` paste listener, the browser clipboard button where permitted, or type/paste in the manual composer.

## Tech stack

- Next.js App Router
- React and TypeScript
- Tailwind CSS
- PeerJS and WebRTC `RTCDataChannel`

## Local development

Requirements: Node.js and npm versions supported by the installed Next.js release.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Test on a local network

Start the development server so devices on the same LAN can reach it:

```bash
npx next dev -H 0.0.0.0 -p 3000
```

Find the host computer's LAN address, then open `http://<LAN-IP>:3000` on the other devices. Allow the development server through the host firewall if needed. Keep the page open on each device while connecting. If the devices appear under different network addresses (for example, because of a hotspot or VPN), enter the same optional custom room code on each device.

Some browsers restrict direct clipboard API access on plain HTTP LAN addresses. The page also supports normal paste events and manual text sending, which do not depend on the clipboard read API.

## Deploy to Vercel

1. Push the repository to GitHub and import it from the [Vercel dashboard](https://vercel.com/new).
2. Keep the detected Next.js framework settings, install command (`npm install`), and build command (`npm run build`). No environment variables are required for the default PeerJS setup.
3. Deploy, then open the generated HTTPS URL on each device. HTTPS enables browser clipboard permissions where supported.

**Peer directory deployment note:** `/api/peers` currently uses an in-memory map with a 15-second stale-peer timeout. That is suitable for local development and a single warm process, but Vercel serverless instances can have separate, temporary memory. For reliable discovery across instances or cold starts, replace this store with a shared service such as Redis before relying on the deployment for groups.

## Privacy notes

Clipboard contents are sent peer-to-peer over WebRTC and are not submitted to `/api/peers`. The directory handles peer IDs, device names, and last-seen timestamps for discovery. Automatic room IDs are hashes of the request address observed by the server; custom room codes are not secrets or authentication. Use care when sharing sensitive information.

## License

NetClip is released under the **GNU General Public License v3.0 (GPL-3.0)**. See the [LICENSE](LICENSE) file for the full license text.
