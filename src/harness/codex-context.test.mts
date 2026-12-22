import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { inlineContext } from './codex-context.mts'
import { HarnessRefusal } from './refusal.mts'

let root = ''

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'codex-context-'))
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('inlineContext', () => {
  it('refuses a missing selected skill but ignores a missing optional context file', () => {
    const contextFile = join(root, 'missing.md')
    const request = {
      prompt: '',
      contextFile,
      stagedSkills: new Map([[join(root, 'SKILL.md'), 'team:missing']]),
    }
    expect(inlineContext(request).instructions).toEqual([])
    const rules = {
      out: root,
      skills: [{ name: 'team:missing', file: join(root, 'SKILL.md') }],
      selected: 1,
    }
    expect(() => inlineContext({ ...request, rules })).toThrow(HarnessRefusal)
    expect(() => inlineContext({ ...request, rules: { ...rules, skills: [] } })).toThrow(
      HarnessRefusal,
    )
  })

  it('asks for the repository instructions and not the policy files CI enforces', () => {
    const out = mkdtempSync(join(root, 'policies-'))
    const rules = join(out, 'rules', 'repo', '.no-mistakes', 'rules')
    mkdirSync(rules, { recursive: true })
    writeFileSync(join(rules, 'policy.yml'), 'rules: []')
    writeFileSync(join(out, 'rules', 'repo', 'AGENTS.md'), 'rule')
    const staged = { out, skills: [], selected: 0 }
    const { instructions } = inlineContext({ prompt: '', rules: staged })
    expect(instructions.join(' ')).toContain(
      JSON.stringify([join(out, 'rules', 'repo', 'AGENTS.md')]),
    )
    expect(instructions.join(' ')).not.toContain('policy.yml')
    rmSync(join(out, 'rules', 'repo', 'AGENTS.md'))
    expect(inlineContext({ prompt: '', rules: staged }).instructions).toEqual([])
  })

  it.each([50_000, 50_001])('shares the prompt budget with a %i-byte second index', (size) => {
    const run = mkdtempSync(join(root, 'indexes-'))
    const stage = (name: string, text: string) => {
      mkdirSync(join(run, name))
      const path = join(run, name, 'INDEX.md')
      writeFileSync(path, text)
      return { path, text }
    }
    const first = stage('incoming', 'é'.repeat(125_000))
    const second = stage('since', 'b'.repeat(size))
    const stale = stage('stack-old', 's'.repeat(45_000))
    const rules = stage('rules', 'r'.repeat(44_000))
    const skills = stage('rule-skills', 'k'.repeat(44_000))
    const prompt = [first, second, rules, skills].map((file) => `\`${file.path}\``).join('\n')
    const { instructions } = inlineContext({ prompt, addDirs: [run] })
    expect(instructions.join(' ')).not.toContain(stale.path)
    if (size === 50_000) {
      expect(instructions).toContain(JSON.stringify([first, second]))
    } else {
      expect(instructions).toContain(JSON.stringify([first]))
      expect(instructions.join(' ')).toContain(second.path)
      expect(instructions.join(' ')).toContain('Codex cuts output past a token limit')
      expect(instructions.join(' ')).not.toContain(second.text)
    }
  })
})
