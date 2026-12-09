export const SUPPORTED_DISCOVERY_SCHEMA = 1
export type TCatalogueEntry = Readonly<{ name: string; description: string }>
export type TCatalogue = Readonly<{
  lifecycles: readonly TCatalogueEntry[]
  activities: readonly TCatalogueEntry[]
}>
const isEntry = (value: unknown): value is TCatalogueEntry =>
  typeof value === 'object' &&
  value !== null &&
  'name' in value &&
  typeof value.name === 'string' &&
  'description' in value &&
  typeof value.description === 'string'
const isActivity = (
  value: unknown,
): value is TCatalogueEntry & Readonly<{ hidden: boolean }> =>
  isEntry(value) && 'hidden' in value && typeof value.hidden === 'boolean'

export const parseCatalogue = (
  stdout: string,
):
  | Readonly<{ status: 'ok'; data: TCatalogue }>
  | Readonly<{ status: 'error'; error: 'catalogue-unavailable' }> => {
  // biome-ignore lint/plugin/no-intermediate-try-catch: JSON boundary owns malformed catalogue input; completion deliberately reports no parse diagnostics
  try {
    const value: unknown = JSON.parse(stdout)
    if (
      typeof value === 'object' &&
      value !== null &&
      'schema_version' in value &&
      value.schema_version === SUPPORTED_DISCOVERY_SCHEMA &&
      'lifecycles' in value &&
      Array.isArray(value.lifecycles) &&
      value.lifecycles.every(isEntry) &&
      'activities' in value &&
      Array.isArray(value.activities) &&
      value.activities.every(isActivity)
    ) {
      return {
        status: 'ok',
        data: {
          lifecycles: value.lifecycles.map(({ name, description }) => ({
            name,
            description,
          })),
          activities: value.activities
            .filter((entry) => !entry.hidden)
            .map(({ name, description }) => ({ name, description })),
        },
      }
    }
    return { status: 'error', error: 'catalogue-unavailable' }
  } catch {
    return { status: 'error', error: 'catalogue-unavailable' }
  }
}
