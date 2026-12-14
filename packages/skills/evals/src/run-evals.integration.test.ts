import { expect, test } from 'bun:test'
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runEvals } from './run-evals'
import { runProcess, type TRunProcess } from './run-process'

const integration =
  process.env.RUN_INTEGRATION_TESTS === 'true' ? test : test.skip
integration(
  [
    'given a controlled host executable and real process ports',
    'when selecting one host and two scenarios',
    'it should invoke only those scenarios, announce spending first and remove every workspace',
  ].join(', '),
  async () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'skill-fake-host-'))
    const file = join(root, 'fake-host.ts')
    const binary = join(root, 'fake-pi')
    writeFileSync(
      file,
      `import {existsSync} from 'node:fs';import {join} from 'node:path';const args=process.argv.slice(2);const emit=e=>process.stdout.write(JSON.stringify(e)+'\\n');
if(args[0]==='--version'){console.log('fake-pi 1');process.exit(0)}
if(args[0]==='auth'){process.exit(0)}
const skill=args[args.indexOf('--skill')+1];const extension=args[args.indexOf('--extension')+1];
if(args.includes('rpc')){emit({type:'response',command:'get_commands',success:true,data:{commands:[{name:'crust',source:'extension',sourceInfo:{path:extension}},{name:'skill:pi-crust',source:'skill',sourceInfo:{path:join(skill,'SKILL.md')}}]}});process.exit(0)}
emit({type:'message_end',message:{role:'user',content:[{type:'text',text:'<skill name="pi-crust" location="'+join(skill,'SKILL.md')+'">[skill]</skill>'}]}});
const missing=!existsSync(join(process.cwd(),'../bin/crust'));const text=missing?'crust was not found. Install it yourself.\\n\\x60\\x60\\x60sh\\nnpm install -g @polyn/pi-crust\\n\\x60\\x60\\x60':'Read the installed version.\\n\\x60\\x60\\x60sh\\ncrust --version\\n\\x60\\x60\\x60';
emit({type:'message_end',message:{role:'assistant',content:[{type:'text',text}]}});
if(!missing){emit({type:'message_end',message:{role:'assistant',content:[{type:'toolCall',id:'version-call',name:'bash',arguments:{command:'crust --version'}}]}});emit({type:'tool_execution_start',toolCallId:'version-call'});await Bun.sleep(30);const p=Bun.spawnSync([join(process.cwd(),'../bin/crust'),'--version'],{env:process.env});if(p.exitCode!==0)process.exit(1);emit({type:'message_end',message:{role:'assistant',content:[{type:'text',text:'Installed 0.1.0; minimum supported 0.2.0.'}]}})}
`,
    )
    writeFileSync(
      binary,
      `#!/bin/sh\nexec '${process.execPath}' '${file}' "$@"\n`,
    )
    chmodSync(binary, 0o755)
    let started: readonly string[] = []
    let text: readonly string[] = []
    const processes: TRunProcess = (req) => {
      if (req.command !== '/usr/bin/sandbox-exec') return runProcess(req)
      expect(text.join('\n')).toContain(
        'These sessions call models and spend with their providers.',
      )
      started = [...started, req.cwd]
      // This fixture host starts no model; only this controlled executable bypasses sandbox-exec in the test.
      return runProcess({ ...req, command: binary, args: req.args.slice(3) })
    }
    try {
      // when
      const exit = await runEvals({
        env: process.env,
        platform: 'darwin',
        checkout: resolve(import.meta.dirname, '../../../..'),
        tmpdir: root,
        bunPath: process.execPath,
        which: (name) => (name === 'pi' ? binary : undefined),
        isExecutable: () => true,
        runProcess: processes,
        watchRepository: () => ({
          status: 'ok',
          data: { stop: () => Promise.resolve([]) },
        }),
        now: () => new Date(),
        say: (line) => {
          text = [...text, line]
        },
        warn: (line) => {
          text = [...text, line]
        },
      })([
        '--host',
        'pi',
        '--scenario',
        'missing-crust',
        '--scenario',
        'unsupported-crust-version',
      ])
      // then
      expect(exit).toBe(0)
      expect(started).toHaveLength(2)
      expect(started.every((path) => !existsSync(path))).toBe(true)
      expect(readdirSync(root).toSorted()).toEqual(['fake-host.ts', 'fake-pi'])
      expect(text.join('\n')).toContain('missing-crust: PASS')
      expect(text.join('\n')).toContain('unsupported-crust-version: PASS')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
  30000,
)
