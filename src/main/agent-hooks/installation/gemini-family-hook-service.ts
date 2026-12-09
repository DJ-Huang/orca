import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SFTPWrapper } from 'ssh2'
import type {
  AgentHookInstallState,
  AgentHookInstallStatus
} from '../../../shared/agent-hook-listener/configuration/agent-hook-types'
import {
  buildManagedCommandHook,
  MANAGED_HOOK_TIMEOUT_MILLISECONDS,
  type HookDefinition
} from './configuration/hook-config-schema'
import {
  createManagedCommandMatcher,
  removeManagedCommands
} from './commands/managed-hook-command-matching'
import { buildWindowsAgentHookPostCommand } from './commands/windows-agent-hook-post-command'
import { getSharedManagedScriptPath } from './scripts/managed-hook-script-path'
import { readHooksJson } from './configuration/hooks-json-read'
import { wrapPosixHookCommand } from './commands/posix-hook-command'
import { writeHooksJson } from './configuration/hooks-json-write'
import { writeManagedScript } from './scripts/managed-hook-script-write'
import { wrapWindowsBatchHookCommand } from './commands/windows-direct-cmd-hook-command'
import { refreshManagedScriptIfPresent } from './scripts/managed-hook-script-refresh'
import { readHooksJsonRemote, writeHooksJsonRemote } from './configuration/hooks-json-remote'
import { writeManagedScriptRemote } from './scripts/managed-script-write-remote'
import {
  buildPosixHookPayloadCapture,
  buildPosixHookSpoolLines,
  buildWindowsHookEnvironmentGuardLines
} from './scripts/hook-stdin-contract'
import { posixCurlCommand } from './scripts/hook-post-command'

// Gemini has no permission-prompt hook, so approvals cannot produce an Orca waiting state.
// Gemini uses BeforeTool; remove stale Claude-style PreToolUse registrations below.
const GEMINI_EVENTS = ['BeforeAgent', 'AfterAgent', 'AfterTool', 'BeforeTool'] as const

/** Gemini CLI and the Codely fork share the settings.json hook contract; only names and roots differ. */
export type GeminiFamilyHookProfile = {
  agent: 'gemini' | 'codely'
  /** Per-user config directory name under the home directory. */
  configDirName: '.gemini' | '.codely-cli'
  /** Managed script basename without extension. */
  scriptBaseName: string
  /** Human-readable product name for status details. */
  productName: string
}

const GEMINI_HOOK_PROFILE: GeminiFamilyHookProfile = {
  agent: 'gemini',
  configDirName: '.gemini',
  scriptBaseName: 'gemini-hook',
  productName: 'Gemini'
}

const CODELY_HOOK_PROFILE: GeminiFamilyHookProfile = {
  agent: 'codely',
  configDirName: '.codely-cli',
  scriptBaseName: 'codely-hook',
  productName: 'Codely'
}

export class GeminiFamilyHookService {
  readonly profile: GeminiFamilyHookProfile

  constructor(profile: GeminiFamilyHookProfile) {
    this.profile = profile
  }

  private get configPath(): string {
    return join(homedir(), this.profile.configDirName, 'settings.json')
  }

  private get scriptFileName(): string {
    return process.platform === 'win32'
      ? `${this.profile.scriptBaseName}.cmd`
      : `${this.profile.scriptBaseName}.sh`
  }

  private get scriptPath(): string {
    return getSharedManagedScriptPath(this.scriptFileName)
  }

  private get managedCommand(): string {
    return process.platform === 'win32'
      ? wrapWindowsBatchHookCommand(this.scriptPath)
      : wrapPosixHookCommand(this.scriptPath)
  }

  private parseFailureStatus(configPath: string): AgentHookInstallStatus {
    return {
      agent: this.profile.agent,
      state: 'error',
      configPath,
      managedHooksPresent: false,
      detail: `Could not parse ${this.profile.productName} settings.json`
    }
  }

