import { z } from 'zod'
import type { runWorkflow } from '../../domains/runs'
import { defineArgs } from '../_args/arg-specs'
import {
  defineCommand,
  reportUsage,
  type TRunnableCommand,
} from '../_args/command'
import { runArgSpec } from '../_args/run-args'
import { runPlanned, runRequest } from './run-request'
export const lifecycleCommand =
  (name: string) => (deps: Readonly<{ runWorkflow: typeof runWorkflow }>) => {
    const { activities, ...rest } = runArgSpec
    const command: TRunnableCommand = defineCommand({
      name,
      group: 'running work',
      summary: `run the ${name} Lifecycle; the same run as crust run "<prompt>" --lifecycle ${name}`,
      examples: [
        `crust ${name} "add a /health endpoint"`,
        `crust ${name} --import '#212'`,
        `crust ${name} --file requests/health.md --name "health endpoint"`,
      ],
      env: [],
      repository: true,
      lifecycle: name,
      args: defineArgs({
        ...rest,
        lifecycle: {
          ...rest.lifecycle,
          schema: z
            .string()
            .superRefine((value, ctx) => {
              if (value !== name)
                ctx.addIssue({
                  code: 'custom',
                  message: `--lifecycle ${value} conflicts with this command, which always runs the ${name} Lifecycle. Run \`crust run "<prompt>" --lifecycle ${value}\` instead.`,
                })
            })
            .optional(),
        },
        activities: {
          ...activities,
          hidden: true,
          schema: z
            .string()
            .superRefine((value, ctx) =>
              ctx.addIssue({
                code: 'custom',
                message: `a lifecycle and a list of Activities cannot both be given. This command always runs the ${name} Lifecycle; got --activities ${value}. Run \`crust run "<prompt>" --activities ${value}\` instead.`,
              }),
            )
            .optional(),
        },
      }),
      handler: (ports) => async (args) => {
        const request = runRequest(ports)(args)
        if (request.status === 'error')
          return reportUsage(ports, command)(request.error.messages)
        return await runPlanned({
          runWorkflow: deps.runWorkflow,
          warn: ports.warn,
        })({
          ...request.data,
          lifecycle: name,
        })
      },
    })
    return command
  }
