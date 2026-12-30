import { describe, expect, it, vi } from "vitest";
import {
	buildBacklinkIndex,
	countUnusedFiles,
	getReferencingNotes,
	matchesMediaFilter,
} from "../src/ui/image-bed/backlinks";
import { collectVaultBacklinks } from "../src/utils/references";
import { TFile } from "./mocks";

describe("image-bed backlinks & media filters", () => {
	const resolvedLinks = {
		"Notes/B.md": { "PicButler/img1.png": 1, "PicButler/doc.pdf": 2 },
		"Notes/A.md": { "PicButler/img1.png": 1 },
		"Notes/Empty.md": { "PicButler/zero.png": 0 },
	};

	it("builds a sorted reverse backlink index ignoring zero-count entries", () => {
		const index = buildBacklinkIndex(resolvedLinks);
		expect(getReferencingNotes(index, "PicButler/img1.png")).toEqual(["Notes/A.md", "Notes/B.md"]);
		expect(getReferencingNotes(index, "PicButler/doc.pdf")).toEqual(["Notes/B.md"]);
		expect(getReferencingNotes(index, "PicButler/zero.png")).toEqual([]);
		expect(getReferencingNotes(index, "PicButler/unused.png")).toEqual([]);
	});

	it("filters files by media type and unused status", () => {
		const index = buildBacklinkIndex(resolvedLinks);
		const imgUsed = { path: "PicButler/img1.png", extension: "png" };
		const imgUnused = { path: "PicButler/unused.png", extension: "webp" };
		const video = { path: "PicButler/clip.mp4", extension: "mp4" };
		const audio = { path: "PicButler/song.mp3", extension: "mp3" };
		const pdf = { path: "PicButler/doc.pdf", extension: "pdf" };

		expect(matchesMediaFilter(imgUsed, "all", index)).toBe(true);
		expect(matchesMediaFilter(imgUsed, "images", index)).toBe(true);
		expect(matchesMediaFilter(video, "images", index)).toBe(false);

		expect(matchesMediaFilter(video, "av", index)).toBe(true);
		expect(matchesMediaFilter(audio, "av", index)).toBe(true);
		expect(matchesMediaFilter(pdf, "av", index)).toBe(false);

		expect(matchesMediaFilter(pdf, "documents", index)).toBe(true);
		expect(matchesMediaFilter(imgUsed, "documents", index)).toBe(false);

		expect(matchesMediaFilter(imgUsed, "unused", index)).toBe(false);
		expect(matchesMediaFilter(imgUnused, "unused", index)).toBe(true);

		expect(countUnusedFiles([imgUsed, imgUnused, video, pdf], index)).toBe(2);
	});

	it("collectVaultBacklinks detects HTML img tags, frontmatter links, and canvas nodes", async () => {
		const htmlImg = new TFile("PicButler/html.png");
		const fmImg = new TFile("PicButler/banner.png");
		const canvasNodeImg = new TFile("PicButler/canvas-file.png");
		const canvasTextImg = new TFile("PicButler/canvas-text.png");
		const note = new TFile("Notes/Post.md");
		const canvas = new TFile("Boards/Board.canvas");

		const fileByPath = new Map<string, TFile>([
			[htmlImg.path, htmlImg],
			[fmImg.path, fmImg],
			[canvasNodeImg.path, canvasNodeImg],
			[canvasTextImg.path, canvasTextImg],
			[note.path, note],
			[canvas.path, canvas],
		]);

		const fakeApp = {
			vault: {
				getMarkdownFiles: () => [note],
				getFiles: () => [note, canvas, htmlImg, fmImg, canvasNodeImg, canvasTextImg],
				getAbstractFileByPath: (p: string) => fileByPath.get(p) ?? null,
				cachedRead: vi.fn(async (file: TFile) => {
					if (file.path === note.path) {
						return `<img src="PicButler/html.png" width="300">`;
					}
					if (file.path === canvas.path) {
						return JSON.stringify({
							nodes: [
								{ type: "file", file: "PicButler/canvas-file.png" },
								{ type: "text", text: "See ![[PicButler/canvas-text.png]]" },
							],
						});
					}
					return "";
				}),
			},
			metadataCache: {
				resolvedLinks: {},
				getFileCache: (file: TFile) =>
					file.path === note.path ? { frontmatterLinks: [{ link: "PicButler/banner.png" }] } : null,
				getFirstLinkpathDest: (link: string) => fileByPath.get(link) ?? null,
			},
		};

		const index = await collectVaultBacklinks(fakeApp as never);
		expect(getReferencingNotes(index, htmlImg.path)).toEqual([note.path]);
		expect(getReferencingNotes(index, fmImg.path)).toEqual([note.path]);
		expect(getReferencingNotes(index, canvasNodeImg.path)).toEqual([canvas.path]);
		expect(getReferencingNotes(index, canvasTextImg.path)).toEqual([canvas.path]);
	});
});
