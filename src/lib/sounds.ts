/**
 * Lecteur de sons :
 * - préchargement et déverrouillage mobile (appui unique) ;
 * - tirage aléatoire parmi les sons d'un événement, lecture enchaînée ;
 * - coupure (fondu) au changement d'étape ;
 * - musique de fond en boucle, jouée uniquement quand aucun autre son ne joue.
 */
const FADE_STEPS = 5;
const FADE_MS = 50;
const BG_VOLUME = 0.35;
const BG_RESUME_DELAY = 900;
/** Le suspense ne joue jamais en même temps qu'un autre son : tout autre son le coupe net. */
const NEVER_CUT_SUSPENSE = ['suspense', 'background'];

export class SoundManager {
  private byEvent = new Map<string, HTMLAudioElement[]>();
  private unlocked = false;
  private queue: string[] = [];
  private playing = false;
  private current: HTMLAudioElement | null = null;
  private _enabled = true;

  /** Sons en cours de lecture (un son long peut continuer pendant que le suivant démarre). */
  private active = new Set<HTMLAudioElement>();
  /** Incrémenté à chaque arrêt : invalide les minuteries et fins de lecture des sons coupés. */
  private generation = 0;
  private fades = new Map<HTMLAudioElement, number>();
  /** Annule le suivi (fin de lecture, minuterie de 4 s) d'un son en cours. */
  private cancels = new Map<HTMLAudioElement, () => void>();

  /* Musique de fond */
  private bgWanted = false;
  private bg: HTMLAudioElement | null = null;
  private bgTimer: number | undefined;

  get enabled() { return this._enabled; }
  set enabled(v: boolean) {
    this._enabled = v;
    if (!v) { this.stop(); this.pauseBackground(); } else this.scheduleBackground();
  }

  load(list: { event: string; url: string }[]) {
    this.byEvent.clear();
    this.bg = null;
    for (const s of list) {
      const a = new Audio();
      a.preload = 'auto';
      a.src = s.url;
      if (s.event === 'background') a.loop = true;
      a.load();
      const arr = this.byEvent.get(s.event) || [];
      arr.push(a);
      this.byEvent.set(s.event, arr);
    }
    this.scheduleBackground();
  }

  has(event: string) {
    return (this.byEvent.get(event)?.length || 0) > 0;
  }

  isUnlocked() {
    return this.unlocked;
  }

  /** À appeler dans un gestionnaire de clic : autorise la lecture sur iOS/Android. */
  async unlock() {
    const all = Array.from(this.byEvent.values()).flat();
    // Réveille le contexte audio (Safari iOS)
    try {
      const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (Ctx) { const ctx = new Ctx(); await ctx.resume(); ctx.close?.(); }
    } catch { /* ignore */ }
    for (const a of all) {
      try {
        a.muted = true;
        await a.play().catch(() => undefined);
        a.pause();
        a.currentTime = 0;
        a.muted = false;
      } catch { /* ignore */ }
    }
    this.unlocked = true;
    this.scheduleBackground(200);
  }

  /* ------------------------------------------------------------------ */
  /* Musique de fond                                                     */
  /* ------------------------------------------------------------------ */
  setBackground(on: boolean) {
    this.bgWanted = on;
    if (on) this.scheduleBackground(200); else this.pauseBackground();
  }

  private isSilent() {
    return !this.playing && this.queue.length === 0 && this.active.size === 0;
  }

  private scheduleBackground(delay = BG_RESUME_DELAY) {
    window.clearTimeout(this.bgTimer);
    if (!this.bgWanted || !this._enabled || !this.has('background')) return;
    this.bgTimer = window.setTimeout(() => {
      if (!this.isSilent() || !this.bgWanted || !this._enabled) return;
      if (!this.bg) {
        const list = this.byEvent.get('background') || [];
        this.bg = list[Math.floor(Math.random() * list.length)] || null;
      }
      const a = this.bg;
      if (!a || !a.paused) return;
      this.cancelFade(a);
      a.volume = 0;
      a.play().then(() => this.fadeTo(a, BG_VOLUME)).catch(() => undefined);
    }, delay);
  }

  private pauseBackground() {
    window.clearTimeout(this.bgTimer);
    const a = this.bg;
    if (a && !a.paused) this.fadeTo(a, 0, () => a.pause()); // reprendra au même endroit
  }

