import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crustConfigSchema } from '../../../../lib/contracts'
import { SKIP_INTEGRATION } from '../../../../testing/integration'
import {
  restoreTerminal,
  silenceTerminal,
} from '../../../../testing/terminal-capture'
import { startSession } from './start-session'

const git = (cwd: string, ...args: readonly string[]): void => {
  execFileSync('git', args, { cwd, stdio: 'pipe' })
}

for (const layout of ['flat', 'nested', 'fixed'] as const) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given a ${layout} scratch repository with configuration above the current directory`,
      'when starting a session from a subdirectory',
      'it should discover the configured workspace and Git root and keep them fixed',
    ].join(', '),
    () => {
      // given
      const dir = realpathSync(
        mkdtempSync(join(tmpdir(), 'crust-session-roots-')),
      )
      const top = join(dir, 'repository')
      const workspace = layout === 'nested' ? join(top, 'workspace') : top
      const inside = join(workspace, 'one', 'two')
      const elsewhere = join(dir, 'elsewhere')
      const was = process.cwd()
      mkdirSync(inside, { recursive: true })
      mkdirSync(elsewhere)
      git(top, 'init', '-q', '-b', 'main')
      git(top, 'config', 'user.name', 'tester')
      git(top, 'config', 'user.email', 'tester@example.test')
      git(top, 'config', 'commit.gpgsign', 'false')
      writeFileSync(join(workspace, 'pi-crust.toml'), '')
      writeFileSync(join(top, 'work.txt'), 'baseline\n')
      git(top, 'add', '.')
      git(top, 'commit', '-qm', 'fixture baseline')
      const cfg = crustConfigSchema.parse({
        defaults: { data_dir: join(dir, 'data') },
      })
      silenceTerminal()
      try {
        process.chdir(inside)

        // when
        const run = startSession(cfg, undefined, {}, () => undefined)
        try {
          if (layout === 'fixed') process.chdir(elsewhere)

          // then
          expect(run.repoRoot).toBe(workspace)
          expect(run.vcsRoot).toBe(top)
        } finally {
          run.tracer.close()
        }
      } finally {
        process.chdir(was)
        restoreTerminal()
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )
}
