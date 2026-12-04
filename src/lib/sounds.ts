/**
 * Lecteur de sons : préchargement, déverrouillage mobile (appui unique), tirage aléatoire
 * parmi les sons d'un événement, lecture enchaînée de plusieurs sons.
 */
export class SoundManager {
  private byEvent = new Map<string, HTMLAudioElement[]>();
  private unlocked = false;
  private queue: string[] = [];
  private playing = false;
  private current: HTMLAudioElement | null = null;
  enabled = true;

  load(list: { event: string; url: string }[]) {
    this.byEvent.clear();
    for (const s of list) {
      const a = new Audio();
      a.preload = 'auto';
      a.src = s.url;
      a.load();
      const arr = this.byEvent.get(s.event) || [];
      arr.push(a);
      this.byEvent.set(s.event, arr);
    }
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
  }

  play(event: string) {
    this.playSequence([event]);
  }

  /** Joue plusieurs sons à la suite (ex. bonne réponse puis élimination). */
  playSequence(events: string[]) {
    if (!this.enabled) return;
    this.queue.push(...events.filter((e) => this.has(e)));
    if (!this.playing) this.next();
  }

  /** Sons en cours de lecture (un son long peut continuer pendant que le suivant démarre). */
  private active = new Set<HTMLAudioElement>();
  /** Incrémenté à chaque arrêt : invalide les minuteries et fins de lecture des sons coupés. */
  private generation = 0;

  /** Coupe immédiatement tous les sons en cours et vide la file d'attente (fondu de 250 ms). */
  stop() {
    this.generation++;
    this.queue = [];
    this.playing = false;
    this.current = null;
    for (const a of Array.from(this.active)) this.fadeOut(a);
    this.active.clear();
  }

  private fades = new Map<HTMLAudioElement, number>();

  private fadeOut(a: HTMLAudioElement) {
    this.cancelFade(a);
    const start = a.volume;
    let step = 0;
    const id = window.setInterval(() => {
      step++;
      a.volume = Math.max(0, start * (1 - step / 5));
      if (step >= 5) {
        this.cancelFade(a);
        a.pause();
        a.currentTime = 0;
        a.volume = 1;
      }
    }, 50);
    this.fades.set(a, id);
  }

  private cancelFade(a: HTMLAudioElement) {
    const id = this.fades.get(a);
    if (id !== undefined) { window.clearInterval(id); this.fades.delete(a); }
  }

  private next() {
    const ev = this.queue.shift();
    if (!ev) { this.playing = false; return; }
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
    const onEnded = () => { this.active.delete(a); finish(); };
    const finish = () => {
      if (done) return;
      done = true;
      a.removeEventListener('ended', onEnded);
      if (gen !== this.generation) return; // son coupé entre-temps : ne pas relancer la file
      this.next();
    };
    a.addEventListener('ended', onEnded);
    // Ne bloque pas la file au-delà de 4 s si le son est long
    window.setTimeout(finish, Math.min(4000, (a.duration && isFinite(a.duration) ? a.duration * 1000 : 4000)));
    a.play().catch(() => { this.active.delete(a); finish(); });
  }
}