import type { SFTPWrapper } from 'ssh2'
import type {
  AgentHookInstallState,
  AgentHookInstallStatus
} from '../../shared/agent-hook-listener/configuration/agent-hook-types'
import {
  buildManagedCommandHook,
  MANAGED_HOOK_TIMEOUT_MILLISECONDS,
  type HookDefinition,
  type HooksConfig
} from '../agent-hooks/installation/configuration/hook-config-schema'
import {
  createManagedCommandMatcher,
  removeManagedCommands
} from '../agent-hooks/installation/commands/managed-hook-command-matching'
import { buildWindowsAgentHookPostCommand } from '../agent-hooks/installation/commands/windows-agent-hook-post-command'
import { readHooksJson } from '../agent-hooks/installation/configuration/hooks-json-read'
import { writeHooksJson } from '../agent-hooks/installation/configuration/hooks-json-write'
import { writeManagedScript } from '../agent-hooks/installation/scripts/managed-hook-script-write'
import { refreshManagedScriptIfPresent } from '../agent-hooks/installation/scripts/managed-hook-script-refresh'
import {
  readHooksJsonRemoteWithRaw,
  writeHooksJsonRemote
} from '../agent-hooks/installation/configuration/hooks-json-remote'
import { writeManagedScriptRemote } from '../agent-hooks/installation/scripts/managed-script-write-remote'
import {
  WINDOWS_HOOK_ENDPOINT_LOAD_COMMAND,
  buildPosixHookPayloadCapture,
  buildPosixHookSpoolLines,
  buildWindowsHookEnvironmentGuardLines
} from '../agent-hooks/installation/scripts/hook-stdin-contract'
import { buildPosixFormHookPostCommand } from '../agent-hooks/installation/scripts/hook-post-command'
import {
  buildPosixScrubSafeEnvRestoreLines,
  buildWindowsScrubSafeEnvRestoreLines
} from '../../shared/agent-hook-listener/transport/agent-hook-scrub-safe-env'
import {
  CODELY_PROFILE,
  GEMINI_PROFILE,
  getConfigPath,
  getManagedCommand,
  getManagedScriptFileName,
  getManagedScriptPath,
  getPosixManagedCommand,
  type GeminiFamilyHookProfile
} from './gemini-family-hook-profile'

// Gemini has no permission-prompt hook, so approvals cannot produce an Orca waiting state.
// Gemini uses BeforeTool; remove stale Claude-style PreToolUse registrations below.
const GEMINI_EVENTS = ['BeforeAgent', 'AfterAgent', 'AfterTool', 'BeforeTool'] as const

export function getManagedScript(
  target: 'local' | 'posix' = 'local',
  profile: GeminiFamilyHookProfile = GEMINI_PROFILE
): string {
  if (target === 'local' && process.platform === 'win32') {
    return [
      '@echo off',
      // Delayed expansion corrupts literal ! characters in paths and hook coordinates.
      'setlocal DisableDelayedExpansion',
      // Reply before guards can exit so the CLI always receives valid hook JSON.
      'echo {}',
      // Codely scrubs KEY/TOKEN-named hook env; recover pane identity before any guard reads it.
      ...buildWindowsScrubSafeEnvRestoreLines(),
      // Refresh endpoint credentials for PTYs that outlive an Orca restart.
      WINDOWS_HOOK_ENDPOINT_LOAD_COMMAND,
      ...buildWindowsHookEnvironmentGuardLines(),
      buildWindowsAgentHookPostCommand(profile.agent),
      'exit /b 0',
      ''
    ].join('\r\n')
  }

  return [
    '#!/bin/sh',
    // Reply before guards can exit so the CLI always receives valid hook JSON.
    'printf "{}\\n"',
    // Codely scrubs KEY/TOKEN-named hook env; recover pane identity before the spool or guards read it.
    ...buildPosixScrubSafeEnvRestoreLines(),
    ...buildPosixHookPayloadCapture(),
    ...buildPosixHookSpoolLines(profile.agent),
    // Refresh endpoint credentials for PTYs that outlive an Orca restart.
    'if [ -n "$ORCA_AGENT_HOOK_ENDPOINT" ] && [ -r "$ORCA_AGENT_HOOK_ENDPOINT" ]; then',
    '  . "$ORCA_AGENT_HOOK_ENDPOINT" 2>/dev/null || :',
    'fi',
    'if [ -z "$ORCA_AGENT_HOOK_PORT" ] || [ -z "$ORCA_AGENT_HOOK_TOKEN" ] || [ -z "$ORCA_PANE_KEY" ]; then',
    '  spool_hook_event',
    '  exit 0',
    'fi',
    // Form fields preserve arbitrary path text; stdin and curl -K keep payloads and tokens off argv.
    ...buildPosixFormHookPostCommand({
      pathname: `/hook/${profile.agent}`,
      includeLaunchToken: true,
      dataUrlencodeFields: [
        'paneKey=${ORCA_PANE_KEY}',
        'tabId=${ORCA_TAB_ID}',
        'worktreeId=${ORCA_WORKTREE_ID}',
        'env=${ORCA_AGENT_HOOK_ENV}',
        'version=${ORCA_AGENT_HOOK_VERSION}'
      ],
      suffix: ' >/dev/null 2>&1 || spool_hook_event'
    }),
    'exit 0',
    ''
  ].join('\n')
}

