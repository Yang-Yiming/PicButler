import { describe, it, expect, beforeEach, vi } from 'vitest';
import { FileOrganizer } from '../src/utils/organizer';
import { generateNewName, getBatchUpdatedContent, getUpdatedContent, getAllLinksInText } from '../src/utils/image-processor';
import { getUniquePath, ensureFolderExists } from '../src/utils/file-utils';
import { mockApp, mockPlugin, TFile, TFolder, Editor } from './mocks';

describe('FileOrganizer', () => {
    let organizer: FileOrganizer;

    beforeEach(() => {
        vi.clearAllMocks();
        organizer = new FileOrganizer(mockApp as any, mockPlugin as any);
    });

    describe('getAllLinksInText', () => {
        it('should extract Markdown links', () => {
            const content = '![[image1.png]] [link](image2.png)';
            const links = getAllLinksInText(content);
            expect(links).toContain('image1.png');
            expect(links).toContain('image2.png');
        });

        it('should extract HTML img src', () => {
            const content = '<img src="image3.png"> <img src=\'image4.png\'> <img src="image with space.png"> <img\n  src="multi-line.png">';
            const links = getAllLinksInText(content);
            expect(links).toContain('image3.png');
            expect(links).toContain('image4.png');
            expect(links).toContain('image with space.png');
            expect(links).toContain('multi-line.png');
        });

        it('should handle encoded characters', () => {
            const content = '![[image%20space.png]]';
            const links = getAllLinksInText(content);
            expect(links).toContain('image space.png');
        });

        it('should ignore links inside code blocks', () => {
            const content = 'Used: ![[used.png]]\n```\nUnused: ![[unused.png]]\n```\nInline `![[inline.png]]`';
            const links = getAllLinksInText(content);
            expect(links).toContain('used.png');
            expect(links).not.toContain('unused.png');
            expect(links).not.toContain('inline.png');
        });
    });

    describe('generateNewName', () => {
        it('should replace placeholders correctly', () => {
            const file = new TFile('test.png');
            const namingRule = '{{date}}_{{originalname}}';
            
            const newName = generateNewName(file, namingRule);
            expect(newName).toBe('2024-01-01_test');
        });

        it('should handle subdirectories in naming rule', () => {
            const file = new TFile('test.png');
            const namingRule = '{{notename}}/{{originalname}}';
            
            const newName = generateNewName(file, namingRule, new TFile('Note.md'));
            expect(newName).toBe('Note/test');
        });

        it('should sanitize illegal characters but keep slashes', () => {
            const file = new TFile('test.png');
            const namingRule = 'folder/sub:folder/{{originalname}}*';
            
            const newName = generateNewName(file, namingRule);
            expect(newName).toBe('folder/sub_folder/test_');
        });

        it('should normalize backslashes to forward slashes', () => {
            const file = new TFile('test.png');
            const namingRule = 'folder\\subfolder\\{{originalname}}';
            
            const newName = generateNewName(file, namingRule);
            expect(newName).toBe('folder/subfolder/test');
        });
    });


    describe('Collision Handling', () => {
        it('should append counter if file already exists', () => {
            const targetPath = 'PicButler/test.png';
            mockApp.vault.getAbstractFileByPath.mockImplementation((path) => {
                if (path === 'PicButler/test.png') return new TFile(path);
                if (path === 'PicButler/test_1.png') return new TFile(path);
                return null;
            });

            // @ts-ignore
            const uniquePath = getUniquePath(mockApp.vault as any, targetPath, 'png');
            expect(uniquePath).toBe('PicButler/test_2.png');
        });
    });

    describe('Folder Creation', () => {
        it('should create folders recursively', async () => {
            mockApp.vault.getAbstractFileByPath.mockReturnValue(null);
            
            await ensureFolderExists(mockApp.vault as any, 'A/B/C');
            
            expect(mockApp.vault.createFolder).toHaveBeenCalledTimes(3);
            expect(mockApp.vault.createFolder).toHaveBeenNthCalledWith(1, 'A');
            expect(mockApp.vault.createFolder).toHaveBeenNthCalledWith(2, 'A/B');
            expect(mockApp.vault.createFolder).toHaveBeenNthCalledWith(3, 'A/B/C');
        });

        it('should not create folder if it already exists', async () => {
            mockApp.vault.getAbstractFileByPath.mockImplementation((path) => {
                if (path === 'A') return new TFolder('A');
                return null;
            });
            
            await ensureFolderExists(mockApp.vault as any, 'A/B');
            
            expect(mockApp.vault.createFolder).toHaveBeenCalledTimes(1);
            expect(mockApp.vault.createFolder).toHaveBeenCalledWith('A/B');
        });
    });

    describe('File Operations & Safety', () => {
        it('should successfully move file and update links', async () => {
            const file = new TFile('old/test.png');
            mockApp.vault.getAbstractFileByPath.mockImplementation((path) => {
                if (path === 'old/test.png') return file;
                return null;
            });

            const result = await organizer.organizeFile(file);

            expect(result).not.toBeNull();
            expect(mockApp.fileManager.renameFile).toHaveBeenCalled();
            expect(result?.oldName).toBe('test.png');
        });
    });

    describe('getUpdatedContent', () => {
        const activeNote = new TFile('Note.md');
        const oldFile = new TFile('old/image.png');
        const newFile = new TFile('PicButler/2024/image.png');
        const genLink = mockApp.fileManager.generateMarkdownLink.bind(mockApp.fileManager);

        it('should update HTML img tags with double quotes', () => {
            const content = '<img src="image.png" width=50%>';
            const updated = getUpdatedContent(content, 'image.png', newFile, activeNote, genLink, oldFile.path);
            expect(updated).toBe('<img src="PicButler/2024/image.png" width=50%>');
        });

        it('should handle the user reported case with width attribute', () => {
            const content = '<img src="attachments/test.png" width=50%>';
            const updated = getUpdatedContent(content, 'test.png', newFile, activeNote, genLink, 'attachments/test.png');
            expect(updated).toBe('<img src="PicButler/2024/image.png" width=50%>');
        });

        it('should update HTML img tags with single quotes', () => {
            const content = "<img src='image.png' width=50%>";
            const updated = getUpdatedContent(content, 'image.png', newFile, activeNote, genLink, oldFile.path);
            expect(updated).toBe("<img src='PicButler/2024/image.png' width=50%>");
        });

        it('should update HTML img tags without quotes', () => {
            const content = '<img src=image.png width=50%>';
            const updated = getUpdatedContent(content, 'image.png', newFile, activeNote, genLink, oldFile.path);
            expect(updated).toBe('<img src=PicButler/2024/image.png width=50%>');
        });

        it('should update HTML img tags with path prefix', () => {
            const content = '<img src="attachments/image.png" width=50%>';
            const updated = getUpdatedContent(content, 'image.png', newFile, activeNote, genLink, 'attachments/image.png');
            expect(updated).toBe('<img src="PicButler/2024/image.png" width=50%>');
        });

        it('should update HTML a tags href', () => {
            const content = '<a href="image.png">Link</a>';
            const updated = getUpdatedContent(content, 'image.png', newFile, activeNote, genLink, oldFile.path);
            expect(updated).toBe('<a href="PicButler/2024/image.png">Link</a>');
        });

        it('should update encoded filenames in HTML', () => {
            const content = '<img src="image%20(1).png">';
            const fileWithSpace = new TFile('PicButler/image (1).png');
            const updated = getUpdatedContent(content, 'image (1).png', fileWithSpace, activeNote, genLink, 'old/image (1).png');
            expect(updated).toContain('image%20%281%29.png');
        });

        it('should update HTML img tags with spaces in filename', () => {
            const content = '<img src="image with space.png" width=50%>';
            const fileWithSpace = new TFile('PicButler/2024/image with space.png');
            const updated = getUpdatedContent(content, 'image with space.png', fileWithSpace, activeNote, genLink, 'image with space.png');
            expect(updated).toBe('<img src="PicButler/2024/image with space.png" width=50%>');
        });

        it('should update multi-line HTML img tags', () => {
            const content = '<img\n  src="image.png"\n  width=50%>';
            const updated = getUpdatedContent(content, 'image.png', newFile, activeNote, genLink, 'image.png');
            expect(updated).toBe('<img\n  src="PicButler/2024/image.png"\n  width=50%>');
        });

        it('should update HTML tags with multiple attributes and single quotes', () => {
            const content = "<img class='preview' src='image with space.png' data-info='test'>";
            const fileWithSpace = new TFile('PicButler/2024/image with space.png');
            const updated = getUpdatedContent(content, 'image with space.png', fileWithSpace, activeNote, genLink, 'image with space.png');
            expect(updated).toBe("<img class='preview' src='PicButler/2024/image with space.png' data-info='test'>");
        });

        it('should update HTML tags with mixed quotes', () => {
            const content = '<img src="image.png" alt=\'test\'>';
            const updated = getUpdatedContent(content, 'image.png', newFile, activeNote, genLink, 'image.png');
            expect(updated).toBe('<img src="PicButler/2024/image.png" alt=\'test\'>');
        });

        it('should update HTML tags with data-src', () => {
            const content = '<img data-src="image.png">';
            const updated = getUpdatedContent(content, 'image.png', newFile, activeNote, genLink, 'image.png');
            expect(updated).toBe('<img data-src="PicButler/2024/image.png">');
        });

        it('should update WikiLinks', () => {
            const content = '![[image.png]]';
            mockApp.fileManager.generateMarkdownLink.mockReturnValue('![[PicButler/2024/image.png]]');
            const updated = getUpdatedContent(content, 'image.png', newFile, activeNote, genLink, oldFile.path);
            expect(updated).toBe('![[PicButler/2024/image.png]]');
        });

        it('should update Markdown links', () => {
            const content = '![](image.png)';
            const updated = getUpdatedContent(content, 'image.png', newFile, activeNote, genLink, oldFile.path);
            expect(updated).toBe('![](PicButler/2024/image.png)');
        });

        it('should NOT update links with partial filename matches', () => {
            const content = '![](another-image.png) ![[prefix-image.png]] <img src="folder/sub-image.png"> ![](folder/another-image.png) ![[folder/prefix-image.png]]';
            const updated = getUpdatedContent(content, 'image.png', newFile, activeNote, genLink, oldFile.path);
            expect(updated).toBe('![](another-image.png) ![[prefix-image.png]] <img src="folder/sub-image.png"> ![](folder/another-image.png) ![[folder/prefix-image.png]]');
        });

        it('should only update matching path when same basename exists elsewhere', () => {
            mockApp.fileManager.generateMarkdownLink.mockImplementation((file) => `[[${file.path}]]`);
            const content = '![[assets/image.png]] ![[images/image.png]]';
            const updated = getUpdatedContent(content, 'image.png', newFile, activeNote, genLink, 'assets/image.png');
            expect(updated).toBe('![[PicButler/2024/image.png]] ![[images/image.png]]');
        });

        it('should preserve links inside fenced and inline code blocks', () => {
            mockApp.fileManager.generateMarkdownLink.mockImplementation((file) => `[[${file.path}]]`);
            const content = 'Real: ![[image.png]]\n```\nExample: ![[image.png]]\n```\nInline: `![[image.png]]`';
            const updated = getUpdatedContent(content, 'image.png', newFile, activeNote, genLink, oldFile.path);
            expect(updated).toBe('Real: ![[PicButler/2024/image.png]]\n```\nExample: ![[image.png]]\n```\nInline: `![[image.png]]`');
        });

        it('should not throw on malformed percent signs in URLs', () => {
            const percentFile = new TFile('PicButler/100%.png');
            const content = '<img src="100%.png"> ![](100%.png)';
            const updated = getUpdatedContent(content, '100%.png', percentFile, activeNote, genLink, 'old/100%.png');
            expect(updated).toContain('PicButler/100%.png');
        });

        it('should preserve WikiLink subpath and alias', () => {
            const pdfFile = new TFile('PicButler/doc.pdf');
            mockApp.fileManager.generateMarkdownLink.mockImplementation((file, _src, subpath, alias) =>
                `[[${file.path}${subpath ?? ''}${alias ? `|${alias}` : ''}]]`
            );
            const content = '![[doc.pdf#page=3]] and ![[doc.pdf#page=4|Page 4]]';
            const updated = getUpdatedContent(content, 'doc.pdf', pdfFile, activeNote, genLink, 'old/doc.pdf');
            expect(updated).toBe('![[PicButler/doc.pdf#page=3]] and ![[PicButler/doc.pdf#page=4|Page 4]]');
        });

        it('should preserve code blocks and subpaths in batch updates', () => {
            const pdfFile = new TFile('PicButler/doc.pdf');
            mockApp.fileManager.generateMarkdownLink.mockImplementation((file, _src, subpath, alias) =>
                `[[${file.path}${subpath ?? ''}${alias ? `|${alias}` : ''}]]`
            );
            const content = '![[doc.pdf#page=2]] `![[doc.pdf#page=2]]`';
            const updated = getBatchUpdatedContent(
                content,
                [{ oldName: 'doc.pdf', oldPath: 'old/doc.pdf', newFile: pdfFile }],
                activeNote,
                genLink
            );
            expect(updated).toBe('![[PicButler/doc.pdf#page=2]] `![[doc.pdf#page=2]]`');
        });

        it('should preserve Markdown link #subpath, ?query, titles, angle brackets, and balanced parens', () => {
            const pdfFile = new TFile('PicButler/doc.pdf');
            const parenFile = new TFile('PicButler/diagram (1).png');
            mockApp.fileManager.generateMarkdownLink.mockImplementation((file) => `[${file.name}](${file.path})`);

            expect(
                getUpdatedContent('![doc](old/doc.pdf#page=3 "Chapter 1")', 'doc.pdf', pdfFile, activeNote, genLink, 'old/doc.pdf')
            ).toBe('![doc](PicButler/doc.pdf#page=3 "Chapter 1")');

            expect(
                getUpdatedContent('<a href="old/doc.pdf#page=5">PDF</a>', 'doc.pdf', pdfFile, activeNote, genLink, 'old/doc.pdf')
            ).toBe('<a href="PicButler/doc.pdf#page=5">PDF</a>');

            expect(
                getUpdatedContent('![](<old/diagram (1).png>)', 'diagram (1).png', parenFile, activeNote, genLink, 'old/diagram (1).png')
            ).toBe('![](<PicButler/diagram (1).png>)');

            expect(
                getUpdatedContent('![](old/diagram (1).png)', 'diagram (1).png', parenFile, activeNote, genLink, 'old/diagram (1).png')
            ).toBe('![](PicButler/diagram (1).png)');
        });

        it('should preserve tilde fenced code blocks and multi-backtick inline code', () => {
            mockApp.fileManager.generateMarkdownLink.mockImplementation((file) => `[[${file.path}]]`);
            const content = 'Real: ![[image.png]]\n~~~\nExample: ![[image.png]]\n~~~\nInline: ``![[image.png]]``';
            const updated = getUpdatedContent(content, 'image.png', newFile, activeNote, genLink, oldFile.path);
            expect(updated).toBe('Real: ![[PicButler/2024/image.png]]\n~~~\nExample: ![[image.png]]\n~~~\nInline: ``![[image.png]]``');
        });
    });

    describe('clearUnusedFiles scoping', () => {
        it('should scan only the specified sub-imagebed path when provided', async () => {
            const oldMtime = Date.now() - 10 * 60 * 1000;
            const mainFile = new TFile('PicButler/main-unused.png', oldMtime);
            const subFile = new TFile('Papers/_assets/sub-unused.png', oldMtime);
            const mainFolder = new TFolder('PicButler');
            mainFolder.children = [mainFile];
            const subFolder = new TFolder('Papers/_assets');
            subFolder.children = [subFile];

            mockApp.vault.getAbstractFileByPath.mockImplementation((path) => {
                if (path === 'PicButler') return mainFolder;
                if (path === 'Papers/_assets') return subFolder;
                return null;
            });

            const result = await organizer.clearUnusedFiles(true, 'Papers/_assets');
            expect(result?.filesToDelete.map((f) => f.path)).toEqual(['Papers/_assets/sub-unused.png']);
        });

        it('should exclude nested child sub-imagebeds and honor sub-imagebed protectedPatterns', async () => {
            const oldMtime = Date.now() - 10 * 60 * 1000;
            const mainFile = new TFile('PicButler/main-unused.png', oldMtime);
            const protectedFile = new TFile('PicButler/keep/logo.png', oldMtime);
            const nestedSubFile = new TFile('PicButler/Papers/paper-fig.png', oldMtime);

            const keepFolder = new TFolder('PicButler/keep');
            keepFolder.children = [protectedFile];
            const nestedSubFolder = new TFolder('PicButler/Papers');
            nestedSubFolder.children = [nestedSubFile];
            const mainFolder = new TFolder('PicButler');
            mainFolder.children = [mainFile, keepFolder, nestedSubFolder];

            const pluginWithSub = {
                ...mockPlugin,
                settings: {
                    ...mockPlugin.settings,
                    subImageBeds: [
                        {
                            id: 'papers',
                            name: 'Papers',
                            path: 'PicButler/Papers',
                            enabled: true,
                            collectionRules: [],
                            protectedPatterns: ['PicButler/keep/**'],
                        },
                    ],
                },
            };
            const scopedOrganizer = new FileOrganizer(mockApp as any, pluginWithSub as any);

            mockApp.vault.getAbstractFileByPath.mockImplementation((path) => {
                if (path === 'PicButler') return mainFolder;
                if (path === 'PicButler/Papers') return nestedSubFolder;
                if (path === 'PicButler/keep') return keepFolder;
                return null;
            });

            const mainResult = await scopedOrganizer.clearUnusedFiles(true, 'PicButler');
            expect(mainResult?.filesToDelete.map((f) => f.path)).toEqual(['PicButler/main-unused.png']);

            const subResult = await scopedOrganizer.clearUnusedFiles(true, 'PicButler/Papers');
            expect(subResult?.filesToDelete.map((f) => f.path)).toEqual(['PicButler/Papers/paper-fig.png']);
        });

        it('should reserve unique paths across colliding files during reorganize dry-run', async () => {
            const fileA = new TFile('PicButler/dirA/pic.png');
            const fileB = new TFile('PicButler/dirB/pic.png');
            const dirA = new TFolder('PicButler/dirA');
            dirA.children = [fileA];
            const dirB = new TFolder('PicButler/dirB');
            dirB.children = [fileB];
            const mainFolder = new TFolder('PicButler');
            mainFolder.children = [dirA, dirB];

            mockApp.vault.getAbstractFileByPath.mockImplementation((path) => {
                if (path === 'PicButler') return mainFolder;
                if (path === 'PicButler/dirA') return dirA;
                if (path === 'PicButler/dirB') return dirB;
                if (path === fileA.path) return fileA;
                if (path === fileB.path) return fileB;
                return null;
            });

            const plan = await organizer.reorganizeAllFiles(true, 'PicButler');
            expect(plan?.filesToMove.map((item) => item.newPath)).toEqual([
                'PicButler/2024-01-01_pic.png',
                'PicButler/2024-01-01_pic_1.png',
            ]);
        });
    });

    describe('organizeFiles', () => {
        it('should organize multiple files and update editor', async () => {
            const file1 = new TFile('test1.png');
            const file2 = new TFile('test2.png');
            const activeNote = new TFile('Note.md');
            const editor = new Editor();
            editor.getValue.mockReturnValue('![[test1.png]] ![[test2.png]]');

            mockApp.vault.getAbstractFileByPath.mockImplementation((path) => {
                if (path === 'test1.png') return file1;
                if (path === 'test2.png') return file2;
                if (path === 'old/test1.png') return file1;
                if (path === 'old/test2.png') return file2;
                return null;
            });
            mockApp.fileManager.renameFile.mockResolvedValue(undefined);
            mockApp.fileManager.generateMarkdownLink.mockImplementation((file) => `![[PicButler/2024/${file.name}]]`);

            await organizer.organizeFiles([file1, file2], activeNote, editor as any);

            expect(editor.replaceRange).toHaveBeenCalled();
            const lastCall = editor.replaceRange.mock.calls[editor.replaceRange.mock.calls.length - 1][0];
            expect(lastCall).toContain('PicButler/2024/test1.png');
            expect(lastCall).toContain('PicButler/2024/test2.png');
        });
    });
});
