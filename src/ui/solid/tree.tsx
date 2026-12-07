import { Accessor, createEffect } from "solid-js";
import { Branch } from "./branch";
import { CollapsedContextTree, ContextTree } from "../../types";
import { collapseEmptyNodes } from "../../context-tree/collapse/collapse-empty-nodes";
import Mark from "mark.js";

interface TreeProps {
  fileContextTree: ContextTree;
  highlights: string[];
}

export function Tree(props: TreeProps) {
  const collapsedTree: Accessor<CollapsedContextTree> = () => ({
    ...props.fileContextTree,
    branches: props.fileContextTree.branches.map(collapseEmptyNodes),
  });

  let markContextRef: HTMLDivElement | undefined;

  createEffect(() => {
    if (!markContextRef) {
      return;
    }
    new Mark(markContextRef).mark(props.highlights, {
      element: "span",
      className: "search-result-file-matched-text",
      separateWordSearch: false,
      diacritics: false,
    });
  });

  return (
    <div ref={markContextRef}>
      <Branch contextTree={collapsedTree()} />
    </div>
  );
}
