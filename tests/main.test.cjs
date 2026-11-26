const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

class TFolder {
  constructor(path, children = []) {
    this.path = path;
    this.name = path.split("/").pop();
    this.children = children;
  }
}

class TFile {
  constructor(path) {
    this.path = path;
    this.name = path.split("/").pop();
    const dot = this.name.lastIndexOf(".");
    this.basename = dot < 0 ? this.name : this.name.slice(0, dot);
  }
}

function createHost(files = []) {
  const root = new TFolder("/", files);
  const notices = [];
  const listeners = new Set();
  const workspace = {
    leaves: [],
    ready: null,
    getLeavesOfType(type) {
      assert.equal(type, "file-explorer");
      return this.leaves;
    },
    onLayoutReady(callback) { this.ready = callback; },
    on(event, callback) {
      assert.equal(event, "layout-change");
      listeners.add(callback);
      return callback;
    },
  };
  class Plugin {
    constructor(app) { this.app = app; this.cleanups = []; }
    register(callback) { this.cleanups.push(callback); }
    registerEvent(callback) { this.register(() => listeners.delete(callback)); }
    unload() { for (const cleanup of this.cleanups.reverse()) cleanup(); }
  }
  class Notice {
    constructor(message) { notices.push(message); }
  }
  const module = { exports: {} };
  const code = readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    console,
    Intl,
    require(name) {
      assert.equal(name, "obsidian", "the installed bundle must not need other packages");
      return { Plugin, Notice, TFile };
    },
  });
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  function makeView() {
    return {
      sortOrder: "alphabetical",
      requests: 0,
      lastItems: [],
      getSortedFolderItems(folder) {
        const items = folder.children.map((file) => ({ file }));
        items.sort((a, b) => {
          const aFolder = a.file instanceof TFolder;
          const bFolder = b.file instanceof TFolder;
          if (aFolder !== bFolder) return aFolder ? -1 : 1;
          return collator.compare(a.file.name, b.file.name);
        });
        return items;
      },
      requestSort() {
        this.requests++;
        this.lastItems = this.getSortedFolderItems(root);
      },
    };
  }
  const view = makeView();
  workspace.leaves = [{ view }];
  const plugin = new module.exports.default({ workspace });
  plugin.onload();
  function changeLayout() { for (const callback of listeners) callback(); }
  function names(items) { return Array.from(items, (item) => item.file.name); }
  return { root, view, plugin, workspace, notices, makeView, changeLayout, names };
}

test("installation folder matches manifest and bundle exports a loadable plugin", () => {
  const directory = path.join(__dirname, "..");
  const manifest = JSON.parse(readFileSync(path.join(directory, "manifest.json"), "utf8"));
  assert.equal(path.basename(directory), manifest.id);
  const host = createHost();
  host.workspace.ready();
  host.plugin.unload();
});

test("mixes files and folders when layout becomes ready", () => {
  const host = createHost([
    new TFolder("Dates"),
    new TFile("Cherry.md"),
    new TFolder("Banana"),
    new TFile("Apple.md"),
  ]);
  assert.equal(host.view.requests, 0);
  host.workspace.ready();
  assert.deepEqual(host.names(host.view.lastItems), ["Apple.md", "Banana", "Cherry.md", "Dates"]);
  assert.equal(host.view.requests, 1);
  host.plugin.unload();
});

test("supports reverse alphabetical order and leaves date sorting unchanged", () => {
  const host = createHost([new TFolder("Zebra"), new TFile("Apple.md")]);
  const original = host.view.getSortedFolderItems;
  host.workspace.ready();
  host.view.sortOrder = "alphabeticalReverse";
  assert.deepEqual(host.names(host.view.getSortedFolderItems(host.root)), ["Zebra", "Apple.md"]);
  for (const order of [
    "byModifiedTime", "byModifiedTimeReverse", "byCreatedTime", "byCreatedTimeReverse",
  ]) {
    host.view.sortOrder = order;
    assert.deepEqual(
      host.names(host.view.getSortedFolderItems(host.root)),
      host.names(original.call(host.view, host.root)),
    );
  }
  host.plugin.unload();
});

test("uses natural case-insensitive names and deterministic ties", () => {
  const host = createHost([
    new TFile("Note 10.md"),
    new TFolder("Note 2"),
    new TFile("alpha.md"),
    new TFolder("Beta"),
    new TFile("Note 2.md"),
  ]);
  host.workspace.ready();
  assert.deepEqual(host.names(host.view.lastItems), [
    "alpha.md", "Beta", "Note 2", "Note 2.md", "Note 10.md",
  ]);
  host.plugin.unload();
});

test("sorts each nested folder without modifying folder children", () => {
  const children = [new TFolder("Parent/Zebra"), new TFile("Parent/Apple.md")];
  const nested = new TFolder("Parent", children);
  const host = createHost([nested]);
  host.workspace.ready();
  assert.deepEqual(host.names(host.view.getSortedFolderItems(nested)), ["Apple.md", "Zebra"]);
  assert.equal(nested.children, children);
  assert.deepEqual(children.map((file) => file.name), ["Zebra", "Apple.md"]);
  nested.children.push(new TFile("Parent/Banana.md"));
  assert.deepEqual(host.names(host.view.getSortedFolderItems(nested)), [
    "Apple.md", "Banana.md", "Zebra",
  ]);
  children[0].name = "Aardvark";
  children[0].path = "Parent/Aardvark";
  assert.deepEqual(host.names(host.view.getSortedFolderItems(nested)), [
    "Aardvark", "Apple.md", "Banana.md",
  ]);
  host.plugin.unload();
});

test("patches newly opened explorers once and cleans up closed views", () => {
  const host = createHost([new TFolder("Zebra"), new TFile("Apple.md")]);
  const original = host.view.getSortedFolderItems;
  host.workspace.ready();
  host.changeLayout();
  assert.equal(host.view.requests, 1);
  const second = host.makeView();
  host.workspace.leaves.push({ view: second });
  host.changeLayout();
  assert.deepEqual(host.names(second.lastItems), ["Apple.md", "Zebra"]);
  host.workspace.leaves = [{ view: second }];
  host.changeLayout();
  assert.equal(host.view.getSortedFolderItems, original);
  host.plugin.unload();
});

test("disabling restores the native method and refreshes folders-first order", () => {
  const host = createHost([new TFolder("Zebra"), new TFile("Apple.md")]);
  const original = host.view.getSortedFolderItems;
  host.workspace.ready();
  host.plugin.unload();
  assert.equal(host.view.getSortedFolderItems, original);
  assert.deepEqual(host.names(host.view.lastItems), ["Zebra", "Apple.md"]);
});

test("disabling before layout ready prevents a late callback from reapplying the plugin", () => {
  const host = createHost([new TFolder("Zebra"), new TFile("Apple.md")]);
  const original = host.view.getSortedFolderItems;
  host.plugin.unload();
  host.workspace.ready();
  assert.equal(host.view.getSortedFolderItems, original);
  assert.equal(host.view.requests, 0);
});

test("reports an unsupported API once instead of claiming it is sorting", () => {
  const host = createHost();
  host.workspace.leaves = [{ view: {} }];
  host.workspace.ready();
  host.changeLayout();
  assert.equal(host.notices.length, 1);
  assert.match(host.notices[0], /not supported/);
  host.plugin.unload();
});
