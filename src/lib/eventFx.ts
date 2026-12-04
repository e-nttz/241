import { COLORS, PERSONAL_SOUNDS } from './constants';
import type { GameEvent, PublicState } from './types';

/**
 * Effet visuel + sons personnels d'un événement pour un écran donné.
 * - full : pop-up plein écran (sinon simple bandeau)
 * - personal : sons « bonne réponse / mauvaise réponse / élimination / repêchage » à jouer
 *   UNIQUEMENT sur l'écran du joueur concerné.
 */
export interface Fx { color: string; title: string; text?: string; blink?: boolean; full: boolean; personal?: string[]; }

const NEUTRAL = '#4338ca';

/** Retire les sons personnels d'une liste (grand écran, Hacker…). */
export function sharedSounds(sounds: string[] | undefined): string[] {
  return (sounds || []).filter((s) => !PERSONAL_SOUNDS.includes(s));
}

/**
 * `meId` = identifiant du joueur (null pour le Hacker / grand écran) ;
 * `wasAlive` = le joueur était en jeu avant l'événement.
 */
export function eventFx(e: GameEvent, s: PublicState, meId?: string | null, wasAlive?: boolean): Fx | null {
  const ui = s.ui || {};
  const inList = (list: any[] | undefined) => !!meId && Array.isArray(list) && list.some((x) => (x?.id ?? x) === meId);

  switch (e.type) {
    case 'reveal': {
      if (!meId) {
        return { color: ui.candidate_correct ? COLORS.correct : COLORS.wrong, title: e.text,
                 text: `${ui.eliminated_now ?? 0} éliminé(s)`, full: true };
      }
      const isCand = s.candidate?.id === meId;
      const gotImmunity = ui.immunity?.id === meId;
      if (isCand) {
        return ui.candidate_correct
          ? { color: COLORS.correct, title: 'Bonne réponse !', text: `+${ui.points} points pour votre cagnotte`, full: true, personal: ['correct'] }
          : { color: COLORS.wrong, title: 'Mauvaise réponse', text: 'Un joueur éliminé va être repêché', full: true, personal: ['wrong'] };
      }
      if (inList(ui.eliminated_ids) && inList(ui.rescued)) {
        return { color: COLORS.rescue, title: 'Éliminé… puis repêché !', text: 'Vous revenez aussitôt dans la partie', full: true, personal: ['wrong', 'rescue'] };
      }
      if (inList(ui.eliminated_ids)) {
        return { color: COLORS.eliminated, title: 'Éliminé',
                 text: 'Vous pouvez continuer à répondre pour vous entraîner, et vous pouvez être repêché', full: true,
                 personal: ['wrong', 'elimination'] };
      }
      if (inList(ui.rescued)) return { color: COLORS.rescue, title: 'Repêché !', text: 'Vous revenez dans la partie', full: true, personal: ['rescue'] };
      if (inList(ui.saved)) return { color: COLORS.bonus, title: 'Immunité utilisée', text: 'Mauvaise réponse, mais votre immunité vous a sauvé', full: true, personal: ['wrong'] };
      if (wasAlive && inList(ui.correct_ids)) {
        return { color: gotImmunity ? COLORS.bonus : COLORS.correct, title: 'Bonne réponse !',
                 text: gotImmunity ? 'Vous obtenez une IMMUNITÉ !' : 'Vous restez en jeu', full: true, personal: ['correct'] };
      }
      // joueur déjà éliminé qui a répondu pour s'entraîner
      if (inList(ui.correct_ids)) return { color: COLORS.correct, title: 'Bonne réponse !', text: 'Vous restez éliminé, mais bien joué', full: true, personal: ['correct'] };
      if (inList(ui.wrong_ids)) return { color: COLORS.wrong, title: 'Mauvaise réponse', text: 'Vous êtes toujours éliminé', full: true, personal: ['wrong'] };
      return { color: ui.candidate_correct ? COLORS.correct : COLORS.wrong,
               title: ui.candidate_correct ? 'Le candidat a bon' : 'Le candidat s\'est trompé', full: false };
    }
    case 'champion':
      return meId && e.payload?.player_id === meId
        ? { color: COLORS.bonus, title: 'Vous êtes le champion !', text: 'Vous affrontez tout le public', full: true }
        : { color: COLORS.bonus, title: 'Champion', text: e.text, full: true };
    case 'hacker':
      if (inList(e.payload?.rescued)) return { color: COLORS.rescue, title: 'Repêché par le Hacker !', text: e.text, blink: true, full: true, personal: ['rescue'] };
      return { color: COLORS.hacker, title: 'Intervention du Hacker', text: e.text, blink: true, full: true };
    case 'rescue':
      if (inList(e.payload?.rescued)) return { color: COLORS.rescue, title: 'Vous êtes repêché !', text: 'Vous revenez dans la partie', full: true, personal: ['rescue'] };
      return { color: COLORS.rescue, title: 'Repêchage', text: e.text, full: true };
    case 'bonus':
      return { color: COLORS.bonus, title: 'Bonus', text: e.text, full: !!e.flash };
    case 'round_end':
    case 'finished':
      return { color: COLORS.roundEnd, title: e.type === 'finished' ? 'Partie terminée' : 'Fin de manche', text: e.text, full: true };
    case 'intro':
      return { color: COLORS.bonus, title: 'C\'est parti !', text: e.text, full: true };
    case 'pause':
      return { color: NEUTRAL, title: 'Pause', full: false };
    default:
      return e.text ? { color: NEUTRAL, title: e.text, full: false } : null;
  }
}
