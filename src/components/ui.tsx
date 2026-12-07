import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FLASH_MS, LETTERS } from '../lib/constants';
import { useRemaining } from '../lib/time';
import type { PublicQuestion } from '../lib/types';

/* ------------------------------------------------------------------ */
/* Pop-up plein écran (≈ 4,5 s, touchez pour fermer) puis bandeau persistant */
/* ------------------------------------------------------------------ */
export interface FlashData { color: string; title: string; text?: string; blink?: boolean; key: number; }

export function useFlash() {
  const [flash, setFlash] = useState<FlashData | null>(null);
  const [banner, setBanner] = useState<{ color: string; text: string } | null>(null);
  const timer = useRef<number>();
  const show = (color: string, title: string, text?: string, blink = false, persist = true) => {
    window.clearTimeout(timer.current);
    setFlash({ color, title, text, blink, key: Date.now() });
    if (persist) setBanner({ color, text: text ? `${title} — ${text}` : title });
    timer.current = window.setTimeout(() => setFlash(null), FLASH_MS);
  };
  const close = () => { window.clearTimeout(timer.current); setFlash(null); };
  return { flash, banner, show, setBanner, close };
}

export function FlashOverlay({ flash, onClose }: { flash: FlashData | null; onClose?: () => void }) {
  if (!flash) return null;
  return (
    <div key={flash.key} className={`flash ${flash.blink ? 'flash-blink' : ''}`}
      style={{ background: flash.color, animationDuration: `${FLASH_MS}ms` }} onClick={onClose}>
      <div className="flash-title">{flash.title}</div>
      {flash.text && <div className="flash-text">{flash.text}</div>}
      {onClose && <div className="flash-hint">touchez pour fermer</div>}
    </div>
  );
}

export function StatusBanner({ banner }: { banner: { color: string; text: string } | null }) {
  if (!banner) return null;
  return <div className="status-banner" style={{ background: banner.color }}>{banner.text}</div>;
}

