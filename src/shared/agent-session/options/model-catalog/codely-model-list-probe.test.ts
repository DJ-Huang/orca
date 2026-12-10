import { describe, expect, it } from 'vitest'
import { parseCodelyModelList } from './codely-model-list-probe'

// `codely --cmd "/model list"` as it writes to a pipe: colored rows and a footer hint.
const LISTING = `\u001b[36mFetching models from Codely OAuth...\u001b[0m
\u001b[36mProvider Models:\u001b[0m

\u001b[33mProvider:\u001b[0m Codely OAuth
\u001b[33mEndpoint:\u001b[0m https://codely-litellm.tuanjie.cn/v1/models
\u001b[33mAuth Type:\u001b[0m codely-oauth

\u001b[32mAvailable Models (3):\u001b[0m

\u001b[90m○ \u001b[0mcodely-air
\u001b[90m○ \u001b[0mcodely-glm-5.3
\u001b[32m● \u001b[0m\u001b[32mcodely-minimax-m4\u001b[0m \u001b[32m(current)\u001b[0m

\u001b[90mUse "/model use <model_name>" to switch to a different model\u001b[0m
`

const FAILED_LISTING = `Error: fetch failed
This could be due to:
• Invalid API key or authentication
• Provider doesn't support /v1/models endpoint
`

describe('parseCodelyModelList', () => {
  it('lists the provider rows and marks the model the account runs', () => {
    expect(parseCodelyModelList(LISTING).map((row) => [row.id, row.isDefault === true])).toEqual([
      ['codely-air', false],
      ['codely-glm-5.3', false],
      ['codely-minimax-m4', true]
    ])
  })

  it('lists nothing from a failed listing', () => {
    expect(parseCodelyModelList(FAILED_LISTING)).toEqual([])
  })
})
