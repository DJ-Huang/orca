import { homedir } from 'node:os'
import { join } from 'node:path'
import { resolveAbsoluteDirOverride } from '../../../../shared/file-access/absolute-dir-override'
import { sessionRootDirs } from '../../discovery/session-scanner-roots'
import type { AiVaultAgentSource } from '../../discovery/session-scanner-agent-sources'

/** Codely CLI keeps Gemini CLI's `<home>/tmp/<project-hash>/chats` layout under its own home. */
export function codelySessionsDir(): string {
  return join(
    resolveAbsoluteDirOverride(process.env.CODELY_CLI_HOME, join(homedir(), '.codely-cli')),
    'tmp'
  )
}

export const CODELY_AGENT_SOURCE: AiVaultAgentSource = {
  rootDirs: (_options, wslHomeDirs) =>
    sessionRootDirs(codelySessionsDir(), wslHomeDirs, ['.codely-cli', 'tmp']),
  extensions: ['.json', '.jsonl']
}
