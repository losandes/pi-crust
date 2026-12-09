import { isAbsolute, relative, resolve } from 'node:path'
import { fail, succeed, type TSettlement } from '@polyn/pi-crust-core/typedefs'
import type {
  TActivityConfig,
  TImportOutput,
  TImportSource,
} from '../../../../lib/contracts'
import { matchesPattern } from '../../../policy'
import type { TImportPorts, TWorkReference } from '../typedefs/work-source'
import {
  mergeImportPlans,
  type TMergedImport,
  type TPlannedSource,
} from './merge-import-plans'
import { planImport, type TImportPlanInput } from './plan-import'

type TReadSource =
  | Extract<TPlannedSource, { kind: 'run' }>
  | Extract<TPlannedSource, { kind: 'session' }>
  | Readonly<{
      kind: 'text'
      source: TImportSource
      body: TImportPlanInput['body']
      comments: TImportPlanInput['comments']
    }>

export type TImportParams = Readonly<{
  fork: Readonly<{ activity: string; sessionId: string }> | undefined
  sources: readonly TWorkReference[]
  cwd: string
  repoRoot: string
  handoffDir: string
  activities: readonly TActivityConfig[]
  protectedFiles: readonly string[]
  chain: readonly string[]
}>
const emptySource: TImportSource = {
  kind: 'document',
  number: 0,
  run_id: '',
  written: '',
  address: '',
  read_at: '',
  updated_at: '',
  sha256: '',
  head: '',
  differs_from_head: false,
  session_id: '',
  forked_session_id: '',
  forked_activity: '',
}
const stop = (refs: string, message: string) =>
  fail(new Error(`cannot import ${refs}: ${message}`))
const writePlan = (
  ports: TImportPorts,
  refs: string,
  plan: TMergedImport,
): TSettlement<TImportOutput> => {
  const seed = (written: readonly string[]): TSettlement<TImportOutput> => {
    const results = plan.seeds.map((id) => ports.seedRun(id))
    const failedSeed = results.find((result) => result.status === 'error')
    if (failedSeed === undefined) return succeed(plan.record)
    const cleaned = written
      .toReversed()
      .map((path) => ({ path, result: ports.remove(path) }))
    const failed = cleaned
      .filter((item) => item.result.status === 'error')
      .map((item) => item.path)
    return stop(
      refs,
      `${failedSeed.error.message}; removed ${cleaned.length - failed.length} file(s) this import had written${failed.length === 0 ? '' : `; could not remove ${failed.join(', ')}`}`,
    )
  }
  const write = (
    at: number,
    written: readonly string[],
  ): TSettlement<TImportOutput> => {
    const next = plan.writes[at]
    if (next === undefined) return seed(written)
    const result = ports.write(next.path, next.content)
    if (result.status === 'ok') return write(at + 1, [...written, next.path])
    const removals = [
      ...written.toReversed(),
      ...(ports.exists(next.path) ? [next.path] : []),
    ]
    const cleaned = removals.map((path) => ({
      path,
      result: ports.remove(path),
    }))
    const failed = cleaned
      .filter((item) => item.result.status === 'error')
      .map((item) => item.path)
    return stop(
      refs,
      `could not write ${next.path}: ${result.error.message}; removed ${cleaned.length - failed.length} file(s) this import had written${failed.length === 0 ? '' : `; could not remove ${failed.join(', ')}`}`,
    )
  }
  return write(0, [])
}

