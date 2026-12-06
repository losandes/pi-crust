import type { TImportOutput } from '../../../../lib/contracts'

export const renderImportReport = (
  record: TImportOutput,
): readonly string[] => [
  ...record.sources.flatMap((source) => [
    `import ${source.written} — ${source.address} (read ${source.read_at})`,
    ...(source.kind === 'github-issue'
      ? [`  issue updated ${source.updated_at}`]
      : []),
    ...(source.kind === 'document'
      ? [
          `  SHA-256 ${source.sha256}; HEAD ${source.head}; differs from HEAD: ${source.differs_from_head}`,
        ]
      : []),
    ...(source.kind === 'run' ? [`  run ${source.run_id}`] : []),
    ...(source.kind === 'pi-session'
      ? [
          `  pi session ${source.session_id}; SHA-256 ${source.sha256}; branched into ${source.forked_session_id} for ${source.forked_activity}`,
        ]
      : []),
  ]),
  ...record.documents.flatMap((document) => [
    `  ${document.document}: ${document.status}; text from ${document.address}`,
    ...document.versions.map(
      (version) =>
        `    ${version.used ? 'used' : 'not used'} ${version.address} (posted ${version.posted_at})`,
    ),
  ]),
  ...record.comments.map(
    (comment) =>
      `  comment @${comment.author} (${comment.association}) ${comment.address}: posted ${comment.posted_at}, last edited ${comment.edited_at}; ${comment.placement}${comment.reason === '' ? '' : ` (${comment.reason})`} ${comment.documents.join(', ')}`,
  ),
  ...record.unattributed.map(
    (item) =>
      `  unattributed ${item.address}: ${item.label === '' ? '' : `${item.label}, `}${item.reason}`,
  ),
]
