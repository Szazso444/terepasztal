/**
 * Where the names and icons of a text lead. A text carries them as tokens (`chipToken.ts`); the
 * panels say once what each opens, so a resource or a building has its tooltip wherever it is named:
 * in a card, a panel or inside another tooltip. DOM-free, so Node tests read texts with links.
 */
import type { LinkKind } from '../sim/chipToken';
import type { TipDoc } from './tooltipDoc';

export interface LinkGuide {
  /** whether a resource has a tooltip; asked for every icon drawn, so it is cheap */
  knows(id: string): boolean;
  /** a resource's tooltip */
  res(id: string): TipDoc | null;
  /** the tooltip of what a link names */
  tip(kind: LinkKind, to: string): TipDoc | null;
  /** a click on it; false where there is nowhere to go */
  go(kind: LinkKind, to: string): boolean;
}

let guide: LinkGuide | null = null;
export function bindLinks(g: LinkGuide | null) {
  guide = g;
}
export const linkGuide = () => guide;
