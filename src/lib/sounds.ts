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

  stop() {
    this.queue = [];
    if (this.current) {
      this.current.pause();
      this.current.currentTime = 0;
    }
    this.playing = false;
  }

  private next() {
    const ev = this.queue.shift();
    if (!ev) { this.playing = false; return; }
    const list = this.byEvent.get(ev) || [];
    const a = list[Math.floor(Math.random() * list.length)];
    if (!a) { this.next(); return; }
    this.playing = true;
    this.current = a;
    a.currentTime = 0;
    let done = false;
    const finish = () => { if (done) return; done = true; a.removeEventListener('ended', finish); this.next(); };
    a.addEventListener('ended', finish);
    // Ne bloque pas la file au-delà de 4 s si le son est long
    window.setTimeout(finish, Math.min(4000, (a.duration && isFinite(a.duration) ? a.duration * 1000 : 4000)));
    a.play().catch(() => finish());
  }
}
