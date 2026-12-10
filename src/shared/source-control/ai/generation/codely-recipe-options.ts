// Codely has no tool-free mode: ask mode drops the writers, and these keep everything else off the text task.
export const CODELY_TEXT_TASK_NO_MCP_SERVER = 'orca-text-task-none'

// `--exclude-tools` takes names, not a wildcard, so the whole built-in catalog is listed.
export const CODELY_TEXT_TASK_EXCLUDED_TOOLS: readonly string[] = [
  'activate_skill',
  'analyze_multimedia',
  'compact_history_read',
  'compact_history_search',
  'create_goal',
  'cron_create',
  'cron_delete',
  'cron_list',
  'get_goal',
  'glob',
  'jev_ask',
  'job_create',
  'job_get',
  'job_list',
  'job_update',
  'read_file',
  'read_session_history',
  'replace',
  'search_file_content',
  'send_message_to_task',
  'task',
  'task_output',
  'task_stop',
  'update_goal',
  'vfs_glob',
  'vfs_grep',
  'vfs_index_status',
  'vfs_ls',
  'vfs_read',
  'vfs_refs',
  'vfs_resolve_path',
  'web_fetch',
  'web_search',
  'write_file'
]

const POLICY_BOOLEAN_FLAGS = ['-y', '--yolo']
const POLICY_VALUE_OPTIONS = ['--agents', '--approval-mode', '--collaboration-mode']
const POLICY_ARRAY_OPTIONS = ['--allowed-mcp-server-names', '--exclude-tools']

const matchesOption = (token: string, flag: string): boolean =>
  token === flag || token.startsWith(`${flag}=`)

const takesOperand = (token: string | undefined): boolean =>
  token !== undefined && !token.startsWith('-')

/** Drop args that would hand a text task tools, MCP servers, subagents or auto-approval back. */
export function stripCodelyPolicyArgs(args: string[]): string[] {
  const result: string[] = []
  for (let index = 0; index < args.length; index++) {
    const token = args[index]
    if (token === '--') {
      return [...result, ...args.slice(index)]
    }
    if (POLICY_BOOLEAN_FLAGS.some((flag) => matchesOption(token, flag))) {
      continue
    }
    const valueOption = POLICY_VALUE_OPTIONS.find((flag) => matchesOption(token, flag))
    if (valueOption) {
      if (token === valueOption && takesOperand(args[index + 1])) {
        index += 1
      }
      continue
    }
    const arrayOption = POLICY_ARRAY_OPTIONS.find((flag) => matchesOption(token, flag))
    if (arrayOption) {
      // A yargs array option consumes every following operand.
      if (token === arrayOption) {
        while (takesOperand(args[index + 1])) {
          index += 1
        }
      }
      continue
    }
    result.push(token)
  }
  return result
}
