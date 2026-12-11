import type { ExcerptsMode } from '../context/types.mts'
import { fillRunText, type RunText } from './run-text.mts'

/**
 * The block for the `replace` arm, which an experiment (`bench --excerpts replace`) turns on; empty
 * for `alongside` and when unset, so every other prompt is unchanged. It comes after the skill
 * instruction and names that instruction and the contract's "load every matching skill" line as
 * overridden for skills quoted in full, because those lines are static text it cannot edit.
 */
export function excerptsLines(
  text: RunText,
  mode: ExcerptsMode | undefined,
  contextFile: string,
): string[] {
  return mode === 'replace' ? [fillRunText(text, 'excerpts-replace', { contextFile })] : []
}
