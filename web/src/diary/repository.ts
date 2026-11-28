import { db as defaultDb, type DiaryDatabase } from '@/diary/db'
import { normalizeSettings, type Settings } from '@/diary/settings'
import { plusDays, type LocalDate, type LocalDateTime } from '@/diary/time'
import type { DiaryEntry, MealPreset, SavedEntry, SavedPreset } from '@/diary/types'
import type { NightscoutConfig } from '@/nightscout/client'

const SETTINGS_KEY = 'settings'
const LAST_BACKUP_KEY = 'lastBackup'
// Apart from settings on purpose: settings ride in the diary archive, a credential must not.
const NIGHTSCOUT_KEY = 'nightscout'

/**
 * Everything the screens read and write, over one database. Reads return plain arrays; a screen
 * that should follow changes wraps a read in dexie-react-hooks' useLiveQuery.
 */
export function diaryRepository(db: DiaryDatabase = defaultDb) {
  return {
    // ---- Entries ----

    /** Saves a new entry, with its photo if there is one, and returns its id. */
    addEntry: async (entry: DiaryEntry, photo?: Blob | null): Promise<number> =>
      db.transaction('rw', db.entries, db.photos, async () => {
        const id = (await db.entries.add(stripId(entry)))!
        if (photo) await db.photos.put({ entryId: id, blob: photo })
        return id
      }),

    /** Replaces a saved entry. */
    updateEntry: async (entry: SavedEntry): Promise<void> => {
      await db.entries.put(entry)
    },

    /**
     * Deletes an entry with its photo and returns both, for undo. A meal's checks stay: an orphaned
     * check shows as an ordinary reading (see afterMeal.ts).
     */
    deleteEntry: async (id: number): Promise<DeletedEntry | undefined> =>
      db.transaction('rw', db.entries, db.photos, async () => {
        const entry = (await db.entries.get(id)) as SavedEntry | undefined
        if (!entry) return undefined
        const photo = (await db.photos.get(id))?.blob
        await Promise.all([db.entries.delete(id), db.photos.delete(id)])
        return { entry, photo }
      }),

    /** Puts deleted entries back under their old ids, photos included (undo). */
    restoreEntries: async (deleted: DeletedEntry[]): Promise<void> =>
      db.transaction('rw', db.entries, db.photos, async () => {
        await db.entries.bulkPut(deleted.map((d) => d.entry))
        await db.photos.bulkPut(
          deleted.flatMap((d) => (d.photo ? [{ entryId: d.entry.id, blob: d.photo }] : [])),
        )
      }),

    /** Attaches, replaces or (null) removes an entry's photo. */
    setPhoto: async (entryId: number, photo: Blob | null): Promise<void> => {
      if (photo) await db.photos.put({ entryId, blob: photo })
      else await db.photos.delete(entryId)
    },

    /** The ids of the entries that have a photo. */
    photoIds: async (): Promise<number[]> => (await db.photos.toCollection().primaryKeys()) as number[],

    getEntry: (id: number) => db.entries.get(id) as Promise<SavedEntry | undefined>,

    /** Every entry, newest first. */
    allEntries: async (): Promise<SavedEntry[]> =>
      (await db.entries.orderBy('createdAt').reverse().toArray()) as SavedEntry[],

    /** Entries from [from] up to and including [to], newest first. */
    entriesBetween: async (from: LocalDate, to: LocalDate): Promise<SavedEntry[]> =>
      (await db.entries
        .where('createdAt')
        .between(from, plusDays(to, 1), true, false)
        .reverse()
        .toArray()) as SavedEntry[],

    /** The automatic checks of a meal. */
    checksOf: async (mealId: number): Promise<SavedEntry[]> =>
      (await db.entries.where('sourceEntryId').equals(mealId).toArray()) as SavedEntry[],

    // ---- Presets ----

    /** Every preset, by name. */
    allPresets: async (): Promise<SavedPreset[]> =>
      ((await db.presets.toArray()) as SavedPreset[]).sort((a, b) => a.name.localeCompare(b.name, 'ru')),

    /** Saves a new preset or replaces one with an id; returns its id. */
    savePreset: async (preset: MealPreset): Promise<number> =>
      (await (preset.id == null ? db.presets.add(stripId(preset)) : db.presets.put(preset)))!,

    /** Deletes a preset and returns it, for undo. Entries made from it keep their own copy. */
    deletePreset: async (id: number): Promise<SavedPreset | undefined> => {
      const preset = (await db.presets.get(id)) as SavedPreset | undefined
      await db.presets.delete(id)
      return preset
    },

    restorePreset: async (preset: SavedPreset): Promise<void> => {
      await db.presets.put(preset)
    },

    // ---- The whole diary ----

    /** How many entries there are - is the diary empty? */
    countEntries: () => db.entries.count(),

    /**
     * Puts [contents] in place of every entry, preset and photo - in one transaction, so a failure
     * leaves the old diary as it was. Settings are replaced only when the archive has them.
     */
    replaceDiary: async (contents: {
      entries: SavedEntry[]
      presets: MealPreset[]
      photos: Map<number, Blob>
      settings?: Settings | null
    }): Promise<void> =>
      db.transaction('rw', db.entries, db.presets, db.photos, db.values, async () => {
        await Promise.all([db.entries.clear(), db.presets.clear(), db.photos.clear()])
        await db.entries.bulkAdd(contents.entries)
        await db.presets.bulkAdd(contents.presets.map(stripId))
        await db.photos.bulkAdd([...contents.photos].map(([entryId, blob]) => ({ entryId, blob })))
        if (contents.settings) await db.values.put({ key: SETTINGS_KEY, value: contents.settings })
      }),

    /** Everything an archive holds, read in one go. */
    wholeDiary: async () =>
      db.transaction('r', db.entries, db.presets, db.photos, db.values, async () => ({
        entries: (await db.entries.orderBy('createdAt').toArray()) as SavedEntry[],
        presets: (await db.presets.toArray()) as SavedPreset[],
        photos: new Map((await db.photos.toArray()).map((p) => [p.entryId, p.blob])),
        settings: normalizeSettings((await db.values.get(SETTINGS_KEY))?.value),
      })),

    /** When an archive was last saved - for the reminder on Home. */
    lastBackup: async (): Promise<LocalDateTime | null> => {
      const value = (await db.values.get(LAST_BACKUP_KEY))?.value
      return typeof value === 'string' ? value : null
    },

    markBackedUp: async (at: LocalDateTime): Promise<void> => {
      await db.values.put({ key: LAST_BACKUP_KEY, value: at })
    },

    /** The photo of an entry, if it has one. */
    photoOf: async (entryId: number): Promise<Blob | undefined> => (await db.photos.get(entryId))?.blob,

    // ---- Settings ----

    getSettings: async (): Promise<Settings> => normalizeSettings((await db.values.get(SETTINGS_KEY))?.value),

    /** Changes some settings and keeps the rest; returns the result as it will be read back. */
    updateSettings: async (change: Partial<Settings>): Promise<Settings> =>
      db.transaction('rw', db.values, async () => {
        const next = normalizeSettings({
          ...normalizeSettings((await db.values.get(SETTINGS_KEY))?.value),
          ...change,
        })
        await db.values.put({ key: SETTINGS_KEY, value: next })
        return next
      }),

    // ---- Nightscout ----

    /** The connected Nightscout site, null until one is set up (or once disconnected). */
    getNightscout: async (): Promise<NightscoutConfig | null> =>
      normalizeNightscout((await db.values.get(NIGHTSCOUT_KEY))?.value),

    /** Saves the site, or (null) disconnects it. */
    saveNightscout: async (config: NightscoutConfig | null): Promise<void> => {
      if (config) await db.values.put({ key: NIGHTSCOUT_KEY, value: config })
      else await db.values.delete(NIGHTSCOUT_KEY)
    },
  }
}

/** A stored Nightscout config, made safe: a broken row reads as "not connected". */
function normalizeNightscout(stored: unknown): NightscoutConfig | null {
  const s = stored as Partial<NightscoutConfig> | undefined
  if (!s || typeof s.url !== 'string' || s.url === '') return null
  return { url: s.url, token: typeof s.token === 'string' && s.token !== '' ? s.token : null }
}

export type DiaryRepository = ReturnType<typeof diaryRepository>

/** A deleted entry and its photo, kept for undo. */
export interface DeletedEntry {
  entry: SavedEntry
  photo?: Blob
}

/** The repository over this device's diary. */
export const diary = diaryRepository()

/** A record without its id, so the database assigns one. (add/put on an auto-increment table always
 * return the key - the `!` above only narrows Dexie's `number | undefined`.) */
function stripId<T extends { id?: number }>(record: T): T {
  const copy = { ...record }
  delete copy.id
  return copy
}
