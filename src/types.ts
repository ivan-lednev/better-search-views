import {
  CachedMetadata,
  CacheItem,
  FileStats,
  HeadingCache,
  ListItemCache,
  Pos,
  SectionCache,
  TFile,
} from "obsidian";

export interface MatchPosition {
  position: Pos;
}

export interface createContextTreeProps {
  // todo: better naming. Separate metadata cache?
  positions: MatchPosition[];
  stat: FileStats;
  fileContents: string;
  filePath: string;
  listItems?: ListItemCache[];
  headings?: HeadingCache[];
  sections?: SectionCache[];
}

export interface InfinityScroll {
  invalidateAll: () => void;
}

export type SearchMatchRange = [number, number] | { key: string };

export interface SearchVChild {
  content: string;
  matches: SearchMatchRange[];
  cache: CachedMetadata;
  el: HTMLElement;
}

export interface SearchResultItem {
  file: TFile;
  el?: HTMLElement;
  childrenEl?: HTMLElement;
  parent: {
    infinityScroll: InfinityScroll;
  };
  vChildren: {
    _children?: SearchVChild[];
    containerEl?: HTMLElement;
  };
  renderContentMatches: (...args: unknown[]) => unknown;
}

export interface SearchResultDom {
  addResult: (...args: unknown[]) => SearchResultItem | undefined;
  emptyResults: (...args: unknown[]) => unknown;
}

export interface SectionWithMatch {
  text: string;
  cache: SectionCache;
  filePath: string;
  match?: { position: Pos };
}

export type TreeType = "heading" | "list" | "file";

export interface ContextTree {
  text: string;
  filePath: string;
  type: TreeType;
  branches: ContextTree[];
  sectionsWithMatches: SectionWithMatch[];
  cacheItem: CacheItem;
  stat: FileStats;
}

export interface CollapsedContextTree extends ContextTree {
  breadcrumbs?: Breadcrumb[];
}

export interface Breadcrumb {
  text: string;
  type: TreeType;
  position: Pos;
}

export type MouseOverEvent = MouseEvent & {
  currentTarget: Element;
  target: Element;
};

export interface Disposer {
  (): void;
}
