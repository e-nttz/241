import { COLORS } from './constants';
import type { GameEvent, PublicState } from './types';

export interface Fx { color: string; title: string; text?: string; blink?: boolean; full: boolean; }

const NEUTRAL = '#4338ca';

/**
 * Traduit un événement en effet visuel pour l'écran d'un joueur (candidat inclus) ou du Hacker.
 * `meId` = identifiant du joueur ; `wasAlive` = statut avant l'événement (pour savoir s'il a bien répondu).
 */
export function eventFx(e: GameEvent, s: PublicState, meId?: string | null, wasAlive?: boolean): Fx | null {
  const ui = s.ui || {};
  const inList = (list: any[] | undefined) => !!meId && Array.isArray(list) && list.some((x) => (x?.id ?? x) === meId);

  switch (e.type) {
    case 'reveal': {
      const isCand = meId && s.candidate?.id === meId;
      const gotImmunity = meId && ui.immunity?.id === meId;
      if (!meId) {
        return { color: ui.candidate_correct ? COLORS.correct : COLORS.wrong, title: e.text,
                 text: `${ui.eliminated_now ?? 0} éliminé(s)`, full: true };
      }
      if (isCand) {
        return ui.candidate_correct
          ? { color: COLORS.correct, title: 'Bonne réponse !', text: `+${ui.points} points`, full: true }
          : { color: COLORS.wrong, title: 'Mauvaise réponse', text: 'Un joueur va être repêché', full: true };
      }
      if (inList(ui.eliminated_ids)) return { color: COLORS.eliminated, title: 'Éliminé', text: 'Restez connecté : vous pouvez être repêché', full: true };
      if (inList(ui.rescued)) return { color: COLORS.rescue, title: 'Repêché !', text: 'Vous revenez dans la partie', full: true };
      if (inList(ui.saved)) return { color: COLORS.bonus, title: 'Immunité utilisée', text: 'Votre immunité vous a sauvé', full: true };
      if (wasAlive) {
        return { color: gotImmunity ? COLORS.bonus : COLORS.correct, title: 'Bonne réponse !',
                 text: gotImmunity ? 'Vous obtenez une IMMUNITÉ !' : 'Vous restez en jeu', full: true };
      }
      return { color: ui.candidate_correct ? COLORS.correct : COLORS.wrong,
               title: ui.candidate_correct ? 'Le candidat a bon' : 'Le candidat s\'est trompé', full: false };
    }
    case 'champion':
      return meId && e.payload?.player_id === meId
        ? { color: COLORS.bonus, title: 'Vous êtes le champion !', text: 'Vous affrontez tout le public', full: true }
        : { color: COLORS.bonus, title: 'Champion', text: e.text, full: true };
    case 'hacker':
      if (inList(e.payload?.rescued)) return { color: COLORS.rescue, title: 'Repêché par le Hacker !', text: e.text, blink: true, full: true };
      return { color: COLORS.hacker, title: 'Intervention du Hacker', text: e.text, blink: true, full: true };
    case 'rescue':
      if (inList(e.payload?.rescued)) return { color: COLORS.rescue, title: 'Vous êtes repêché !', full: true };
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
