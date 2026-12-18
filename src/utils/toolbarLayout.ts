export type ToolbarDensity =
  | 'full'
  | 'relaxed'
  | 'comfortable'
  | 'medium'
  | 'cozy'
  | 'compact'
  | 'tight'
  | 'minimal'

export type ToolbarGroup =
  | 'common'
  | 'compactOptional'
  | 'trailingUtils'
  | 'inlineExtras'
  | 'colors'
  | 'blockExtras'
  | 'basicInsert'
  | 'advancedInsert'
  | 'displayModes'

const DENSITY_ORDER: ToolbarDensity[] = [
  'full',
  'relaxed',
  'comfortable',
  'medium',
  'cozy',
  'compact',
  'tight',
  'minimal',
]

// Ordered from highest priority (collapsed last) to lowest priority (collapsed first).
const COLLAPSIBLE_GROUPS: Array<{ group: ToolbarGroup; maxDensityIndex: number }> = [
  { group: 'compactOptional', maxDensityIndex: 6 }, // hidden only at minimal (7)
  { group: 'trailingUtils', maxDensityIndex: 5 },   // hidden at tight (6), minimal (7)
  { group: 'inlineExtras', maxDensityIndex: 4 },    // hidden at compact (5)+
  { group: 'colors', maxDensityIndex: 3 },          // hidden at cozy (4)+
  { group: 'blockExtras', maxDensityIndex: 2 },     // hidden at medium (3)+
  { group: 'basicInsert', maxDensityIndex: 1 },     // hidden at comfortable (2)+
  { group: 'advancedInsert', maxDensityIndex: 0 },  // hidden at relaxed (1)+
]

export function nextToolbarDensity(density: ToolbarDensity, isOverflowing: boolean): ToolbarDensity {
  if (!isOverflowing) return density
  const index = DENSITY_ORDER.indexOf(density)
  return index >= 0 && index < DENSITY_ORDER.length - 1 ? DENSITY_ORDER[index + 1] : 'minimal'
}

export function isToolbarGroupVisible(group: ToolbarGroup, density: ToolbarDensity): boolean {
  if (group === 'displayModes' || group === 'common') return true
  const densityIndex = DENSITY_ORDER.indexOf(density)
  const entry = COLLAPSIBLE_GROUPS.find((item) => item.group === group)
  return entry ? densityIndex <= entry.maxDensityIndex : true
}

export function hiddenToolbarGroups(density: ToolbarDensity): ToolbarGroup[] {
  return COLLAPSIBLE_GROUPS
    .map((item) => item.group)
    .filter((group) => !isToolbarGroupVisible(group, density))
}
