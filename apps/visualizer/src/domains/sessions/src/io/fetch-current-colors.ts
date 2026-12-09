import { errorMessage, settleAsync } from '@polyn/pi-crust-core/typedefs'
import {
  currentColorsFrom,
  noColors,
  type TCurrentColors,
  UNREADABLE_COLORS,
} from '../typedefs/current-colors'

export const createFetchCurrentColors =
  (request?: (...args: Parameters<typeof fetch>) => Promise<Response>) =>
  async (workspace: string, runId: string): Promise<TCurrentColors> => {
    const response = await settleAsync(() =>
      (request ?? fetch)(
        `/api/workspaces/${encodeURIComponent(workspace)}/colors?run=${encodeURIComponent(runId)}`,
      ),
    )
    if (response.status === 'error')
      return noColors(errorMessage(response.error))
    if (!response.data.ok)
      return noColors(
        `current colours request answered ${response.data.status}`,
      )
    const body = await settleAsync(() => response.data.json())
    return body.status === 'ok'
      ? currentColorsFrom(body.data)
      : noColors(UNREADABLE_COLORS)
  }

export const fetchCurrentColors = createFetchCurrentColors()
