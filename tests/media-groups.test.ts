import { describe, expect, it } from "vitest";
import { groupImageBedFiles, splitImageBedSections } from "../src/ui/image-bed/media";
import { TFile, TFolder } from "./mocks";

function fileInFolder(path: string, folderPath: string, mtime = Date.now()): TFile {
	const file = new TFile(path, mtime);
	const folder = new TFolder(folderPath);
	file.parent = folder;
	return file;
}

describe("image bed media grouping", () => {
	it("turns multi-file folders into stacks and keeps single files loose", () => {
		const groups = groupImageBedFiles(
			[
				fileInFolder("ImageBed/Notes/a.png", "ImageBed/Notes"),
				fileInFolder("ImageBed/Notes/b.png", "ImageBed/Notes"),
				fileInFolder("ImageBed/Single/only.png", "ImageBed/Single", 1_000),
				fileInFolder("ImageBed/root.png", "ImageBed", 2_000),
			],
			"ImageBed"
		);

		const sections = splitImageBedSections(groups);

		expect(sections.stacks).toHaveLength(1);
		expect(sections.stacks[0]?.label).toBe("Notes");
		expect(sections.stacks[0]?.files).toHaveLength(2);
		expect(sections.looseFiles.map((file) => file.name)).toEqual(["root.png", "only.png"]);
	});

	it("keeps root-level files loose even when there are several", () => {
		const groups = groupImageBedFiles(
			[
				fileInFolder("ImageBed/a.png", "ImageBed"),
				fileInFolder("ImageBed/b.png", "ImageBed"),
			],
			"ImageBed"
		);

		const sections = splitImageBedSections(groups);

		expect(sections.stacks).toHaveLength(0);
		expect(sections.looseFiles).toHaveLength(2);
	});
});
