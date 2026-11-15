import { DAY, type Duration, HOUR, inSeconds, MINUTE, readInt, SECOND } from './time.ts'

/** The rules of a person's bets. Kept in the vault, as `settings.json`. */
export interface BetSettings {
  /** The longest estimate a bet may have. Anything longer is a project. */
  maxBet: Duration
  /** How many projects may be live at once. */
  projectLimit: number
  /** Pool lines untouched for this many days fade out of the usual view. */
  poolFadeDays: number
  /** How many finished bets the ledger's rolling numbers cover. */
  ledgerWindow: number
  /** Whether a bet opens in focus mode as soon as it starts. */
  focusOnStart: boolean
}

/** An hour: past that, attention wanders and the bet stops meaning much. */
export const DEFAULT_MAX_BET: Duration = HOUR
export const HARD_MAX_BET: Duration = 24 * HOUR

/**
 * Written with every save. Settings stored before version 2 carry the old
 * eight hours for the longest bet, which load as the hour it is now.
 */
export const SETTINGS_VERSION = 2
const LEGACY_MAX_BET: Duration = 8 * HOUR

export const DEFAULT_SETTINGS: BetSettings = {
  maxBet: DEFAULT_MAX_BET,
  projectLimit: 4,
  poolFadeDays: 30,
  ledgerWindow: 20,
  focusOnStart: true,
}

/** The ranges each setting is kept within. */
export const SETTINGS_RANGE = {
  maxBet: { min: MINUTE, max: HARD_MAX_BET },
  projectLimit: { min: 1, max: 20 },
  poolFadeDays: { min: 1, max: 365 },
  ledgerWindow: { min: 5, max: 200 },
} as const

export function poolFade(settings: BetSettings): Duration {
  return settings.poolFadeDays * DAY
}

const clamp = (value: number, range: { min: number; max: number }) => Math.min(range.max, Math.max(range.min, value))

/** Settings as a file gives them. Anything missing takes its default, and anything out of range is brought within it. */
export function settingsFromJson(json: Record<string, unknown>): BetSettings {
  const version = readInt(json.version, 1)
  let maxSeconds = readInt(json.maxBetSeconds, inSeconds(DEFAULT_SETTINGS.maxBet))
  if (version < 2 && maxSeconds === inSeconds(LEGACY_MAX_BET)) maxSeconds = inSeconds(DEFAULT_SETTINGS.maxBet)
  return {
    maxBet: clamp(maxSeconds * SECOND, SETTINGS_RANGE.maxBet),
    projectLimit: clamp(readInt(json.projectLimit, DEFAULT_SETTINGS.projectLimit), SETTINGS_RANGE.projectLimit),
    poolFadeDays: clamp(readInt(json.poolFadeDays, DEFAULT_SETTINGS.poolFadeDays), SETTINGS_RANGE.poolFadeDays),
    ledgerWindow: clamp(readInt(json.ledgerWindow, DEFAULT_SETTINGS.ledgerWindow), SETTINGS_RANGE.ledgerWindow),
    focusOnStart: typeof json.focusOnStart === 'boolean' ? json.focusOnStart : DEFAULT_SETTINGS.focusOnStart,
  }
}

export function settingsToJson(settings: BetSettings): Record<string, unknown> {
  return {
    version: SETTINGS_VERSION,
    maxBetSeconds: inSeconds(settings.maxBet),
    projectLimit: settings.projectLimit,
    poolFadeDays: settings.poolFadeDays,
    ledgerWindow: settings.ledgerWindow,
    focusOnStart: settings.focusOnStart,
  }
}
