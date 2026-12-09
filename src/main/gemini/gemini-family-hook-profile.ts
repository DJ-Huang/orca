import { homedir } from 'node:os'
import { join } from 'node:path'
import { getSharedManagedScriptPath } from '../agent-hooks/installation/scripts/managed-hook-script-path'
import { wrapPosixHookCommand } from '../agent-hooks/installation/commands/posix-hook-command'
import { wrapWindowsBatchHookCommand } from '../agent-hooks/installation/commands/windows-direct-cmd-hook-command'

/** Gemini CLI and the Codely fork share the settings.json hook contract; only names and roots differ. */
export type GeminiFamilyHookProfile = {
  agent: 'gemini' | 'codely'
  /** Per-user config directory under the home directory. */
  configDirName: '.gemini' | '.codely-cli'
  /** Managed script basename without extension. */
  scriptBaseName: string
  /** Human-readable product name for status details. */
  productName: string
}

export const GEMINI_PROFILE: GeminiFamilyHookProfile = {
  agent: 'gemini',
  configDirName: '.gemini',
  scriptBaseName: 'gemini-hook',
  productName: 'Gemini'
}

export const CODELY_PROFILE: GeminiFamilyHookProfile = {
  agent: 'codely',
  configDirName: '.codely-cli',
  scriptBaseName: 'codely-hook',
  productName: 'Codely'
}

export function getConfigPath(profile: GeminiFamilyHookProfile): string {
  return join(homedir(), profile.configDirName, 'settings.json')
}

export function getManagedScriptFileName(profile: GeminiFamilyHookProfile): string {
  return process.platform === 'win32'
    ? `${profile.scriptBaseName}.cmd`
    : `${profile.scriptBaseName}.sh`
}

export function getManagedScriptPath(profile: GeminiFamilyHookProfile): string {
  return getSharedManagedScriptPath(getManagedScriptFileName(profile))
}

export function getManagedCommand(scriptPath: string): string {
  return process.platform === 'win32'
    ? wrapWindowsBatchHookCommand(scriptPath)
    : getPosixManagedCommand(scriptPath)
}

// The script answers {} before any guard, so the skipped-script path answers the same.
export function getPosixManagedCommand(scriptPath: string): string {
  return wrapPosixHookCommand(scriptPath, {}, { fallbackStdout: '{}' })
}
