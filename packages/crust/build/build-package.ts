#!/usr/bin/env bun
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { build } from 'esbuild'
import { PACKAGE_ROOT } from '../src/lib/system'

const filesUnder = (directory: string): readonly string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    return entry.isDirectory() ? filesUnder(path) : entry.isFile() ? [path] : []
  })

type TUiBuild = (
  command: string,
  args: readonly string[],
  options: Readonly<{ cwd: string; stdio: 'inherit' }>,
) => Readonly<{ status: number | null }>

export const buildPackageWith =
  (runUi: TUiBuild) =>
  async (out: string): Promise<number> => {
    const output = resolve(out)
    const marker = join(output, '.pi-crust-build')
    if (
      existsSync(output) &&
      (!statSync(output).isDirectory() ||
        (readdirSync(output).length > 0 && !existsSync(marker)))
    ) {
      process.stderr.write(
        `build:package: refusing to empty unmarked output ${output}\n`,
      )
      return 2
    }
    if (existsSync(output)) rmSync(output, { recursive: true })
    mkdirSync(output, { recursive: true })
    writeFileSync(marker, '')
    const options = {
      bundle: true,
      platform: 'node' as const,
      format: 'esm' as const,
      target: 'node22.19',
      splitting: false,
      outbase: PACKAGE_ROOT,
      outdir: output,
    }
    const manifest = JSON.parse(
      readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'),
    )
    const entries = [
      { in: join(PACKAGE_ROOT, 'src/cli.ts'), out: 'runtime/cli' },
      {
        in: resolve(PACKAGE_ROOT, '..', 'visualizer/server/index.ts'),
        out: 'apps/visualizer/server/index',
      },
    ]
    await build({
      ...options,
      external: Object.keys(manifest.dependencies),
      entryPoints: entries,
    })
    await build({
      ...options,
      entryPoints: [
        {
          in: join(PACKAGE_ROOT, 'src/extensions/path-policy.ts'),
          out: 'runtime/extensions/path-policy',
        },
      ],
    })
    filesUnder(output)
      .filter((path) => path.endsWith('.js'))
      .forEach((path) => {
        const text = readFileSync(path, 'utf8')
        if (text.startsWith('#!/usr/bin/env bun\n'))
          writeFileSync(
            path,
            text.replace(/^#!\/usr\/bin\/env bun\n/, '#!/usr/bin/env node\n'),
          )
      })
    chmodSync(join(output, 'runtime/cli.js'), 0o755)
    const assets = [
      ...filesUnder(join(PACKAGE_ROOT, 'src/config'))
        .filter((path) => path.endsWith('.toml'))
        .map((source) => ({
          source,
          path: join('runtime', relative(join(PACKAGE_ROOT, 'src'), source)),
        })),
      ...filesUnder(join(PACKAGE_ROOT, 'src/prompts'))
        .filter((path) => path.endsWith('.md'))
        .map((source) => ({
          source,
          path: join('runtime', relative(join(PACKAGE_ROOT, 'src'), source)),
        })),
      ...filesUnder(join(PACKAGE_ROOT, 'templates/machine/config')).map(
        (source) => ({ source, path: relative(PACKAGE_ROOT, source) }),
      ),
      ...[
        'templates/project/pi-crust.toml',
        'templates/project/env.pi-crust.example',
        'docs/config.md',
      ].map((path) => ({ source: join(PACKAGE_ROOT, path), path })),
      ...['LICENSE', 'README.md'].map((path) => ({
        source: resolve(PACKAGE_ROOT, '..', '..', path),
        path,
      })),
    ]
    assets.forEach(({ source, path }) => {
      const destination = join(output, path)
      mkdirSync(dirname(destination), { recursive: true })
      copyFileSync(source, destination)
    })
    const ui = runUi(
      process.execPath,
      [
        'x',
        'vite',
        'build',
        '--outDir',
        join(output, 'apps/visualizer/dist'),
        '--emptyOutDir',
      ],
      {
        cwd: resolve(PACKAGE_ROOT, '..', 'visualizer'),
        stdio: 'inherit',
      },
    )
    if (ui.status !== 0) {
      process.stderr.write('build:package: web UI build failed\n')
      return 1
    }
    writeFileSync(join(output, '.npmignore'), '.pi-crust-build\n')
    writeFileSync(
      join(output, 'package.json'),
      `${JSON.stringify(
        {
          name: '@polyn/pi-crust',
          version: manifest.version,
          description: manifest.description,
          homepage: manifest.homepage,
          repository: manifest.repository,
          license: manifest.license,
          keywords: manifest.keywords,
          type: 'module',
          bin: { crust: 'runtime/cli.js' },
          engines: { node: manifest.engines.node },
          dependencies: manifest.dependencies,
          publishConfig: { access: 'public' },
        },
        undefined,
        2,
      )}\n`,
    )
    return 0
  }

export const buildPackage = buildPackageWith(spawnSync)

export const main = async (argv: readonly string[]): Promise<number> => {
  if (
    argv.length !== 0 &&
    (argv.length !== 2 || argv[0] !== '--out' || !argv[1])
  ) {
    process.stderr.write(
      'usage: bun packages/crust/build/build-package.ts [--out <directory>]\n',
    )
    return 2
  }
  return await buildPackage(argv[1] ?? join(PACKAGE_ROOT, 'dist'))
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2))
