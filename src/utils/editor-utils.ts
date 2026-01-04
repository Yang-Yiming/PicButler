import { Editor, EditorPosition, EditorSelection } from "obsidian";

/**
 * Performs a surgical update of the editor content to preserve scroll position, 
 * cursor placement, and undo history as much as possible.
 */
export function applySurgicalUpdate(editor: Editor, newContent: string): void {
    const oldContent = editor.getValue();
    if (oldContent === newContent) return;

    const selections = editor.listSelections();
    const scrollInfo = editor.getScrollInfo();

    const oldLines = oldContent.split("\n");
    const newLines = newContent.split("\n");

    // If line count is the same, we can update only the changed lines.
    // This is much more "surgical" and preserves the editor state better.
    if (oldLines.length === newLines.length) {
        for (let i = 0; i < oldLines.length; i++) {
            const oldLine = oldLines[i];
            const newLine = newLines[i];
            
            if (oldLine !== undefined && newLine !== undefined && oldLine !== newLine) {
                editor.replaceRange(
                    newLine,
                    { line: i, ch: 0 },
                    { line: i, ch: oldLine.length }
                );
            }
        }
    } else {
        // If line count changed, we replace the entire range but as a single operation.
        // This is still better than setValue() which resets everything.
        const lastLine = oldLines.length - 1;
        const lastLineContent = oldLines[lastLine] ?? "";
        const lastChar = lastLineContent.length;
        
        editor.replaceRange(
            newContent,
            { line: 0, ch: 0 },
            { line: lastLine, ch: lastChar }
        );
    }

    // Use requestAnimationFrame to ensure restoration happens after Obsidian's layout cycle.
    // This is the "secret sauce" for robustness in Obsidian.
    requestAnimationFrame(() => {
        if (selections.length > 0) {
            try {
                editor.setSelections(selections);
            } catch (e) {
                // If selections are no longer valid (e.g. lines deleted), 
                // fall back to the first selection's anchor or start of file.
                const fallback = selections[0]?.anchor || { line: 0, ch: 0 };
                editor.setCursor(fallback);
            }
        }
        editor.scrollTo(scrollInfo.left, scrollInfo.top);
    });
}

/**
 * Functional helper to get the current editor state.
 */
export function getEditorState(editor: Editor) {
    return {
        content: editor.getValue(),
        selections: editor.listSelections(),
        scroll: editor.getScrollInfo()
    };
}
