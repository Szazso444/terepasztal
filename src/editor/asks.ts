/**
 * What the editor asks before work is lost, in the game's own dialog: opening another level over
 * an unsaved one, and filling a map that holds something.
 */
import { STR } from '../strings';
import { TERRAIN_NAMES, type Terrain } from '../world/tiles';
import { isLevel, type LevelData } from '../world/level';
import type { NamePrompt } from '../ui/namePrompt';
import type { Editor } from './editor';

type Ask = Pick<NamePrompt, 'confirm'>;

/** May unsaved work go? Asked only where there is some, as Exit does. */
export async function mayDiscard(editor: Pick<Editor, 'dirty'>, prompt: Ask) {
  return (
    !editor.dirty ||
    prompt.confirm(STR.editor.unsavedTitle, STR.editor.unsaved, {
      yes: STR.prompt.import,
      danger: true,
    })
  );
}

/**
 * Open the level a text holds in place of the one in the editor, once unsaved work may go. False
 * at once when the text is no level.
 */
export function importOver(
  editor: Pick<Editor, 'dirty'>,
  prompt: Ask,
  json: string,
  open: (level: LevelData) => void,
): boolean {
  let level: unknown;
  try {
    level = JSON.parse(json);
  } catch {
    return false;
  }
  if (!isLevel(level)) return false;
  const read = level;
  void mayDiscard(editor, prompt).then((may) => may && open(read));
  return true;
}

/** Fill the map with `terrain`, asking first where something is built or painted on it. */
export async function fillAsked(
  editor: Pick<Editor, 'holdsWork' | 'fillAll'>,
  prompt: Ask,
  terrain: Terrain,
) {
  const may =
    !editor.holdsWork() ||
    (await prompt.confirm(STR.editor.fill(TERRAIN_NAMES[terrain]), STR.editor.fillAsk, {
      yes: STR.editor.fillYes,
      danger: true,
    }));
  if (may) editor.fillAll(terrain);
}
