import { homedir } from 'node:os'
import { TEMPLATES } from '../../../scripts/install'
import { askText } from '../_data/ask'
import { installCommand } from '../_use-cases/install-command'
export default installCommand('update')({
  templates: TEMPLATES,
  ask: askText,
  home: (env) => env.HOME ?? homedir(),
  interactive: () =>
    process.stdin.isTTY === true &&
    typeof process.stdin.setRawMode === 'function',
})