/** Orca's hooks replace any it wrote earlier; the user's own hooks stay. */
function withManagedHooks(
  config: HooksConfig,
  command: string,
  scriptFileName: string
): HooksConfig['hooks'] {
  // Match filenames so moved scripts replace stale registrations rather than duplicating them.
  const isManagedCommand = createManagedCommandMatcher(scriptFileName)
  const nextHooks = { ...config.hooks }
  const managedEvents = new Set<string>(GEMINI_EVENTS)

  for (const [eventName, definitions] of Object.entries(nextHooks)) {
    if (managedEvents.has(eventName)) {
      continue
    }
    if (!Array.isArray(definitions)) {
      continue
    }
    const cleaned = removeManagedCommands(definitions, isManagedCommand)
    if (cleaned.length === 0) {
      delete nextHooks[eventName]
    } else {
      nextHooks[eventName] = cleaned
    }
  }

  for (const eventName of GEMINI_EVENTS) {
    const current = Array.isArray(nextHooks[eventName]) ? nextHooks[eventName] : []
    const cleaned = removeManagedCommands(current, isManagedCommand)
    const definition: HookDefinition = {
      // Gemini-family hook timeouts use milliseconds.
      hooks: [buildManagedCommandHook(command, MANAGED_HOOK_TIMEOUT_MILLISECONDS)]
    }
    nextHooks[eventName] = [...cleaned, definition]
  }
  return nextHooks
}

function remoteError(
  agent: GeminiFamilyHookProfile['agent'],
  configPath: string,
  detail: string
): AgentHookInstallStatus {
  return { agent, state: 'error', configPath, managedHooksPresent: false, detail }
}

export class GeminiFamilyHookService {
  private readonly profile: GeminiFamilyHookProfile

  constructor(profile: GeminiFamilyHookProfile) {
    this.profile = profile
  }

  async refreshManagedScripts(): Promise<void> {
    await refreshManagedScriptIfPresent(
      getManagedScriptPath(this.profile),
      getManagedScript('local', this.profile)
    )
  }

  getStatus(): AgentHookInstallStatus {
    const configPath = getConfigPath(this.profile)
    const scriptPath = getManagedScriptPath(this.profile)
    const config = readHooksJson(configPath)
    if (!config) {
      return {
        agent: this.profile.agent,
        state: 'error',
        configPath,
        managedHooksPresent: false,
        detail: `Could not parse ${this.profile.productName} settings.json`
      }
    }

    const command = getManagedCommand(scriptPath)
    const missing: string[] = []
    let presentCount = 0
    for (const eventName of GEMINI_EVENTS) {
      const definitions = Array.isArray(config.hooks?.[eventName]) ? config.hooks![eventName]! : []
      const hasCommand = definitions.some((definition) =>
        (definition.hooks ?? []).some((hook) => hook.command === command)
      )
      if (hasCommand) {
        presentCount += 1
      } else {
        missing.push(eventName)
      }
    }
    const managedHooksPresent = presentCount > 0
    let state: AgentHookInstallState
    let detail: string | null
    if (missing.length === 0) {
      state = 'installed'
      detail = null
    } else if (presentCount === 0) {
      state = 'not_installed'
      detail = null
    } else {
      state = 'partial'
      detail = `Managed hook missing for events: ${missing.join(', ')}`
    }
    return { agent: this.profile.agent, state, configPath, managedHooksPresent, detail }
  }

