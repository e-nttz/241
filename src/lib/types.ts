export type Phase =
  | 'lobby' | 'intro'
  | 'selection_question' | 'selection_result' | 'selection_tie'
  | 'theme_choice' | 'question' | 'closed' | 'revealed'
  | 'round_end' | 'finished';

export interface PublicPlayer {
  id: string;
  pseudo: string;
  status: 'alive' | 'eliminated' | 'kicked';
  role: 'public' | 'candidate';
  immune: boolean;
  score: number;
}

export interface GameEvent {
  seq: number;
  type: string;
  actor: string;
  text: string;
  sounds: string[];
  flash: boolean;
  payload: any;
  at: string;
}

export interface PublicQuestion {
  prompt: string;
  choices: string[];
  media_type: 'image' | 'audio' | 'video' | null;
  media_url: string | null;
  theme: string | null;
  /** Ordre d'affichage : indices d'origine des propositions (ex. [2, 0, 3, 1]) */
  order?: number[];
  correct?: number;
}

export interface PublicState {
  session_id: string;
  code: string;
  name: string | null;
  status: 'lobby' | 'running' | 'finished';
  phase: Phase;
  paused: boolean;
  paused_at: string | null;
  locked: boolean;
  round_no: number;
  rounds_total: number;
  turn_kind: 'selection' | 'turn' | null;
  turn_id: string | null;
  turn_no: number | null;
  turns_total: number;
  level: number | null;
  points: number | null;
  pot: number;
  candidate: { id: string; pseudo: string } | null;
  themes: { idx: number; name: string }[] | null;
  chosen_theme: string | null;
  question: PublicQuestion | null;
  deadline: string | null;
  started_at: string | null;
  players: PublicPlayer[];
  alive_count: number;
  eliminated_count: number;
  ui: any;
  event: GameEvent | null;
  updated_at: string;
}

export interface Settings {
  rounds: number;
  turns: number;
  selection_time: number;
  question_time: number;
  points: number[];
  themes_per_turn: number;
  cand_bonus: { change: number; see: number; remove: number };
  public_bonus: { remove: number; dist: number };
  immunity_streak: number;
}

export interface PlayerView {
  server_now: string;
  player: {
    id: string; pseudo: string; status: 'alive' | 'eliminated' | 'kicked'; role: 'public' | 'candidate';
    immunity: boolean; streak: number; score: number; bonus: { remove?: number; dist?: number };
  };
  session_id: string;
  code: string;
  turn_id: string | null;
  my_answer: number | null;
  my_correct: boolean | null;
  removed: number[];
  dist: { total: number; counts: number[] } | null;
  has_dist: boolean;
  candidate_bonus: { change?: number; see?: number; remove?: number } | null;
  peek: { idx: number; theme: string; prompt: string }[] | null;
}

export interface Game { id: string; name: string; created_at: string; }
export interface Theme { id: string; game_id: string; name: string; }
export interface Question {
  id: string; game_id: string; theme_id: string; level: number; prompt: string;
  choice1: string; choice2: string; choice3: string; correct: number;
  extra_choice: string | null; media_type: 'image' | 'audio' | 'video' | null; media_url: string | null;
  is_selection: boolean;
}
export interface SoundRow { id: string; event: string; name: string; path: string; created_at: string; }
