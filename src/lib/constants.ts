import type { Settings } from './types';

/**
 * personal : joué uniquement sur l'écran du joueur concerné (jamais sur le grand écran).
 * background : musique de fond en boucle, jouée quand aucun autre son ne joue.
 */
export const SOUND_EVENTS: { key: string; label: string; personal?: boolean; background?: boolean }[] = [
  { key: 'intro', label: 'Jingle intro' },
  { key: 'themes', label: 'Choix de la thématique' },
  { key: 'suspense', label: 'Suspens question' },
  { key: 'answers_closed', label: 'Fin des réponses' },
  { key: 'correct', label: 'Bonne réponse', personal: true },
  { key: 'wrong', label: 'Mauvaise réponse', personal: true },
  { key: 'elimination', label: 'Élimination', personal: true },
  { key: 'rescue', label: 'Repêchage', personal: true },
  { key: 'champion', label: 'Choix du champion' },
  { key: 'hacker', label: 'Jingle Hacker' },
  { key: 'bonus', label: 'Jingle Bonus' },
  { key: 'victory', label: 'Musique de victoire' },
  { key: 'background', label: 'Musique de fond', background: true },
];

export const PERSONAL_SOUNDS = SOUND_EVENTS.filter((e) => e.personal).map((e) => e.key);

/** Durée d'affichage des pop-ups plein écran (ms). */
export const FLASH_MS = 4500;

export const COLORS = {
  correct: '#22C55E',
  wrong: '#EF4444',
  eliminated: '#991B1B',
  rescue: '#06B6D4',
  hacker: '#FACC15',
  bonus: '#8B5CF6',
  roundEnd: '#F59E0B',
};

export const LETTERS = ['A', 'B', 'C', 'D'];

export function defaultPoints(turns: number): number[] {
  // progression par défaut : 100, 200, 300…
  return Array.from({ length: turns }, (_, i) => (i + 1) * 100);
}

export const DEFAULT_SETTINGS: Settings = {
  rounds: 1,
  turns: 10,
  selection_time: 15,
  question_time: 20,
  points: defaultPoints(10),
  themes_per_turn: 3,
  cand_bonus: { change: 1, see: 1, remove: 1 },
  public_bonus: { remove: 1, dist: 1 },
  immunity_streak: 3,
};

export const PHASE_LABELS: Record<string, string> = {
  lobby: "Salle d'attente",
  intro: 'Introduction',
  selection_question: 'Sélection du champion',
  selection_result: 'Champion désigné',
  selection_tie: 'Sélection à rejouer',
  theme_choice: 'Choix de la thématique',
  question: 'Question en cours',
  closed: 'Réponses closes',
  revealed: 'Réponse révélée',
  round_end: 'Fin de manche',
  finished: 'Partie terminée',
};