  private managedScript(target: 'local' | 'posix' = 'local'): string {
    if (target === 'local' && process.platform === 'win32') {
      return [
        '@echo off',
        'setlocal',
        // Reply before guards can exit so the CLI always receives valid hook JSON.
        'echo {}',
        // Refresh endpoint credentials for PTYs that outlive an Orca restart.
        'if defined ORCA_AGENT_HOOK_ENDPOINT if exist "%ORCA_AGENT_HOOK_ENDPOINT%" call "%ORCA_AGENT_HOOK_ENDPOINT%" 2>nul',
        ...buildWindowsHookEnvironmentGuardLines(),
        buildWindowsAgentHookPostCommand(this.profile.agent),
        'exit /b 0',
        ''
      ].join('\r\n')
    }

    return [
      '#!/bin/sh',
      // Reply before guards can exit so the CLI always receives valid hook JSON.
      'printf "{}\\n"',
      ...buildPosixHookPayloadCapture(),
      ...buildPosixHookSpoolLines(this.profile.agent),
      // Refresh endpoint credentials for PTYs that outlive an Orca restart.
      'if [ -n "$ORCA_AGENT_HOOK_ENDPOINT" ] && [ -r "$ORCA_AGENT_HOOK_ENDPOINT" ]; then',
      '  . "$ORCA_AGENT_HOOK_ENDPOINT" 2>/dev/null || :',
      'fi',
      'if [ -z "$ORCA_AGENT_HOOK_PORT" ] || [ -z "$ORCA_AGENT_HOOK_TOKEN" ] || [ -z "$ORCA_PANE_KEY" ]; then',
      '  spool_hook_event',
      '  exit 0',
      'fi',
      // Form encoding handles quotes/newlines in paths; stdin keeps large payloads off the command line.
      `printf '%s' "$payload" | ${posixCurlCommand()} -sS -X POST "http://127.0.0.1:\${ORCA_AGENT_HOOK_PORT}/hook/${this.profile.agent}" \\`,
      '  --connect-timeout 0.5 --max-time 1.5 \\',
      '  -H "Content-Type: application/x-www-form-urlencoded" \\',
      '  -H "X-Orca-Agent-Hook-Token: ${ORCA_AGENT_HOOK_TOKEN}" \\',
      '  --data-urlencode "paneKey=${ORCA_PANE_KEY}" \\',
      '  --data-urlencode "tabId=${ORCA_TAB_ID}" \\',
      '  --data-urlencode "launchToken=${ORCA_AGENT_LAUNCH_TOKEN}" \\',
      '  --data-urlencode "worktreeId=${ORCA_WORKTREE_ID}" \\',
      '  --data-urlencode "env=${ORCA_AGENT_HOOK_ENV}" \\',
      '  --data-urlencode "version=${ORCA_AGENT_HOOK_VERSION}" \\',
      '  --data-urlencode "payload@-" >/dev/null 2>&1 || spool_hook_event',
      'exit 0',
      ''
    ].join('\n')
  }

  async refreshManagedScripts(): Promise<void> {
    await refreshManagedScriptIfPresent(this.scriptPath, this.managedScript())
  }

  getStatus(): AgentHookInstallStatus {
    const configPath = this.configPath
    const config = readHooksJson(configPath)
    if (!config) {
      return this.parseFailureStatus(configPath)
    }

    const command = this.managedCommand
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
    return {
      agent: this.profile.agent,
      state,
      configPath,
      managedHooksPresent,
      detail
    }
  }

  install(): AgentHookInstallStatus {
    const configPath = this.configPath
    const scriptPath = this.scriptPath
    const config = readHooksJson(configPath)
    if (!config) {
      return this.parseFailureStatus(configPath)
    }

    const command = this.managedCommand
    const nextHooks = { ...config.hooks }

    // Match filenames so moved scripts replace stale registrations rather than duplicating them.
    const isManagedCommand = createManagedCommandMatcher(this.scriptFileName)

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

    config.hooks = nextHooks
    writeManagedScript(scriptPath, this.managedScript())
    writeHooksJson(configPath, config)
    return this.getStatus()
  }

  // Remote hooks use POSIX paths and the same event/config contract as local installation.
  async installRemote(sftp: SFTPWrapper, remoteHome: string): Promise<AgentHookInstallStatus> {
    const home = remoteHome.replace(/\/$/, '')
    const remoteConfigPath = `${home}/${this.profile.configDirName}/settings.json`
    const remoteScriptPath = `${home}/.orca/agent-hooks/${this.profile.scriptBaseName}.sh`
    try {
      const config = await readHooksJsonRemote(sftp, remoteConfigPath)
      if (!config) {
        return this.parseFailureStatus(remoteConfigPath)
      }

      const command = wrapPosixHookCommand(remoteScriptPath)
      const nextHooks = { ...config.hooks }
      const isManagedCommand = createManagedCommandMatcher(`${this.profile.scriptBaseName}.sh`)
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
      config.hooks = nextHooks

      // Publish scripts before config so interrupted installs cannot reference missing files.
      // Remote hook syntax is POSIX regardless of the client platform.
      await writeManagedScriptRemote(sftp, remoteScriptPath, this.managedScript('posix'))
      await writeHooksJsonRemote(sftp, remoteConfigPath, config)

      return {
        agent: this.profile.agent,
        state: 'installed',
        configPath: remoteConfigPath,
        managedHooksPresent: true,
        detail: null
      }
    } catch (err) {
      return {
        agent: this.profile.agent,
        state: 'error',
        configPath: remoteConfigPath,
        managedHooksPresent: false,
        detail: err instanceof Error ? err.message : String(err)
      }
    }
  }

  remove(): AgentHookInstallStatus {
    const configPath = this.configPath
    const config = readHooksJson(configPath)
    if (!config) {
      return this.parseFailureStatus(configPath)
    }

    const nextHooks = { ...config.hooks }
    const isManagedCommand = createManagedCommandMatcher(this.scriptFileName)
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

export const geminiHookService = new GeminiFamilyHookService(GEMINI_HOOK_PROFILE)
export const codelyHookService = new GeminiFamilyHookService(CODELY_HOOK_PROFILE)
