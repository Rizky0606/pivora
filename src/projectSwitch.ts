export interface ProjectSwitchCurrent<TDoc> {
  id: string;
  name: string;
  doc: TDoc;
  lastSavedSerialized: string;
}

export interface ProjectSwitchSaveArgs {
  id: string;
  name: string;
  doc: string;
}

export interface ProjectSwitchControllerOptions<TDoc, TLoaded> {
  getCurrent: () => ProjectSwitchCurrent<TDoc> | null;
  saveProject: (args: ProjectSwitchSaveArgs) => Promise<unknown>;
  adoptProject: (loaded: TLoaded) => void;
  onSaveStarted?: () => void;
  onSaved?: (info: { id: string; serialized: string }) => void;
  onAutosaveError?: (error: unknown) => void;
  shouldAutosave?: () => boolean;
  serialize?: (doc: TDoc) => string;
  debounceMs?: number;
}

export interface ProjectSwitchController<TLoaded> {
  cancelAutosave: () => void;
  flushCurrent: () => Promise<void>;
  scheduleAutosave: () => void;
  switchProject: (loadProject: () => Promise<TLoaded>) => Promise<boolean>;
}

/**
 * Coordinates debounced persistence with project transitions.
 *
 * A transition owns a monotonically increasing request id. Only the latest
 * requested transition may adopt a fetched document. Every transition first
 * flushes the current refs and waits for the shared in-flight save promise.
 */
export function createProjectSwitchController<TDoc, TLoaded>(
  options: ProjectSwitchControllerOptions<TDoc, TLoaded>,
): ProjectSwitchController<TLoaded> {
  const serialize = options.serialize ?? ((doc: TDoc) => JSON.stringify(doc));
  const debounceMs = options.debounceMs ?? 900;
  let pendingSave: Promise<void> | null = null;
  let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  let requestVersion = 0;

  const cancelAutosave = (): void => {
    if (autosaveTimer !== null) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
  };

  const saveCurrent = (current: ProjectSwitchCurrent<TDoc>, serialized: string): Promise<void> => {
    options.onSaveStarted?.();
    const save = Promise.resolve()
      .then(() =>
        options.saveProject({
          id: current.id,
          name: current.name,
          doc: serialized,
        }),
      )
      .then(() => {
        options.onSaved?.({ id: current.id, serialized });
      });
    pendingSave = save;
    save.then(
      () => {
        if (pendingSave === save) pendingSave = null;
      },
      () => {
        if (pendingSave === save) pendingSave = null;
      },
    );
    return save;
  };

  const flushCurrent = async (): Promise<void> => {
    cancelAutosave();
    while (true) {
      const current = options.getCurrent();
      if (!current) return;
      const existingSave = pendingSave;
      if (existingSave) {
        await existingSave;
        continue;
      }
      const serialized = serialize(current.doc);
      if (serialized === current.lastSavedSerialized) return;

      await saveCurrent(current, serialized);
    }
  };

  const scheduleAutosave = (): void => {
    cancelAutosave();
    autosaveTimer = setTimeout(() => {
      autosaveTimer = null;
      if (options.shouldAutosave && !options.shouldAutosave()) return;
      void flushCurrent().catch((error: unknown) => {
        options.onAutosaveError?.(error);
      });
    }, debounceMs);
  };

  const switchProject = async (loadProject: () => Promise<TLoaded>): Promise<boolean> => {
    const version = ++requestVersion;
    try {
      await flushCurrent();
      if (version !== requestVersion) return false;
      const loaded = await loadProject();
      if (version !== requestVersion) return false;
      await flushCurrent();
      if (version !== requestVersion) return false;
      options.adoptProject(loaded);
      return true;
    } catch (error) {
      // An obsolete request must never surface an error or adopt after a newer
      // request has taken over the transition.
      if (version !== requestVersion) return false;
      throw error;
    }
  };

  return {
    cancelAutosave,
    flushCurrent,
    scheduleAutosave,
    switchProject,
  };
}
