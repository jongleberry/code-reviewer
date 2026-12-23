import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { isScalar, parseDocument } from 'yaml'

const skills = fileURLToPath(new URL('../skills/', import.meta.url))

describe('skill frontmatter', () => {
  it.each(readdirSync(skills))('%s has a description YAML reads whole', (name) => {
    const text = readFileSync(`${skills}${name}/SKILL.md`, 'utf8')
    const document = parseDocument(/^---\n([\s\S]*?)\n---\n/u.exec(text)?.[1] ?? '')
    const description = document.get('description', true)
    expect(document.errors).toEqual([])
    // An unquoted value stops at ` #`, and YAML reads the rest of the line as a comment.
    expect(isScalar(description) && description.comment).toBeUndefined()
  })
})
