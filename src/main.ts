import { around } from "monkey-around";
import { Notice, Plugin, TFile, type TAbstractFile, type TFolder, type View } from "obsidian";

interface ExplorerItem {
  file: TAbstractFile;
}

// File explorer does not expose a public sorting hook.
interface FileExplorerView extends View {
  sortOrder: string;
  getSortedFolderItems(folder: TFolder): ExplorerItem[];
  requestSort(): void;
}

function supportsSorting(view: View): view is FileExplorerView {
  const candidate = view as Partial<FileExplorerView>;
  return (
    typeof candidate.getSortedFolderItems === "function" &&
    typeof candidate.requestSort === "function" &&
    typeof candidate.sortOrder === "string"
  );
}

export default class MixedAlphabeticalSortPlugin extends Plugin {
  private readonly patches = new Map<FileExplorerView, () => void>();
  private readonly collator = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: "base",
  });
  private reportedUnsupported = false;
  private active = false;

  onload(): void {
    this.active = true;
    this.register(() => {
      this.active = false;
      for (const [view, remove] of this.patches) {
        remove();
        view.requestSort();
      }
      this.patches.clear();
    });
    this.app.workspace.onLayoutReady(() => this.syncViews());
    this.registerEvent(this.app.workspace.on("layout-change", () => this.syncViews()));
  }

  private syncViews(): void {
    if (!this.active) return;
    const views = new Set<FileExplorerView>();
    for (const leaf of this.app.workspace.getLeavesOfType("file-explorer")) {
      if (supportsSorting(leaf.view)) {
        views.add(leaf.view);
      } else if (!this.reportedUnsupported) {
        this.reportedUnsupported = true;
        console.error("Mixed alphabetical sort: unsupported file explorer sorting API.");
        new Notice("Mixed alphabetical sort: this Obsidian file explorer version is not supported.");
      }
    }

    for (const [view, remove] of this.patches) {
      if (!views.has(view)) {
        remove();
        this.patches.delete(view);
      }
    }

    const collator = this.collator;
    for (const view of views) {
      if (this.patches.has(view)) continue;
      const remove = around(view, {
        getSortedFolderItems: (original) =>
          function (this: FileExplorerView, folder) {
            const items = original.call(this, folder);
            const order = this.sortOrder;
            if (order !== "alphabetical" && order !== "alphabeticalReverse") {
              return items;
            }
            const direction = order === "alphabeticalReverse" ? -1 : 1;
            return items.slice().sort((a, b) => {
              const aName = a.file instanceof TFile ? a.file.basename : a.file.name;
              const bName = b.file instanceof TFile ? b.file.basename : b.file.name;
              const comparison =
                collator.compare(aName, bName) ||
                collator.compare(a.file.name, b.file.name) ||
                (a.file.path < b.file.path ? -1 : a.file.path > b.file.path ? 1 : 0);
              return comparison * direction;
            });
          },
      });
      this.patches.set(view, remove);
      view.requestSort();
    }
  }
}
