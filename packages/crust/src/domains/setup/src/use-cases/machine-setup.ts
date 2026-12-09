import { lstatSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import {
  machineConfigDir,
  machineConfigDirFromEnv,
} from '../../../../lib/system'
import { placeMachineExamples, placementReport } from '../data/machine-examples'
import type { TInstallDeps } from './install'

export type TMachinePlan =
  | Readonly<{ kind: 'none' }>
  | Readonly<{ kind: 'skipped' }>
  | Readonly<{ kind: 'refused' }>
  | Readonly<{
      kind: 'place'
      config: string
      directory: string | undefined
      named: boolean
    }>
  | Readonly<{
      kind: 'empty'
      config: string
      directory: string | undefined
      named: boolean
    }>
  | Readonly<{
      kind: 'existing'
      config: string
      directory: string | undefined
      named: boolean
    }>

const present = (path: string): boolean => {
  const entry = safeParseSettlement(() =>
    lstatSync(path, { throwIfNoEntry: false }),
  )
  return entry.status === 'ok' && entry.data !== undefined
}

const copyAnswer = async (
  ask: TInstallDeps['ask'],
  config: string,
): Promise<'place' | 'empty'> => {
  const answer = (
    (await ask(`Copy the example configurations into ${config}? [Y/n]`, 'y')) ??
    ''
  )
    .trim()
    .toLowerCase()
  if (['', 'y', 'yes'].includes(answer)) return 'place'
  if (['n', 'no'].includes(answer)) return 'empty'
  return copyAnswer(ask, config)
}

export const planMachineSetup =
  (
    deps: Readonly<
      Pick<TInstallDeps, 'env' | 'home' | 'root' | 'interactive' | 'ask'>
    >,
  ) =>
  async (
    flags: Readonly<{ yes: boolean; update: boolean; skip: boolean }>,
  ): Promise<TMachinePlan> => {
    if (flags.skip) return { kind: 'skipped' }
    if (flags.update) return { kind: 'none' }
    const named = machineConfigDirFromEnv(deps.env) !== undefined
    const location = resolve(
      deps.root,
      machineConfigDir({ ...deps.env, HOME: deps.home }),
    )
    if (present(location)) return { kind: 'none' }
    if (flags.yes)
      return { kind: 'place', config: location, directory: undefined, named }
    if (!deps.interactive) return { kind: 'refused' }
    if (named)
      return {
        kind: await copyAnswer(deps.ask, location),
        config: location,
        directory: undefined,
        named,
      }
    const defaultDir = join(deps.home, '.pi-crust')
    const answer =
      (
        (await deps.ask(
          'Machine directory, which holds machine configuration (config/) and run data (data/)',
          defaultDir,
        )) ?? defaultDir
      ).trim() || defaultDir
    const directory =
      answer === '~'
        ? resolve(deps.home)
        : answer.startsWith('~/')
          ? resolve(deps.home, answer.slice(2))
          : resolve(deps.root, answer)
    const config = join(directory, 'config')
    return {
      kind: present(config) ? 'existing' : await copyAnswer(deps.ask, config),
      config,
      directory,
      named,
    }
  }

export const carryOutMachineSetup =
  ({ source, home }: Readonly<{ source: string; home: string }>) =>
  (plan: TMachinePlan): readonly string[] => {
    if (plan.kind === 'none' || plan.kind === 'refused') return []
    if (plan.kind === 'skipped')
      return ['  machine level: skipped, CRUST_SKIP_MACHINE_CONFIG is true']
    const result =
      plan.kind === 'place'
        ? placeMachineExamples(source)(plan.config)
        : safeParseSettlement(() => {
            if (plan.kind === 'empty')
              mkdirSync(plan.config, { recursive: true })
            return [] as readonly string[]
          })
    const report =
      plan.kind === 'place'
        ? placementReport(source, plan.config)(result)
        : plan.kind === 'existing'
          ? [
              `  machine configuration: ${plan.config} already exists, left untouched`,
            ]
          : result.status === 'error'
            ? [
                `  machine configuration: not created at ${plan.config} — ${result.error.message}`,
              ]
            : [
                `  machine configuration: created ${plan.config} with no examples — copy any you want by hand from ${resolve(source)}`,
              ]
    return [
      ...(plan.named
        ? [
            `  machine configuration: using ${plan.config}, named by CRUST_MACHINE_CONFIG`,
          ]
        : []),
      ...report,
      ...(plan.directory !== undefined &&
      resolve(plan.directory) !== resolve(home, '.pi-crust') &&
      result.status === 'ok'
        ? [
            `  machine directory: ${plan.directory} is not the default, so set both of these from now on,`,
            '  in the environment crust starts from or in .env or .env.local at or above each repository:',
            `    CRUST_MACHINE_CONFIG=${join(plan.directory, 'config')}`,
            `    CRUST_DATA_DIR=${join(plan.directory, 'data')}`,
            '  Until both are set, crust uses the default locations and crust init asks again.',
          ]
        : []),
    ]
  }
