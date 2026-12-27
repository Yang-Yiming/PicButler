import { describe, expect, it } from "vitest";
import {
	buildBacklinkIndex,
	countUnusedFiles,
	getReferencingNotes,
	matchesMediaFilter,
} from "../src/ui/image-bed/backlinks";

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
});
