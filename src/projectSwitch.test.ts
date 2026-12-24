import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createProjectSwitchController,
  type ProjectSwitchCurrent,
} from "./projectSwitch";

type Doc = { label: string };
type Loaded = { id: string };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function harness(initial: ProjectSwitchCurrent<Doc>) {
  let current: ProjectSwitchCurrent<Doc> | null = initial;
  const adopted: Loaded[] = [];
  const saveProject = vi.fn(async (_args: { id: string; name: string; doc: string }) => ({ ok: true }));
  const adoptProject = vi.fn((loaded: Loaded) => {
    adopted.push(loaded);
    current = {
      id: loaded.id,
      name: loaded.id,
      doc: { label: loaded.id },
      lastSavedSerialized: JSON.stringify({ label: loaded.id }),
    };
  });
  const controller = createProjectSwitchController<Doc, Loaded>({
    getCurrent: () => current,
    saveProject,
    onSaved: ({ id, serialized }) => {
      if (current?.id === id) current.lastSavedSerialized = serialized;
    },
    adoptProject,
    debounceMs: 900,
  });
  return {
    controller,
    adopted,
    saveProject,
    adoptProject,
    setCurrent: (next: ProjectSwitchCurrent<Doc>) => {
      current = next;
    },
    getCurrent: () => current,
  };
}

const savedDoc = (label: string) => JSON.stringify({ label });

afterEach(() => {
  vi.useRealTimers();
});

describe("project switch data safety", () => {
  it("skips a scheduled save while guarded but still allows explicit flush", async () => {
    vi.useFakeTimers();
    let shouldAutosave = false;
    const h = harness({
      id: "A",
      name: "A",
      doc: { label: "edited" },
      lastSavedSerialized: savedDoc("saved"),
    });
    const guardedController = createProjectSwitchController<Doc, Loaded>({
      getCurrent: h.getCurrent,
      saveProject: h.saveProject,
      adoptProject: h.adoptProject,
      onSaved: ({ id, serialized }) => {
        const current = h.getCurrent();
        if (current?.id === id) current.lastSavedSerialized = serialized;
      },
      shouldAutosave: () => shouldAutosave,
      debounceMs: 900,
    });

    guardedController.scheduleAutosave();
    await vi.advanceTimersByTimeAsync(900);
    expect(h.saveProject).not.toHaveBeenCalled();

    await guardedController.flushCurrent();
    expect(h.saveProject).toHaveBeenCalledWith({
      id: "A",
      name: "A",
      doc: savedDoc("edited"),
    });
  });

  it("flushes the latest edit before 900ms and only then loads the target", async () => {
    vi.useFakeTimers();
    const h = harness({
      id: "A",
      name: "A",
      doc: { label: "saved" },
      lastSavedSerialized: savedDoc("saved"),
    });
    h.controller.scheduleAutosave();
    h.setCurrent({
      id: "A",
      name: "A",
      doc: { label: "latest edit" },
      lastSavedSerialized: savedDoc("saved"),
    });
    await vi.advanceTimersByTimeAsync(899);

    const events: string[] = [];
    const switched = await h.controller.switchProject(async () => {
      events.push("load B");
      return { id: "B" };
    });

    expect(switched).toBe(true);
    expect(h.saveProject).toHaveBeenCalledWith({
      id: "A",
      name: "A",
      doc: savedDoc("latest edit"),
    });
    expect(events).toEqual(["load B"]);
    expect(h.adopted).toEqual([{ id: "B" }]);
  });

  it("saves edits made while the target is loading before adoption", async () => {
    const h = harness({
      id: "A",
      name: "A",
      doc: { label: "before load" },
      lastSavedSerialized: savedDoc("saved"),
    });
    const target = deferred<Loaded>();
    const switching = h.controller.switchProject(() => target.promise);

    await Promise.resolve();
    await Promise.resolve();
    expect(h.saveProject).toHaveBeenCalledTimes(1);

    h.setCurrent({
      id: "A",
      name: "A",
      doc: { label: "edited during load" },
      lastSavedSerialized: savedDoc("before load"),
    });
    target.resolve({ id: "B" });

    await expect(switching).resolves.toBe(true);
    expect(h.saveProject).toHaveBeenLastCalledWith({
      id: "A",
      name: "A",
      doc: savedDoc("edited during load"),
    });
    expect(h.saveProject.mock.invocationCallOrder[1]!).toBeLessThan(
      h.adoptProject.mock.invocationCallOrder[0]!,
    );
    expect(h.adopted).toEqual([{ id: "B" }]);
  });

  it("adopts only the latest result when project opens overlap A→B→A", async () => {
    const h = harness({
      id: "A",
      name: "A",
      doc: { label: "A" },
      lastSavedSerialized: savedDoc("A"),
    });
    const b = deferred<Loaded>();
    const a = deferred<Loaded>();
    const openB = h.controller.switchProject(() => b.promise);
    await Promise.resolve();
    const openA = h.controller.switchProject(() => a.promise);
    await Promise.resolve();

    b.resolve({ id: "B" });
    a.resolve({ id: "A" });
    await expect(Promise.all([openB, openA])).resolves.toEqual([false, true]);
    expect(h.adopted).toEqual([{ id: "A" }]);
  });

  it("waits for an autosave already in flight before fetching the target", async () => {
    vi.useFakeTimers();
    const h = harness({
      id: "A",
      name: "A",
      doc: { label: "edited" },
      lastSavedSerialized: savedDoc("saved"),
    });
    const save = deferred<{ ok: true }>();
    h.saveProject.mockReturnValue(save.promise);
    h.controller.scheduleAutosave();
    await vi.advanceTimersByTimeAsync(900);
    await Promise.resolve();
    await Promise.resolve();

    let loaded = false;
    const switching = h.controller.switchProject(async () => {
      loaded = true;
      return { id: "B" };
    });
    await Promise.resolve();
    expect(loaded).toBe(false);
    save.resolve({ ok: true });
    await expect(switching).resolves.toBe(true);
    expect(loaded).toBe(true);
  });

  it("keeps the current project and rejects a switch when flushing fails", async () => {
    const h = harness({
      id: "A",
      name: "A",
      doc: { label: "unsaved" },
      lastSavedSerialized: savedDoc("saved"),
    });
    h.saveProject.mockRejectedValue(new Error("storage unavailable"));
    const loadTarget = vi.fn(async () => ({ id: "B" }));

    await expect(h.controller.switchProject(loadTarget)).rejects.toThrow("storage unavailable");
    expect(loadTarget).not.toHaveBeenCalled();
    expect(h.adopted).toEqual([]);
    expect(h.getCurrent()).toMatchObject({ id: "A", doc: { label: "unsaved" } });
  });
});
