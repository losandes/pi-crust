import type { TDoctorReport } from './inspect-setup'

export const renderDoctor = (report: TDoctorReport): string =>
  [
    `crust ${report.cli.version}`,
    `repository  ${report.repository.detected ? `${report.repository.root} (${report.repository.initialized ? 'initialized' : 'not initialized'})` : 'not detected'}`,
    `machine     ${report.machine.config_dir} (${report.machine.present ? 'present' : 'missing'})`,
    `config      ${report.config.path ?? 'no repository file selected'} (${report.config.valid ? 'valid' : 'invalid'})`,
    ...report.config.errors.map(
      (entry) => `  error: ${entry.replaceAll('\n', '\n    ')}`,
    ),
    ...report.config.warnings.map(
      (entry) => `  warning: ${entry.replaceAll('\n', '\n    ')}`,
    ),
    `trace       ${report.trace.db_path ?? 'not resolved'}`,
  ].join('\n')
