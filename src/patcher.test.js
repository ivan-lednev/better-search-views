import { Component, Notice } from "obsidian";
import { Patcher } from "./patcher";

jest.mock(
  "obsidian",
  () => ({
    Component: class {
      addChild(child) {
        return child;
      }
    },
    Notice: jest.fn(),
  }),
  { virtual: true },
);
jest.mock("./ui/solid/render-context-tree", () => ({}));

const removers = [];

beforeEach(() => {
  new Patcher({ register: (remove) => removers.push(remove) }).patchComponent();
});

afterEach(() => {
  while (removers.length) removers.pop()();
  jest.clearAllMocks();
});

class SearchResults {
  addResult(item) {
    return item;
  }
  emptyResults() {}
}

class SearchItem {
  renderContentMatches() {}
}

test("opening a Base first leaves it untouched and still patches search", () => {
  class Base extends Component {
    addResult(file, row) {
      this.results.set(file, row);
    }
  }

  const base = new Base();
  base.searchQuery = null;
  base.results = new Map();
  const original = base.addResult;
  base.addChild({});
  const queue = { dom: base };
  expect(base.addChild(queue)).toBe(queue);
  base.addResult("one.md", 1);

  expect(base.results.get("one.md")).toBe(1);
  expect(base.addResult).toBe(original);
  expect(base.emptyResults).toBeUndefined();
  expect(Notice).not.toHaveBeenCalled();

  const search = new Component();
  search.searchQuery = null;
  const dom = new SearchResults();
  const render = SearchItem.prototype.renderContentMatches;
  search.addChild({ dom });
  const item = new SearchItem();
  expect(dom.addResult(item)).toBe(item);
  expect(item.renderContentMatches).not.toBe(render);
});

test("backlinks wait for a renderable result after an empty result", () => {
  const dom = new SearchResults();
  new Component().addChild({ backlinkDom: dom });
  const render = SearchItem.prototype.renderContentMatches;
  expect(dom.addResult(undefined)).toBeUndefined();
  expect(dom.addResult(null)).toBeNull();
  const item = new SearchItem();
  expect(dom.addResult(item)).toBe(item);
  expect(item.renderContentMatches).not.toBe(render);
  expect(Notice).not.toHaveBeenCalled();
});
