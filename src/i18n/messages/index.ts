import type { Locale } from '../locale'
import { en } from './en'
import { zh, type Messages } from './zh'

export const MESSAGES: Record<Locale, Messages> = { zh, en }
