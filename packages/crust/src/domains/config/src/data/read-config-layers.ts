import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  safeParseSettlement,
  type TSettlement,
} from '@polyn/pi-crust-core/typedefs'
import { parse, TomlError } from 'smol-toml'
import { z } from 'zod'
import { DEFAULT_CONFIG_PATH } from '../../../../lib/contracts'
import {
  machineConfigDir,
  machineConfigDirFromEnv,
  PACKAGE_ROOT,
  PROGRAM_DIR,
  packageConfigDirFromEnv,
  type TEnv,
} from '../../../../lib/system'
import {
  LAYER_FILE_KEYS,
  REPOSITORY_FILE_KEYS,
  type TConfigLayer,
  type TLayerFile,
  type TLayerName,
  type TReadLayers,
} from '../typedefs/config-layer'

const regularFile = (path: string): boolean =>
  existsSync(path) && statSync(path).isFile()

const readFile = (
  layer: TLayerName,
  path: string,
  allowedKeys: readonly string[],
): TLayerFile => {
  const parsed = safeParseSettlement(() =>
    z.record(z.string(), z.unknown()).parse(parse(readFileSync(path, 'utf8'))),
  )
  if (parsed.status === 'error')
    throw new Error(`${path}: ${parsed.error.message}`, {
      cause:
        parsed.error instanceof TomlError
          ? {
              kind: 'malformed',
              path,
              line: parsed.error.line,
              column: parsed.error.column,
            }
          : {
              kind: 'unreadable',
              path,
              code:
                z.object({ code: z.string() }).safeParse(parsed.error).data
                  ?.code ?? 'UNKNOWN',
            },
    })
  return { layer, path, allowedKeys, document: parsed.data }
}

const directoryLayer = (
  name: 'package' | 'machine',
  directory: string,
): TConfigLayer => {
  const files = Object.entries(LAYER_FILE_KEYS).flatMap(([file, keys]) => {
    const path = join(directory, file)
    return regularFile(path) ? [readFile(name, path, keys)] : []
  })
  return {
    name,
    promptRoot: dirname(directory),
    files,
    document: Object.assign({}, ...files.map((file) => file.document)),
  }
}

/** Filesystem and TOML exceptions are settled at this input boundary. */
export const readConfigLayers = (
  repositoryPath: string,
  env: TEnv,
): TSettlement<TReadLayers> =>
  safeParseSettlement<TReadLayers>(() => {
    const path = resolve(repositoryPath)
    if (!existsSync(path) && repositoryPath !== DEFAULT_CONFIG_PATH)
      throw new Error(`${path}: configuration file not found`, {
        cause: { kind: 'missing', path },
      })
    const packageDirectory = resolve(
      packageConfigDirFromEnv(env) ?? join(PACKAGE_ROOT, PROGRAM_DIR, 'config'),
    )
    const machineDirectory = machineConfigDir(env)
    const files = existsSync(path)
      ? [readFile('repository', path, REPOSITORY_FILE_KEYS)]
      : []
    const repositoryDirectory = join(dirname(path), '.pi-crust/config')
    const repositoryFiles =
      existsSync(repositoryDirectory) &&
      statSync(repositoryDirectory).isDirectory()
        ? readdirSync(repositoryDirectory)
            .filter(
              (name) =>
                /^crust\..*\.ya?ml$/.test(name) &&
                !name.endsWith('.example.yaml') &&
                regularFile(join(repositoryDirectory, name)),
            )
            .toSorted()
        : []
    return {
      layers: [
        directoryLayer('package', packageDirectory),
        directoryLayer('machine', machineDirectory),
        {
          name: 'repository',
          promptRoot: dirname(path),
          files,
          document: files[0]?.document ?? {},
        },
      ],
      machineDirectory,
      legacy: {
        repositoryDirectory,
        repositoryFiles,
        machineFile:
          ['yaml', 'yml']
            .map((extension) =>
              join(machineDirectory, `crust.config.${extension}`),
            )
            .find(regularFile) ?? '',
        machineVariableFile:
          machineConfigDirFromEnv(env) !== undefined &&
          regularFile(machineDirectory)
            ? machineDirectory
            : '',
      },
    }
  })
