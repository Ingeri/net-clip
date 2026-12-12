import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, ClipboardPaste, Code2, ExternalLink, Network, ShieldCheck, Users, Wifi } from 'lucide-react';

export const metadata: Metadata = {
  title: 'About NetClip',
  description: 'How NetClip shares clipboard text between devices and what to know about privacy.',
};

const GITHUB_URL = 'https://github.com/Ingeri/net-clip';

export default function InfoPage() {
  return (
    <main className="min-h-screen bg-[#1a051d] px-4 py-8 text-white sm:px-6 sm:py-12">
      <div className="mx-auto max-w-3xl space-y-8">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
          <div>
            <p className="mb-2 flex items-center gap-2 text-sm font-medium text-[#ff5f1f]"><Wifi className="h-4 w-4" /> NetClip v0</p>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">About NetClip</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-white/60">A small pasteboard for sharing text between connected devices.</p>
          </div>
          <Link href="/" className="inline-flex items-center gap-2 rounded-xl bg-[#ff5f1f] px-4 py-2 text-sm font-medium transition hover:bg-[#ff5f1f]/90"><ArrowLeft className="h-4 w-4" /> Back to pasteboard</Link>
        </header>

        <section className="grid gap-4 sm:grid-cols-2">
          <article className="rounded-2xl border border-white/10 bg-white/5 p-5 sm:col-span-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><Network className="h-5 w-5 text-[#ff5f1f]" /> What NetClip does</h2>
            <p className="mt-3 leading-7 text-white/70">NetClip shares pasted or typed text over WebRTC data channels. Devices discover one another through a lightweight peer directory. By default, the directory groups devices using the public-facing IP address seen by the server and returns a short hashed room key such as <code className="rounded bg-black/30 px-1.5 py-0.5 text-sm">lan-eff8e7ca5066</code>. Devices on networks that appear under different addresses, such as some hotspots or VPNs, can enter the same optional custom room code.</p>
          </article>

          <article className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck className="h-5 w-5 text-[#ff5f1f]" /> Privacy &amp; security</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 leading-6 text-white/70">
              <li>Clipboard text is transferred device-to-device over WebRTC <code>RTCDataChannel</code>; the app does not send clip contents to its peer directory.</li>
              <li>The directory keeps peer IDs, device names, and last-seen times in memory to find peers. Stale entries expire after about 15 seconds.</li>
              <li>Automatic room keys are derived from a hash of the observed network address; the raw address is not included in the room key returned to clients.</li>
              <li>Custom room codes are a way to group peers, not authentication or an access password. Use care when sharing sensitive text or room codes.</li>
            </ul>
          </article>

          <article className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><Users className="h-5 w-5 text-[#ff5f1f]" /> Quick usage</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 leading-6 text-white/70">
              <li>Open NetClip on the devices you want to connect.</li>
              <li>Choose <strong className="text-white">Everyone</strong> to share a clip with connected devices in the room, or choose one device for a private 1-to-1 clip.</li>
              <li>Paste with <kbd className="rounded bg-black/30 px-1.5 py-0.5">Ctrl+V</kbd> / <kbd className="rounded bg-black/30 px-1.5 py-0.5">⌘V</kbd>, use Paste from Clipboard where the browser allows it, or type and send from the composer.</li>
            </ol>
            <p className="mt-4 flex items-center gap-2 text-xs text-white/45"><ClipboardPaste className="h-4 w-4" /> Manual paste and sending are available when clipboard permissions are restricted.</p>
          </article>
        </section>

        <footer className="flex flex-col gap-4 border-t border-white/10 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-white/55">NetClip is open-source software under the GNU General Public License v3.0 (GPL-3.0). See the <a className="text-[#ff8b5d] underline underline-offset-4 hover:text-[#ffb18f]" href="https://www.gnu.org/licenses/gpl-3.0.html">license terms</a> and the <code className="rounded bg-white/10 px-1.5 py-0.5">LICENSE</code> file in the repository.</p>
          <nav className="flex shrink-0 flex-wrap items-center gap-4 text-sm">
            <Link href="/" className="text-white/75 hover:text-white">Pasteboard</Link>
            <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-white/75 hover:text-white"><Code2 className="h-4 w-4" /> GitHub <ExternalLink className="h-3.5 w-3.5" /></a>
          </nav>
        </footer>
      </div>
    </main>
  );
}
