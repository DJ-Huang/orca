import { agentChoiceCliApply } from '../../../agent-launch/choices/agent-choice-cli-apply'
import type { AgentSessionOptionCatalog, CatalogModel } from './agent-session-option-catalog-types'
import { parseCodelyModelList } from '../model-catalog/codely-model-list-probe'

/** Private enrichment-gate parser with option-free rows; actual probes parse through agent-model-probe-spec.ts. */
function parseCodelyCatalogModels(stdout: string): CatalogModel[] {
  return parseCodelyModelList(stdout).map((model) => ({ ...model, options: [] }))
}

export const CODELY_SESSION_OPTION_CATALOG: AgentSessionOptionCatalog = {
  // The account's provider owns the list; seed none and let discovery own the picker rows.
  models: [],
  modelApply: agentChoiceCliApply(
    'codely',
    [{ kind: 'value', names: ['-m', '--model'], lift: 'separate-and-long-equals' }],
    '-m'
  ),
  listModels: { command: 'codely --cmd "/model list"', parse: parseCodelyCatalogModels }
}
