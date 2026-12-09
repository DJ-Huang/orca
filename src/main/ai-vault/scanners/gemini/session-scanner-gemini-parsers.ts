import type { AiVaultSession } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import type {
  FileWithMtime,
  ResumableParseFinalizeOptions,
  ResumableSessionParseState
} from '../../session-scanner-types'
import type { TranscriptMessageSink } from '../../transcripts/session-transcript-consumers'
import {
  createGeminiFamilyJsonlSessionResumeState,
  parseGeminiFamilyJsonlSessionFile,
  parseGeminiFamilyJsonlSessionLines,
  parseGeminiFamilySessionContent,
  parseGeminiFamilySessionDocument,
  parseGeminiFamilySessionFile
} from './session-scanner-gemini-family-parsers'

export { geminiSessionContext } from './session-scanner-gemini-family-parsers'

export async function parseGeminiSessionFile(
  file: FileWithMtime,
  platform: NodeJS.Platform = process.platform,
  messages?: TranscriptMessageSink,
  signal?: AbortSignal
): Promise<AiVaultSession | null> {
  return parseGeminiFamilySessionFile('gemini', file, platform, messages, signal)
}

export async function parseGeminiSessionContent(
  file: FileWithMtime,
  content: string,
  platform: NodeJS.Platform = process.platform,
  options: ResumableParseFinalizeOptions = {},
  signal?: AbortSignal
): Promise<AiVaultSession | null> {
  return parseGeminiFamilySessionContent('gemini', file, content, platform, options, signal)
}

export async function parseGeminiJsonlSessionFile(
  file: FileWithMtime,
  platform: NodeJS.Platform,
  messages?: TranscriptMessageSink
): Promise<AiVaultSession | null> {
  return parseGeminiFamilyJsonlSessionFile('gemini', file, platform, messages)
}

export function createGeminiJsonlSessionResumeState(
  file: FileWithMtime,
  messages?: TranscriptMessageSink
): ResumableSessionParseState {
  return createGeminiFamilyJsonlSessionResumeState('gemini', file, messages)
}

export async function parseGeminiJsonlSessionLines(args: {
  file: FileWithMtime
  lines: AsyncIterable<string> | Iterable<string>
  platform: NodeJS.Platform
  options?: ResumableParseFinalizeOptions
  messages?: TranscriptMessageSink
}): Promise<AiVaultSession | null> {
  return parseGeminiFamilyJsonlSessionLines('gemini', args)
}

export async function parseGeminiSessionDocument(
  file: FileWithMtime,
  bytes: AsyncIterable<Buffer>,
  platform: NodeJS.Platform,
  options: ResumableParseFinalizeOptions,
  signal?: AbortSignal,
  messages?: TranscriptMessageSink
): Promise<AiVaultSession | null> {
  return parseGeminiFamilySessionDocument(
    'gemini',
    file,
    bytes,
    platform,
    options,
    signal,
    messages
  )
}
