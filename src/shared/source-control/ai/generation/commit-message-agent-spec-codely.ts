import {
  CODELY_MODEL_LIST_ARGS,
  parseCodelyModelList
} from '../../../agent-session/options/model-catalog/codely-model-list-probe'
import type { CommitMessageAgentSpec } from './commit-message-agent-spec'
import {
  CODELY_TEXT_TASK_EXCLUDED_TOOLS,
  CODELY_TEXT_TASK_NO_MCP_SERVER
} from './codely-recipe-options'

export const CODELY_COMMIT_MESSAGE_AGENT_SPEC: CommitMessageAgentSpec = {
  id: 'codely',
  modelFlag: [{ aliases: ['--model', '-m'] }],
  effortFlag: [],
  label: 'Codely CLI',
  binary: 'codely',
  // -p would append to piped stdin and put diffs on argv, so stdin alone carries the prompt.
  promptDelivery: 'stdin',
  buildArgs: ({ model }) => [
    '--output-format',
    'text',
    // Staged patches are attacker-influenced; ask mode plus the exclusions leave the run without tools.
    '--collaboration-mode',
    'ask',
    '--agents',
    'false',
    '--allowed-mcp-server-names',
    CODELY_TEXT_TASK_NO_MCP_SERVER,
    '--exclude-tools',
    ...CODELY_TEXT_TASK_EXCLUDED_TOOLS,
    ...(model && model !== 'default' ? ['--model', model] : [])
  ],
  singletonOptions: [['--model', '-m']],
  modelSource: 'dynamic',
  modelDiscovery: {
    binary: 'codely',
    args: CODELY_MODEL_LIST_ARGS,
    parse: parseCodelyModelList
  },
  // default omits --model so the CLI's own configured model runs; it is not a real model ID.
  models: [{ id: 'default', label: 'Config default' }],
  defaultModelId: 'default'
}
