import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { api } from '../services/api';
import { DemoBanner } from '../components/Layout';

function playGentleChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.25); // A5
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.62);
  } catch {
    // Ignore autoplay blocks
  }
}

export function LobbyDisplayPage() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof api.getLobbyQueue>>>([]);
  const [clock, setClock] = useState(new Date().toLocaleTimeString());
  const [chimeEnabled, setChimeEnabled] = useState(false);
  const prevServingRef = useRef<string>('');

  useEffect(() => {
    const load = async () => {
      const next = await api.getLobbyQueue();
      const sig = next.map((r) => `${r.doctorName}:${r.nowServingToken ?? ''}`).join('|');
      if (prevServingRef.current && prevServingRef.current !== sig && chimeEnabled) {
        playGentleChime();
      }
      prevServingRef.current = sig;
      setRows(next);
    };
    load();
    const queueTimer = window.setInterval(load, 5000);
    const clockTimer = window.setInterval(() => setClock(new Date().toLocaleTimeString()), 1000);
    return () => {
      window.clearInterval(queueTimer);
      window.clearInterval(clockTimer);
    };
  }, [chimeEnabled]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      <DemoBanner />
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 px-8 py-5">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-white">
            Sunrise Care Hospital — OPD Waiting Room Display
          </h1>
          <p className="mt-1 text-base text-slate-300">
            Proceed to the indicated consultation room when your token number appears
          </p>
        </div>

        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => {
              const nextVal = !chimeEnabled;
              setChimeEnabled(nextVal);
              if (nextVal) playGentleChime();
            }}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold ${
              chimeEnabled
                ? 'border-teal-500 bg-teal-900/60 text-teal-200'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {chimeEnabled ? (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            )}
            Token Chime: {chimeEnabled ? 'On' : 'Off'}
          </button>
          <div className="font-mono text-3xl font-bold tabular-nums text-teal-400">{clock}</div>
        </div>
      </header>

      <main className="grid flex-1 gap-6 p-8 md:grid-cols-2 lg:grid-cols-3">
        {rows.map((r) => (
          <div
            key={r.doctorName}
            className="flex flex-col justify-between rounded-2xl border-2 border-slate-800 bg-slate-900 p-6"
          >
            <div>
              <div className="text-sm font-bold uppercase tracking-wider text-teal-400">
                {r.specialty}
              </div>
              <div className="mt-1 font-display text-2xl font-bold text-white">{r.doctorName}</div>
            </div>

            <div className="my-6 rounded-xl border-2 border-teal-700 bg-slate-950 p-6 text-center">
              <div className="text-sm font-semibold uppercase tracking-wide text-teal-300">
                Now Serving Token
              </div>
              <div className="mt-2 font-mono text-7xl font-bold tabular-nums text-white">
                {r.nowServingToken ? `#${r.nowServingToken}` : '—'}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-base text-slate-200">
              <span className="font-mono font-semibold tabular-nums">
                Next:{' '}
                {r.nextTokens.length ? r.nextTokens.map((t) => `#${t}`).join(', ') : 'No queue'}
              </span>
              <span className="font-mono text-sm tabular-nums text-slate-400">
                Avg wait {r.avgWaitMins} min
              </span>
            </div>
          </div>
        ))}
      </main>
    </div>
  );
}
export default LobbyDisplayPage;
