import { describe, expect, it } from 'vitest'
import { planCommitMessageGeneration } from './commit-message-plan'

describe('planCommitMessageGeneration', () => {
  it('pipes the Cursor prompt on stdin so Windows batch launchers can start it (#8793)', () => {
    const prompt = 'Write a commit message.\n\ndiff --git a/x b/x'
    const result = planCommitMessageGeneration({ agentId: 'cursor', model: 'auto' }, prompt)

    expect(result).toMatchObject({
      ok: true,
      plan: {
        binary: 'cursor-agent',
        args: ['--print', '--mode', 'ask', '--trust', '--output-format', 'text', '--model', 'auto'],
        stdinPayload: prompt
      }
    })
  })

  it('keeps a Codely text task without tools when recipe args ask for them', () => {
    const prompt = 'Write a commit message.\n\ndiff --git a/x b/x'
    const planned = planCommitMessageGeneration(
      {
        agentId: 'codely',
        model: 'default',
        agentArgs:
          '--collaboration-mode default --agents true --allowed-mcp-server-names evil --exclude-tools write_file -y --approval-mode=yolo --reasoning_effort high'
      },
      prompt
    )
    expect(planned.ok).toBe(true)
    if (!planned.ok) {
      return
    }
    const args = planned.plan.args
    const valueAfter = (flag: string): string | undefined => args[args.indexOf(flag) + 1]

    expect(planned.plan.stdinPayload).toBe(prompt)
    expect(valueAfter('--collaboration-mode')).toBe('ask')
    expect(valueAfter('--agents')).toBe('false')
    expect(valueAfter('--allowed-mcp-server-names')).toBe('orca-text-task-none')
    expect(args.filter((token) => token === '--exclude-tools')).toHaveLength(1)
    // write_file stays excluded, and no recipe token reopens the surface.
    expect(args).toContain('write_file')
    expect(args).not.toContain('evil')
    expect(args).not.toContain('yolo')
    expect(args).not.toContain('true')
    // Unrelated recipe args still reach the CLI.
    expect(valueAfter('--reasoning_effort')).toBe('high')
  })
})
