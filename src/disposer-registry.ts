import { Disposer, SearchResultDom } from "./types";

export class DisposerRegistry {
  private contextDom: SearchResultDom | undefined;
  private domToDisposers: WeakMap<SearchResultDom, Array<Disposer>> =
    new WeakMap();

  /**
   * We assume here that match results are going to be added synchronously to the same dom, on which onAddResult is
   * called
   * @param searchResultDom
   */
  onAddResult(searchResultDom: SearchResultDom) {
    this.contextDom = searchResultDom;
    if (!this.domToDisposers.has(searchResultDom)) {
      this.domToDisposers.set(searchResultDom, []);
    }
  }

  addOnEmptyResultsCallback(fn: Disposer) {
    if (!this.contextDom) {
      throw new Error(
        "You rendered a Solid root before you got a reference to the containing searchResultDom"
      );
    }
    this.domToDisposers.get(this.contextDom)?.push(fn);
  }

  /**
   * This may be called before any results are added
   * @param searchResultDom
   */
  onEmptyResults(searchResultDom: SearchResultDom) {
    this.domToDisposers.get(searchResultDom)?.forEach((disposer) => disposer());
    this.domToDisposers.set(searchResultDom, []);
  }
}
