import { version } from '../../package.json'
import { CHANNEL } from '@/lib/channel'

/**
 * Which build this is, shown at the bottom of Settings. The version is web/package.json's: the
 * release build is compiled from a tag, so it carries the released version. The dev build follows
 * main, where the version lags behind the code - so it adds the commit it was built from.
 */
export const APP_NAME = CHANNEL === 'dev' ? 'DiaX Dev' : 'DiaX'

/** Short commit hash, set only for the dev build in pages.yml; empty in a local or release build. */
const COMMIT = (import.meta.env.VITE_COMMIT_SHA ?? '').slice(0, 7)

/** "DiaX 0.2.0" or "DiaX Dev 0.2.0 · a1b2c3d". */
export const VERSION_LABEL = `${APP_NAME} ${version}${COMMIT ? ` · ${COMMIT}` : ''}`

/** The bug-report template; the version above goes into its "App version" field. */
export const BUG_REPORT_URL =
  'https://github.com/neojelll/DiaX-Tracker/issues/new?template=bug_report.md'
