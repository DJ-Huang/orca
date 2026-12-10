import type { CommitMessageModel } from '../../../source-control/ai/generation/commit-message-agent-spec'
import { stripAnsiEscapeSequences } from '../../../terminal/protocol/escape/ansi-escape-sequences'
import { labelFromModelId } from './model-id-label'

// The CLI has no listing flag; --cmd runs its `/model list` slash command without the interactive UI.
export const CODELY_MODEL_LIST_ARGS = ['--cmd', '/model list']

// ○ lists a provider model and ● the one the account runs; error hints use • and prose uses neither.
const MODEL_ROW = /^([○●])\s+(\S+)(.*)$/
const CURRENT_MARKER = /\(current\)/

export function parseCodelyModelList(stdout: string): CommitMessageModel[] {
  const byId = new Map<string, CommitMessageModel>()
  for (const line of stripAnsiEscapeSequences(stdout).split(/\r?\n/)) {
    const match = MODEL_ROW.exec(line.trim())
    const id = match?.[2]
    if (!id) {
      continue
    }
    const model = byId.get(id) ?? { id, label: labelFromModelId(id) }
    // A repeat row still carries the marker's news, even though the id is not new.
    if (match[1] === '●' || CURRENT_MARKER.test(match[3])) {
      model.isDefault = true
    }
    byId.set(id, model)
  }
  return [...byId.values()]
}
