import { Component, Notice } from "obsidian";
import { around } from "monkey-around";
import { createPositionFromOffsets } from "./metadata-cache-util/position";
import { createContextTree } from "./context-tree/create/create-context-tree";
import { renderContextTree } from "./ui/solid/render-context-tree";
import BetterSearchViewsPlugin from "./plugin";
import { wikiLinkBrackets } from "./patterns";
import { DisposerRegistry } from "./disposer-registry";
import { dedupeMatches } from "./context-tree/dedupe/dedupe-matches";
import { getSectionContaining } from "./metadata-cache-util/section";
import {
  InfinityScroll,
  MatchPosition,
  SearchMatchRange,
  SearchResultDom,
  SearchResultItem,
  SearchVChild,
} from "./types";

const errorTimeout = 10000;

interface SearchChildCandidate extends Component {
  dom?: SearchResultDom;
  backlinkDom?: SearchResultDom;
  addResult?: SearchResultDom["addResult"];
}

function isPropertyMatch(match: SearchMatchRange): match is { key: string } {
  return Object.hasOwn(match, "key");
}

function getHighlightsFromVChild(vChild: SearchVChild): string {
  const { content, matches } = vChild;
  const firstMatch = matches[0];
  if (!firstMatch || isPropertyMatch(firstMatch)) {
    return "";
  }
  const [start, end] = firstMatch;

  return content
    .substring(start, end)
    .toLowerCase()
    .replace(wikiLinkBrackets, "");
}

// Check if a vChild match is inside a code block
function isMatchInCodeBlock(child: SearchVChild): boolean {
  const { content, matches, cache } = child;
  if (!cache?.sections || !matches?.[0]) {
    return false;
  }

  const firstMatch = matches[0];
  // Skip property matches (they have a 'key' property)
  if (isPropertyMatch(firstMatch)) {
    return false;
  }

  const [start, end] = firstMatch;
  const matchPos = createPositionFromOffsets(content, start, end);
  const section = getSectionContaining(matchPos.position, cache.sections);

  return section?.type === "code";
}

function createAddChildPatch(patcher: Patcher) {
  return {
    addChild(old: Component["addChild"]) {
      return function <T extends Component>(this: Component, child: T): T {
        const candidate = child as T & SearchChildCandidate;
        const thisIsSearchView = Object.hasOwn(this, "searchQuery");
        const domToPatch = [
          candidate?.dom,
          candidate?.backlinkDom,
          thisIsSearchView && candidate?.addResult
            ? (candidate as unknown as SearchResultDom)
            : null,
        ].find((dom): dom is SearchResultDom => Boolean(dom?.addResult));

        if (domToPatch && !patcher.triedPatchingSearchResultItem) {
          patcher.triedPatchingSearchResultItem = true;
          try {
            patcher.patchSearchResultDom(domToPatch);
          } catch (error) {
            patcher.reportError(
              error,
              "Error while patching Obsidian internals",
            );
          }
        }

        return old.call(this, child);
      };
    },
  };
}

function createSearchResultDomPatch(patcher: Patcher) {
  return {
    addResult(old: SearchResultDom["addResult"]) {
      return function (this: SearchResultDom, ...args: unknown[]) {
        patcher.disposerRegistry.onAddResult(this);

        const result = old.call(this, ...args);

        if (
          result?.renderContentMatches &&
          !patcher.triedPatchingRenderContentMatches
        ) {
          patcher.triedPatchingRenderContentMatches = true;
          try {
            patcher.patchSearchResultItem(result);
          } catch (error) {
            patcher.reportError(
              error,
              "Error while patching Obsidian internals",
            );
          }
        }

        return result;
      };
    },
    emptyResults(old: SearchResultDom["emptyResults"]) {
      return function (this: SearchResultDom, ...args: unknown[]) {
        patcher.disposerRegistry.onEmptyResults(this);

        return old.call(this, ...args);
      };
    },
  };
}

