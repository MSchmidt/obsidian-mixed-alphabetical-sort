"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => MixedAlphabeticalSortPlugin
});
module.exports = __toCommonJS(main_exports);

// node_modules/monkey-around/dist/index.mjs
function around(obj, factories) {
  const removers = Object.keys(factories).map((key) => around1(obj, key, factories[key]));
  return removers.length === 1 ? removers[0] : function() {
    removers.forEach((r) => r());
  };
}
function around1(obj, method, createWrapper) {
  const inherited = obj[method], hadOwn = obj.hasOwnProperty(method), original = hadOwn ? inherited : function() {
    return Object.getPrototypeOf(obj)[method].apply(this, arguments);
  };
  let current = createWrapper(original);
  if (inherited)
    Object.setPrototypeOf(current, inherited);
  Object.setPrototypeOf(wrapper, current);
  obj[method] = wrapper;
  return remove;
  function wrapper(...args) {
    if (current === original && obj[method] === wrapper)
      remove();
    return current.apply(this, args);
  }
  function remove() {
    if (obj[method] === wrapper) {
      if (hadOwn)
        obj[method] = original;
      else
        delete obj[method];
    }
    if (current === original)
      return;
    current = original;
    Object.setPrototypeOf(wrapper, inherited || Function);
  }
}

// src/main.ts
var import_obsidian = require("obsidian");
function supportsSorting(view) {
  const candidate = view;
  return typeof candidate.getSortedFolderItems === "function" && typeof candidate.requestSort === "function" && typeof candidate.sortOrder === "string";
}
var MixedAlphabeticalSortPlugin = class extends import_obsidian.Plugin {
  constructor() {
    super(...arguments);
    this.patches = /* @__PURE__ */ new Map();
    this.collator = new Intl.Collator(void 0, {
      numeric: true,
      sensitivity: "base"
    });
    this.reportedUnsupported = false;
    this.active = false;
  }
  onload() {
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
  syncViews() {
    if (!this.active) return;
    const views = /* @__PURE__ */ new Set();
    for (const leaf of this.app.workspace.getLeavesOfType("file-explorer")) {
      if (supportsSorting(leaf.view)) {
        views.add(leaf.view);
      } else if (!this.reportedUnsupported) {
        this.reportedUnsupported = true;
        console.error("Mixed alphabetical sort: unsupported file explorer sorting API.");
        new import_obsidian.Notice("Mixed alphabetical sort: this Obsidian file explorer version is not supported.");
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
        getSortedFolderItems: (original) => function(folder) {
          const items = original.call(this, folder);
          const order = this.sortOrder;
          if (order !== "alphabetical" && order !== "alphabeticalReverse") {
            return items;
          }
          const direction = order === "alphabeticalReverse" ? -1 : 1;
          return items.slice().sort((a, b) => {
            const aName = a.file instanceof import_obsidian.TFile ? a.file.basename : a.file.name;
            const bName = b.file instanceof import_obsidian.TFile ? b.file.basename : b.file.name;
            const comparison = collator.compare(aName, bName) || collator.compare(a.file.name, b.file.name) || (a.file.path < b.file.path ? -1 : a.file.path > b.file.path ? 1 : 0);
            return comparison * direction;
          });
        }
      });
      this.patches.set(view, remove);
      view.requestSort();
    }
  }
};
