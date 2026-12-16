// Re-exports and type declarations only, so bunfig.toml lists this file in
// coveragePathIgnorePatterns. Logic belongs in ./src, beside its own tests.
export { SKIP_INTEGRATION } from './src/integration'
export {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from './src/terminal-capture'