  install(): AgentHookInstallStatus {
    const configPath = getConfigPath(this.profile)
    const scriptPath = getManagedScriptPath(this.profile)
    const config = readHooksJson(configPath)
    if (!config) {
      return {
        agent: this.profile.agent,
        state: 'error',
        configPath,
        managedHooksPresent: false,
        detail: `Could not parse ${this.profile.productName} settings.json`
      }
    }

    const command = getManagedCommand(scriptPath)
    config.hooks = withManagedHooks(config, command, getManagedScriptFileName(this.profile))
    writeManagedScript(scriptPath, getManagedScript('local', this.profile))
    writeHooksJson(configPath, config)
    return this.getStatus()
  }

  // Remote hooks use POSIX paths and the same event/config contract as local installation.
  async installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    const home = remoteHome.replace(/\/$/, '')
    const remoteConfigPath = `${home}/${this.profile.configDirName}/settings.json`
    const remoteScriptPath = `${home}/.orca/agent-hooks/${this.profile.scriptBaseName}.sh`
    const agent = this.profile.agent
    try {
      const command = getPosixManagedCommand(remoteScriptPath)
      // Publish scripts before config so interrupted installs cannot reference missing files.
      // Remote hook syntax is POSIX regardless of the client platform.
      await writeManagedScriptRemote(
        sftp,
        remoteScriptPath,
        getManagedScript('posix', this.profile)
      )
      for (let attempt = 0; ; attempt++) {
        const snapshot = await readHooksJsonRemoteWithRaw(sftp, remoteConfigPath)
        if (!snapshot.config) {
          return remoteError(
            agent,
            remoteConfigPath,
            `Could not parse remote ${this.profile.productName} settings.json`
          )
        }
        // A save after the read is kept; re-read and redo the merge on the user's revision.
        const next = {
          ...snapshot.config,
          hooks: withManagedHooks(snapshot.config, command, `${this.profile.scriptBaseName}.sh`)
        }
        if (
          await writeHooksJsonRemote(sftp, remoteConfigPath, next, { computedFrom: snapshot.raw })
        ) {
          return {
            agent,
            state: 'installed',
            configPath: remoteConfigPath,
            managedHooksPresent: true,
            detail: null
          }
        }
        if (attempt === 2) {
          return remoteError(
            agent,
            remoteConfigPath,
            `${remoteConfigPath} kept changing while Orca updated it`
          )
        }
      }
    } catch (err) {
      return {
        agent,
        state: 'error',
        configPath: remoteConfigPath,
        managedHooksPresent: false,
        detail: err instanceof Error ? err.message : String(err)
      }
    }
  }

  remove(): AgentHookInstallStatus {
    const configPath = getConfigPath(this.profile)
    const config = readHooksJson(configPath)
    if (!config) {
      return {
        agent: this.profile.agent,
        state: 'error',
        configPath,
        managedHooksPresent: false,
        detail: `Could not parse ${this.profile.productName} settings.json`
      }
    }

    const nextHooks = { ...config.hooks }
    const isManagedCommand = createManagedCommandMatcher(getManagedScriptFileName(this.profile))
    for (const [eventName, definitions] of Object.entries(nextHooks)) {
      if (!Array.isArray(definitions)) {
        continue
      }
      const cleaned = removeManagedCommands(definitions, isManagedCommand)
      if (cleaned.length === 0) {
        delete nextHooks[eventName]
      } else {
        nextHooks[eventName] = cleaned
      }
    }
    config.hooks = nextHooks
    writeHooksJson(configPath, config)
    return this.getStatus()
  }
}

export const geminiHookService = new GeminiFamilyHookService(GEMINI_PROFILE)
export const codelyHookService = new GeminiFamilyHookService(CODELY_PROFILE)