function createSearchResultItemPatch(patcher: Patcher) {
  return {
    renderContentMatches(old: SearchResultItem["renderContentMatches"]) {
      return function (this: SearchResultItem, ...args: unknown[]) {
        const result = old.call(this, ...args);

        // todo: clean this up
        if (
          patcher.wrappedSearchResultItems.has(this) ||
          !this.vChildren._children ||
          this.vChildren._children.length === 0
        ) {
          return result;
        }

        patcher.wrappedSearchResultItems.add(this);

        try {
          // Separate code block matches from non-code block matches
          const codeBlockChildren: SearchVChild[] = [];
          const nonCodeBlockChildren: SearchVChild[] = [];

          for (const child of this.vChildren._children) {
            if (isMatchInCodeBlock(child)) {
              codeBlockChildren.push(child);
            } else {
              nonCodeBlockChildren.push(child);
            }
          }

          // If all matches are in code blocks, let Obsidian handle them all
          if (nonCodeBlockChildren.length === 0) {
            return result;
          }

          let someMatchIsInProperties = false;
          const matchPositions: MatchPosition[] = [];

          for (const child of nonCodeBlockChildren) {
            // todo: works only for one match per block
            const { content, matches } = child;
            const firstMatch = matches[0];

            if (!firstMatch || isPropertyMatch(firstMatch)) {
              someMatchIsInProperties = true;
              break;
            }

            const [start, end] = firstMatch;
            matchPositions.push(createPositionFromOffsets(content, start, end));
          }

          if (someMatchIsInProperties) {
            return result;
          }

          // todo: move out
          const highlights: string[] = nonCodeBlockChildren.map(
            getHighlightsFromVChild,
          );

          const deduped = [...new Set(highlights)];

          const firstNonCodeBlockMatch = nonCodeBlockChildren[0];
          patcher.mountContextTreeOnMatchEl(
            this,
            firstNonCodeBlockMatch,
            matchPositions,
            deduped,
            this.parent.infinityScroll,
          );

          // Keep only the first non-code-block child (for our custom rendering)
          // plus all code block children (for Obsidian's default rendering)
          this.vChildren._children = [
            nonCodeBlockChildren[0],
            ...codeBlockChildren,
          ];
        } catch (e) {
          patcher.reportError(
            e,
            `Failed to mount context tree for file path: ${this.file.path}`,
          );
        }

        return result;
      };
    },
  };
}

export class Patcher {
  private readonly wrappedMatches = new WeakSet<SearchVChild>();
  readonly wrappedSearchResultItems = new WeakSet<SearchResultItem>();
  private currentNotice?: Notice;
  triedPatchingSearchResultItem = false;
  triedPatchingRenderContentMatches = false;
  readonly disposerRegistry = new DisposerRegistry();

  constructor(private readonly plugin: BetterSearchViewsPlugin) {}

  patchComponent() {
    this.plugin.register(
      around(Component.prototype, createAddChildPatch(this)),
    );
  }

  patchSearchResultDom(searchResultDom: SearchResultDom) {
    const prototype = Object.getPrototypeOf(
      searchResultDom,
    ) as SearchResultDom;
    this.plugin.register(around(prototype, createSearchResultDomPatch(this)));
  }

  patchSearchResultItem(searchResultItem: SearchResultItem) {
    const prototype = Object.getPrototypeOf(
      searchResultItem,
    ) as SearchResultItem;
    this.plugin.register(around(prototype, createSearchResultItemPatch(this)));
  }

  reportError(error: unknown, message: string) {
    this.currentNotice?.hide();
    this.currentNotice = new Notice(
      `Better Search Views: ${message}. Please report an issue with the details from the console attached.`,
      errorTimeout,
    );
    console.error(`${message}. Reason:`, error);
  }

  mountContextTreeOnMatchEl(
    container: SearchResultItem,
    match: SearchVChild,
    positions: MatchPosition[],
    highlights: string[],
    infinityScroll: InfinityScroll,
  ) {
    if (this.wrappedMatches.has(match)) {
      return;
    }

    this.wrappedMatches.add(match);

    const { cache, content } = match;
    const { file } = container;

    const matchIsOnlyInFileName = !cache.sections || content === "";

    if (file.extension === "canvas" || matchIsOnlyInFileName) {
      return;
    }

    const contextTree = createContextTree({
      positions,
      fileContents: content,
      stat: file.stat,
      filePath: file.path,
      ...cache,
    });

    const mountPoint = createDiv();

    const dispose = renderContextTree({
      highlights,
      contextTree: dedupeMatches(contextTree),
      el: mountPoint,
      plugin: this.plugin,
      infinityScroll,
    });

    const matchesContainer =
      match.el.closest<HTMLElement>(".search-result-file-matches") ??
      (container.childrenEl?.classList.contains("search-result-file-matches")
        ? container.childrenEl
        : null) ??
      (container.vChildren.containerEl?.classList.contains(
        "search-result-file-matches",
      )
        ? container.vChildren.containerEl
        : null) ??
      container.el?.querySelector<HTMLElement>(".search-result-file-matches");
    matchesContainer?.classList.add("better-search-views-file-matches");

    this.disposerRegistry.addOnEmptyResultsCallback(() => {
      dispose();
      matchesContainer?.classList.remove("better-search-views-file-matches");
    });

    // Instead of replacing match.el entirely, we preserve the original element
    // and append our custom content to it. This is important because Obsidian
    // adds the "Link" button for unlinked mentions to match.el on hover.
    // If we replace match.el, Obsidian can no longer find the element to add
    // the button to.

    // Clear existing content from match.el while preserving the element itself
    // We need to preserve any buttons that Obsidian might have already added
    const existingLinkButton = match.el.querySelector(
      ".search-result-file-match-replace-button",
    );
    const existingHoverButtons = match.el.querySelectorAll(
      ".search-result-hover-button",
    );

    match.el.empty();

    // Append our custom rendered content
    match.el.appendChild(mountPoint);

    // Re-append the Link button if it exists (for unlinked mentions)
    if (existingLinkButton) {
      match.el.appendChild(existingLinkButton);
    }

    // Re-append hover buttons if they exist
    existingHoverButtons.forEach((button: Element) => {
      match.el.appendChild(button);
    });
  }
}
