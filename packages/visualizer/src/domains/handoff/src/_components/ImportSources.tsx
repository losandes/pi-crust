import type { JSX } from 'react'
import { hrefFor } from '@/lib/router'
import type { TImportRecord } from '../usecases/import-record'

export const ImportSources = ({
  record,
  workspace,
}: Readonly<{ record: TImportRecord; workspace?: string }>): JSX.Element => (
  <section
    className="my-4 min-w-0 space-y-3 text-sm wrap-anywhere"
    aria-label="import"
  >
    <h5 className="font-semibold text-dim uppercase">import</h5>
    {record.sources.map((source) => (
      <div key={source.address} className="space-y-1">
        <p>
          {source.kind === 'run' ? (
            <>
              run{' '}
              <a href={hrefFor(source.runId, undefined, workspace)}>
                {source.runId}
              </a>
            </>
          ) : source.kind === 'github-issue' ? (
            <>
              issue #{source.number}: {source.address}
            </>
          ) : source.kind === 'pi-session' ? (
            <>
              pi conversation {source.sessionId}: {source.address} — SHA-256{' '}
              {source.sha256} — branched into {source.forkedSessionId} for{' '}
              {source.forkedActivity}
            </>
          ) : (
            <>
              {source.address} — SHA-256 {source.sha256}
            </>
          )}
        </p>
        {source.documents.map((document) => (
          <div key={document.document} className="pl-4">
            <p>
              {document.document}: {document.status}
            </p>
            {document.versions.map((version) => (
              <p key={`${version.address}:${version.postedAt}`}>
                {version.used ? 'used' : 'not used'} {version.address} (posted{' '}
                {version.postedAt})
              </p>
            ))}
            {document.appended.map((address) => (
              <p key={address}>appended comment {address}</p>
            ))}
          </div>
        ))}
      </div>
    ))}
    <ul className="list-disc pl-5">
      {record.files.map((file) => (
        <li key={file}>{file}</li>
      ))}
    </ul>
  </section>
)
