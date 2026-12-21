import type { ExtraPillarConfig } from '../rules/pillars-parse.mts'
import { buildPillarRunPrompt, type PillarPromptInput } from './pillar-prompt.mts'

/**
 * The prompt of a configured pillar. A `run` command is the whole prompt; the output contract
 * reaches it as the step's system prompt. Instructions go where a built-in pillar file does, behind the trigger when the pillar
 * has one: the pillar itself decides whether it applies, so the trigger costs no extra model call.
 */
export function buildExtraPillarPrompt(
  extra: ExtraPillarConfig,
  input: Omit<PillarPromptInput, 'pillarText'>,
  /** A completion run's file list, added after the pillar's own text. */
  scope?: string,
): string {
  if ('run' in extra.source) return extra.source.run
  const trigger =
    extra.when === undefined
      ? []
      : [
          `This pillar applies only when: ${extra.when}`,
          'If that does not apply to this change, return an empty findings array and stop.',
        ]
  const pillarText = [
    `# Pillar: ${extra.name}`,
    ...trigger,
    extra.source.prompt,
    ...(scope ? [scope] : []),
  ].join('\n\n')
  return buildPillarRunPrompt({ ...input, pillarText })
}
