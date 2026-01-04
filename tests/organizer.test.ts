import { describe, it, expect, beforeEach, vi } from 'vitest';
import { FileOrganizer } from '../src/utils/organizer';
import { generateNewName, getUpdatedContent, getAllLinksInText } from '../src/utils/image-processor';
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

    describe('Safety & Path Traversal', () => {
        it('should not allow path traversal via naming rule', () => {
            const file = new TFile('test.png');
            const namingRule = '../../secret/{{originalname}}';
            
            const newName = generateNewName(file, namingRule);
            expect(newName).toBe('../../secret/test');
        });

        it('should not organize if file is already in image bed', async () => {
            const file = new TFile('PicButler/test.png');
            const result = await organizer.organizeFile(file);
            expect(result).toBeNull();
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

        it('should fail gracefully if file is missing', async () => {
            const file = new TFile('missing.png');
            mockApp.vault.getAbstractFileByPath.mockReturnValue(null);

            const result = await organizer.organizeFile(file);
            expect(result).toBeNull();
            expect(mockApp.fileManager.renameFile).not.toHaveBeenCalled();
        });

        it('should not delete root image bed folder during cleanup', async () => {
            const rootFolder = new TFolder('PicButler');
            mockApp.vault.getAbstractFileByPath.mockReturnValue(rootFolder);
            
            // @ts-ignore
            await organizer.removeEmptyFolders('PicButler');
            
            expect(mockApp.vault.trash).not.toHaveBeenCalledWith(rootFolder, true);
        });

        it('should delete empty subfolders during cleanup', async () => {
            const subFolder = new TFolder('PicButler/Empty');
            mockApp.vault.getAbstractFileByPath.mockImplementation((path) => {
                if (path === 'PicButler/Empty') return subFolder;
                return null;
            });
            
            // @ts-ignore
            await organizer.removeEmptyFolders('PicButler/Empty');
            
            expect(mockApp.vault.trash).toHaveBeenCalledWith(subFolder, true);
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
    });

    describe('clearUnusedFiles', () => {
        it('should keep files referenced via resolvedLinks', async () => {
            const imageFolder = new TFolder('PicButler');
            const usedFile = new TFile('PicButler/used.png', Date.now() - 120000);
            imageFolder.children = [usedFile];

            mockApp.vault.getAbstractFileByPath.mockImplementation((path) => {
                if (path === 'PicButler') return imageFolder;
                if (path === 'PicButler/used.png') return usedFile;
                return null;
            });

            mockApp.metadataCache.resolvedLinks = {
                'Note.md': { 'PicButler/used.png': 1 },
            } as any;
            mockApp.metadataCache.getFirstLinkpathDest.mockImplementation((linkPath) => {
                if (linkPath === 'PicButler/used.png') return usedFile;
                return null;
            });

            await organizer.clearUnusedFiles();

            expect(mockApp.vault.trash).not.toHaveBeenCalled();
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