/* ------------------------------------------------------------------ */
/* Compte à rebours                                                     */
/* ------------------------------------------------------------------ */
export function Countdown({ deadline, startedAt, paused, pausedAt, size = 120, onExpire }:
  { deadline: string | null; startedAt?: string | null; paused: boolean; pausedAt?: string | null; size?: number; onExpire?: () => void }) {
  const remaining = useRemaining(deadline, paused, pausedAt);
  const fired = useRef<string | null>(null);
  useEffect(() => {
    if (remaining !== null && remaining <= 0 && onExpire && fired.current !== deadline) {
      fired.current = deadline;
      onExpire();
    }
  }, [remaining, deadline, onExpire]);
  if (remaining === null) return null;
  const total = startedAt && deadline ? Math.max(1, (new Date(deadline).getTime() - new Date(startedAt).getTime()) / 1000) : 20;
  const ratio = Math.max(0, Math.min(1, remaining / total));
  const r = 45; const c = 2 * Math.PI * r;
  const urgent = remaining <= 5;
  return (
    <div className={`countdown ${urgent ? 'urgent' : ''} ${paused ? 'paused' : ''}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={r} className="cd-bg" />
        <circle cx="50" cy="50" r={r} className="cd-fg" strokeDasharray={c} strokeDashoffset={c * (1 - ratio)} />
      </svg>
      <span key={Math.ceil(remaining)} className="cd-num">{paused ? '⏸' : Math.ceil(remaining)}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Média de question                                                    */
/* ------------------------------------------------------------------ */
export function QuestionMedia({ q, big = false }: { q: Pick<PublicQuestion, 'media_type' | 'media_url'> | null; big?: boolean }) {
  if (!q?.media_url || !q.media_type) return null;
  const cls = big ? 'media media-big' : 'media';
  if (q.media_type === 'image') return <img className={cls} src={q.media_url} alt="" />;
  if (q.media_type === 'audio') return <audio className="media-audio" src={q.media_url} controls preload="auto" />;
  const yt = youTubeEmbed(q.media_url);
  if (yt) return <iframe className={cls} src={yt} allow="autoplay; encrypted-media" allowFullScreen title="vidéo" />;
  return <video className={cls} src={q.media_url} controls playsInline preload="auto" />;
}

function youTubeEmbed(url: string): string | null {
  const m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]{6,})/);
  return m ? `https://www.youtube.com/embed/${m[1]}` : null;
}

/* ------------------------------------------------------------------ */
/* Propositions                                                         */
/* ------------------------------------------------------------------ */
/** Ordre d'affichage par défaut (0, 1, 2…) si le serveur n'en fournit pas. */
export function displayOrder(choices: string[], order?: number[] | null): number[] {
  return order && order.length === choices.length ? order : choices.map((_, i) => i);
}

/** Lettre affichée (A, B, C, D selon la position à l'écran) d'une proposition d'indice d'origine `i`. */
export function letterOf(i: number, choices: string[], order?: number[] | null): string {
  return LETTERS[displayOrder(choices, order).indexOf(i)] ?? '?';
}

/**
 * Propositions affichées dans l'ordre `order`. Tous les indices manipulés (réponse, bonne réponse,
 * propositions retirées, répartition) restent les indices d'ORIGINE ; seules la position et la lettre changent.
 */
export function Choices({ choices, order, selected, correct, removed = [], disabled, onPick, big = false, dist }:
  { choices: string[]; order?: number[] | null; selected?: number | null; correct?: number | null; removed?: number[];
    disabled?: boolean; onPick?: (i: number) => void; big?: boolean; dist?: { total: number; counts: number[] } | null }) {
  return (
    <div className={`choices ${big ? 'choices-big' : ''}`}>
      {displayOrder(choices, order).map((i, pos) => {
        const c = choices[i];
        const isRemoved = removed.includes(i);
        const revealed = correct !== undefined && correct !== null;
        const cls = [
          'choice',
          `choice-${pos}`,
          selected === i ? 'selected' : '',
          revealed && i === correct ? 'is-correct' : '',
          revealed && i !== correct ? 'is-wrong' : '',
          isRemoved ? 'removed' : '',
        ].join(' ');
        const pct = dist && dist.total > 0 ? Math.round((dist.counts[i] || 0) * 100 / dist.total) : null;
        return (
          <button key={i} className={cls} style={{ animationDelay: `${pos * 120}ms` }}
            disabled={disabled || isRemoved || !onPick} onClick={() => onPick?.(i)}>
            <span className="choice-letter">{LETTERS[pos]}</span>
            <span className="choice-text">{isRemoved ? '—' : c}</span>
            {pct !== null && <span className="choice-dist" style={{ width: `${pct}%` }} />}
            {pct !== null && <span className="choice-pct">{pct}%</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Compteur animé                                                       */
/* ------------------------------------------------------------------ */
export function AnimatedNumber({ value, from: initial, duration = 1200 }: { value: number; from?: number; duration?: number }) {
  const [shown, setShown] = useState(initial ?? value);
  const from = useRef(initial ?? value);
  useEffect(() => {
    const start = performance.now();
    const a = from.current; const b = value;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / duration);
      setShown(Math.round(a + (b - a) * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step); else from.current = b;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <>{shown.toLocaleString('fr-BE')}</>;
}

export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h3>{title}</h3><button className="btn-icon" onClick={onClose} aria-label="Fermer">✕</button></div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function ErrorMsg({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="alert alert-error">{error}</div>;
}

export function Toasts({ items }: { items: { id: number; text: string; kind?: string }[] }) {
  return <div className="toasts">{items.map((t) => <div key={t.id} className={`toast toast-${t.kind || 'info'}`}>{t.text}</div>)}</div>;
}

export function useToasts() {
  const [items, setItems] = useState<{ id: number; text: string; kind?: string }[]>([]);
  const push = (text: string, kind: 'info' | 'error' | 'ok' = 'info') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, kind }]);
    window.setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 3500);
  };
  return { items, push };
}
