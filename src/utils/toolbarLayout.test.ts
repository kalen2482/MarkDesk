import { describe, expect, it } from 'vitest'
import { hiddenToolbarGroups, isToolbarGroupVisible, nextToolbarDensity } from './toolbarLayout'

describe('responsive toolbar layout', () => {
  it('reduces density one fine-grained step at a time when measured content overflows', () => {
    expect(nextToolbarDensity('full', true)).toBe('relaxed')
    expect(nextToolbarDensity('relaxed', true)).toBe('comfortable')
    expect(nextToolbarDensity('comfortable', true)).toBe('medium')
    expect(nextToolbarDensity('medium', true)).toBe('cozy')
    expect(nextToolbarDensity('cozy', true)).toBe('compact')
    expect(nextToolbarDensity('compact', true)).toBe('tight')
    expect(nextToolbarDensity('tight', true)).toBe('minimal')
    expect(nextToolbarDensity('minimal', true)).toBe('minimal')
  })

  it('does not reduce density when controls fit', () => {
    expect(nextToolbarDensity('full', false)).toBe('full')
    expect(nextToolbarDensity('medium', false)).toBe('medium')
  })

  it('keeps display modes and common controls visible at every density', () => {
    for (const density of ['full', 'relaxed', 'comfortable', 'medium', 'cozy', 'compact', 'tight', 'minimal'] as const) {
      expect(isToolbarGroupVisible('displayModes', density)).toBe(true)
      expect(isToolbarGroupVisible('common', density)).toBe(true)
    }
  })

  it('collapses smaller lower-priority groups progressively without leaving large blank gaps', () => {
    expect(isToolbarGroupVisible('advancedInsert', 'full')).toBe(true)
    expect(isToolbarGroupVisible('advancedInsert', 'relaxed')).toBe(false)
    expect(isToolbarGroupVisible('basicInsert', 'relaxed')).toBe(true)
    expect(isToolbarGroupVisible('basicInsert', 'comfortable')).toBe(false)
    expect(isToolbarGroupVisible('blockExtras', 'comfortable')).toBe(true)
    expect(isToolbarGroupVisible('blockExtras', 'medium')).toBe(false)
    expect(isToolbarGroupVisible('colors', 'medium')).toBe(true)
    expect(isToolbarGroupVisible('colors', 'cozy')).toBe(false)
    expect(isToolbarGroupVisible('inlineExtras', 'cozy')).toBe(true)
    expect(isToolbarGroupVisible('inlineExtras', 'compact')).toBe(false)
    expect(isToolbarGroupVisible('trailingUtils', 'compact')).toBe(true)
    expect(isToolbarGroupVisible('trailingUtils', 'tight')).toBe(false)
    expect(isToolbarGroupVisible('compactOptional', 'tight')).toBe(true)
    expect(isToolbarGroupVisible('compactOptional', 'minimal')).toBe(false)
  })

  it('reports exactly the groups that belong in the overflow menu', () => {
    expect(hiddenToolbarGroups('full')).toEqual([])
    expect(hiddenToolbarGroups('relaxed')).toEqual(['advancedInsert'])
    expect(hiddenToolbarGroups('comfortable')).toEqual(['basicInsert', 'advancedInsert'])
    expect(hiddenToolbarGroups('medium')).toEqual(['blockExtras', 'basicInsert', 'advancedInsert'])
    expect(hiddenToolbarGroups('minimal')).toEqual([
      'compactOptional',
      'trailingUtils',
      'inlineExtras',
      'colors',
      'blockExtras',
      'basicInsert',
      'advancedInsert',
    ])
  })
})