  /* ------------------------------------------------------------------ */
  /* Sons d'événements                                                    */
  /* ------------------------------------------------------------------ */
  play(event: string) {
    this.playSequence([event]);
  }

  /** Joue plusieurs sons à la suite (ex. bonne réponse puis élimination). */
  playSequence(events: string[]) {
    if (!this._enabled) return;
    if (events.some((e) => !NEVER_CUT_SUSPENSE.includes(e) && this.has(e))) this.cut('suspense');
    const playable = events.filter((e) => e !== 'background' && this.has(e));
    if (!playable.length) return;
    this.pauseBackground();
    this.queue.push(...playable);
    if (!this.playing) this.next();
  }

  /** Coupe immédiatement tous les sons en cours et vide la file d'attente (fondu de 250 ms). */
  stop() {
    this.generation++;
    this.queue = [];
    this.playing = false;
    this.current = null;
    for (const a of Array.from(this.active)) {
      this.fadeTo(a, 0, () => { a.pause(); a.currentTime = 0; a.volume = 1; });
    }
    this.active.clear();
    this.scheduleBackground(FADE_STEPS * FADE_MS + BG_RESUME_DELAY);
  }

  /** Coupe immédiatement tous les sons d'un événement (ex. le suspense quand le champion est annoncé). */
  cut(event: string) {
    // retire aussi ce son de la file d'attente
    this.queue = this.queue.filter((e) => e !== event);
    for (const a of this.byEvent.get(event) || []) {
      if (a.paused) continue;
      this.cancels.get(a)?.();
      this.active.delete(a);
      if (this.current === a) {
        // le son coupé était celui que la file attendait : le suivant peut démarrer tout de suite
        this.current = null;
        this.playing = false;
      }
      this.fadeTo(a, 0, () => { a.pause(); a.currentTime = 0; a.volume = 1; }, 2);
    }
  }

  private fadeTo(a: HTMLAudioElement, target: number, done?: () => void, steps = FADE_STEPS) {
    this.cancelFade(a);
    // onglet en arrière-plan : les minuteries sont ralenties par le navigateur → pas de fondu
    if (typeof document !== 'undefined' && document.hidden) {
      a.volume = Math.max(0, Math.min(1, target));
      done?.();
      return;
    }
    const start = a.volume;
    let step = 0;
    const id = window.setInterval(() => {
      step++;
      a.volume = Math.max(0, Math.min(1, start + (target - start) * (step / steps)));
      if (step >= steps) {
        this.cancelFade(a);
        done?.();
      }
    }, FADE_MS);
    this.fades.set(a, id);
  }

  private cancelFade(a: HTMLAudioElement) {
    const id = this.fades.get(a);
    if (id !== undefined) { window.clearInterval(id); this.fades.delete(a); }
  }

  private next() {
    const ev = this.queue.shift();
    if (!ev) { this.playing = false; this.scheduleBackground(); return; }
    const list = this.byEvent.get(ev) || [];
    const a = list[Math.floor(Math.random() * list.length)];
    if (!a) { this.next(); return; }
    const gen = this.generation;
    this.playing = true;
    this.current = a;
    this.cancelFade(a); // le même fichier peut être relancé pendant son fondu
    a.volume = 1;
    a.currentTime = 0;
    this.active.add(a);
    let done = false;
    // « release » suit la fin réelle du son (même s'il dure plus que la coupure de 4 s de la file)
    const release = () => {
      if (gen !== this.generation) return;
      this.active.delete(a);
      if (this.isSilent()) this.scheduleBackground();
    };
    const finish = () => {
      if (done) return;
      done = true;
      a.removeEventListener('ended', finish);
      if (gen !== this.generation) return; // son coupé entre-temps : ne pas relancer la file
      this.next();
    };
    a.addEventListener('ended', release, { once: true });
    a.addEventListener('ended', finish);
    this.cancels.set(a, () => {
      done = true;
      a.removeEventListener('ended', finish);
      a.removeEventListener('ended', release);
      this.cancels.delete(a);
    });
    // Ne bloque pas la file au-delà de 4 s si le son est long
    window.setTimeout(finish, Math.min(4000, (a.duration && isFinite(a.duration) ? a.duration * 1000 : 4000)));
    a.play().catch(() => { release(); finish(); });
  }
}