export const importWork =
  (ports: TImportPorts) =>
  (params: TImportParams): TSettlement<TImportOutput> => {
    const references = params.sources
    if (references.length === 0)
      return fail(new Error('cannot import: no source was given'))
    const refs = references.map((reference) => reference.written).join(', ')
    const repository = references.some(
      (reference) => reference.kind === 'github-issue',
    )
      ? ports.repository(params.repoRoot)
      : succeed('')
    if (repository.status === 'error')
      return stop(refs, repository.error.message)
    const documentPath = (
      reference: Extract<TWorkReference, { kind: 'document' }>,
    ): string => resolve(params.cwd, reference.path)
    const keys = references.map((reference) =>
      reference.kind === 'document'
        ? documentPath(reference)
        : reference.kind === 'pi-session'
          ? reference.path
          : reference.kind === 'run'
            ? reference.runId
            : `${(reference.repository || repository.data).toLowerCase()}#${reference.number}`,
    )
    const distinct = references.filter(
      (_, index) => keys.indexOf(keys[index] ?? '') === index,
    )
    const read = (reference: TWorkReference): TSettlement<TReadSource> => {
      const textSource = (
        source: TImportSource,
        body: TImportPlanInput['body'],
        comments: TImportPlanInput['comments'],
      ): TSettlement<TReadSource> =>
        succeed({ kind: 'text', source, body, comments })
      if (reference.kind === 'pi-session') {
        if (params.fork === undefined)
          return stop(
            refs,
            'no Activity was chosen to branch from the conversation',
          )
        const session = ports.session(reference.path)
        if (session.status === 'error')
          return stop(refs, `${reference.path} ${session.error.message}`)
        return succeed({
          kind: 'session',
          source: {
            ...emptySource,
            ...session.data,
            kind: 'pi-session',
            written: reference.written,
            address: reference.path,
            read_at: ports.now(),
            forked_activity: params.fork.activity,
            forked_session_id: params.fork.sessionId,
          },
        })
      }
      if (reference.kind === 'run') {
        const run = ports.run(reference.runId)
        if (run.status === 'error') return stop(refs, run.error.message)
        if (run.data.files.length === 0 && run.data.carried.length === 0)
          return stop(refs, `${reference.runId} carries no text to implement`)
        return succeed({
          kind: 'run',
          run: run.data,
          source: {
            ...emptySource,
            kind: 'run',
            written: reference.written,
            address: reference.runId,
            run_id: reference.runId,
            read_at: ports.now(),
          },
        })
      }
      if (reference.kind === 'github-issue') {
        if (
          reference.repository !== '' &&
          reference.repository.toLowerCase() !== repository.data.toLowerCase()
        )
          return stop(
            refs,
            `it is in ${reference.repository}, and this run works in ${repository.data} — only issues in this repository are imported`,
          )
        const issue = ports.issue(
          repository.data,
          reference.number,
          params.repoRoot,
        )
        if (issue.status === 'error') return stop(refs, issue.error.message)
        const readAt = ports.now()
        if (issue.data.pull_request)
          return stop(
            refs,
            'it is a pull request, and pull requests are not imported',
          )
        return textSource(
          {
            ...emptySource,
            kind: 'github-issue',
            written: reference.written,
            address: issue.data.address,
            read_at: readAt,
            updated_at: issue.data.updated_at,
            number: reference.number,
          },
          {
            address: issue.data.address,
            posted_at: issue.data.posted_at,
            text: issue.data.body,
          },
          issue.data.comments,
        )
      }
      const path = documentPath(reference)
      const rel = relative(params.repoRoot, path)
      if (
        !isAbsolute(rel) &&
        rel !== '..' &&
        !rel.startsWith('../') &&
        params.protectedFiles.some((pattern) => matchesPattern(rel, pattern))
      )
        return stop(refs, `${path} is protected by protected_files`)
      const document = ports.document(path)
      if (document.status === 'error')
        return stop(refs, `${path} ${document.error.message}`)
      const readAt = ports.now()
      return textSource(
        {
          ...emptySource,
          sha256: document.data.sha256,
          head: document.data.head,
          differs_from_head: document.data.differs_from_head,
          kind: 'document',
          written: reference.written,
          address: path,
          read_at: readAt,
        },
        { address: path, posted_at: '', text: document.data.text },
        [],
      )
    }
    const loaded = distinct.map(read)
    const failure = loaded.find((item) => item.status === 'error')
    if (failure?.status === 'error') return failure
    const planned = loaded
      .flatMap((item) => (item.status === 'ok' ? [item.data] : []))
      .map((item): TSettlement<TPlannedSource> => {
        if (item.kind !== 'text') return succeed(item)
        const plan = planImport({
          source: item.source,
          body: item.body,
          comments: item.comments,
          activities: params.activities,
          chain: params.chain,
          repoRoot: params.repoRoot,
          handoffDir: params.handoffDir,
          exists: ports.exists,
        })
        return plan.record === undefined
          ? stop(refs, `${item.source.address} carries no text to implement`)
          : succeed({ kind: 'text', source: item.source, plan })
      })
    const unplannable = planned.find((item) => item.status === 'error')
    if (unplannable?.status === 'error') return unplannable
    const merged = mergeImportPlans({
      planned: planned.flatMap((item) =>
        item.status === 'ok' ? [item.data] : [],
      ),
      repoRoot: params.repoRoot,
      handoffDir: params.handoffDir,
      exists: ports.exists,
    })
    return merged.status === 'error'
      ? stop(refs, merged.error.message)
      : writePlan(ports, refs, merged.data)
  }
