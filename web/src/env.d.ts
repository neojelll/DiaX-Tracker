interface ImportMetaEnv {
  /** "dev" for the build at /DiaX-Tracker/dev/; unset for the release build. */
  readonly VITE_CHANNEL?: 'dev'
  /** The commit the dev build was made from (pages.yml); unset in local and release builds. */
  readonly VITE_COMMIT_SHA?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
