import { describe, it, expect } from 'vitest';
import { validateImageBedPath, validateNamingRule } from '../src/utils/validation';
import { matchesPattern } from '../src/utils/path-matcher';

// Default values from settings (avoiding import to prevent Obsidian dependency issues in tests)
const DEFAULT_IMAGE_BED_PATH = 'PicButler';
const DEFAULT_NAMING_RULE = '{{date}}_{{originalname}}';

describe('Safety - Path Validation', () => {
    describe('validateImageBedPath', () => {
        it('should reject path traversal with ..', () => {
            const result = validateImageBedPath('../../../sensitive');
            expect(result).toBe(DEFAULT_IMAGE_BED_PATH);
        });

        it('should reject path traversal in middle of path', () => {
            const result = validateImageBedPath('folder/../../../sensitive');
            expect(result).toBe(DEFAULT_IMAGE_BED_PATH);
        });

        it('should reject absolute Unix paths', () => {
            const result = validateImageBedPath('/etc/passwd');
            expect(result).toBe(DEFAULT_IMAGE_BED_PATH);
        });

        it('should reject absolute Windows paths', () => {
            expect(validateImageBedPath('C:\\Windows\\System32')).toBe(DEFAULT_IMAGE_BED_PATH);
            expect(validateImageBedPath('D:/sensitive')).toBe(DEFAULT_IMAGE_BED_PATH);
        });

        it('should accept valid relative paths', () => {
            expect(validateImageBedPath('PicButler')).toBe('PicButler');
            expect(validateImageBedPath('attachments/images')).toBe('attachments/images');
            expect(validateImageBedPath('my-folder')).toBe('my-folder');
            expect(validateImageBedPath('notes..backup/assets')).toBe('notes..backup/assets');
        });

        it('should trim whitespace', () => {
            expect(validateImageBedPath('  PicButler  ')).toBe('PicButler');
        });

        it('should return default for empty string', () => {
            expect(validateImageBedPath('')).toBe(DEFAULT_IMAGE_BED_PATH);
            expect(validateImageBedPath('   ')).toBe(DEFAULT_IMAGE_BED_PATH);
        });
    });

    describe('validateNamingRule', () => {
        it('should reject path traversal with ..', () => {
            const result = validateNamingRule('../../../{{originalname}}');
            expect(result).toBe(DEFAULT_NAMING_RULE);
        });

        it('should reject path traversal in middle of rule', () => {
            const result = validateNamingRule('folder/../../{{originalname}}');
            expect(result).toBe(DEFAULT_NAMING_RULE);
        });

        it('should accept valid naming rules', () => {
            expect(validateNamingRule('{{date}}_{{originalname}}')).toBe('{{date}}_{{originalname}}');
            expect(validateNamingRule('{{notename}}/{{originalname}}')).toBe('{{notename}}/{{originalname}}');
            expect(validateNamingRule('folder/subfolder/{{date}}')).toBe('folder/subfolder/{{date}}');
        });

        it('should trim whitespace', () => {
            expect(validateNamingRule('  {{date}}_{{originalname}}  ')).toBe('{{date}}_{{originalname}}');
        });

        it('should return default for empty string', () => {
            expect(validateNamingRule('')).toBe(DEFAULT_NAMING_RULE);
            expect(validateNamingRule('   ')).toBe(DEFAULT_NAMING_RULE);
        });
    });

    describe('matchesPattern', () => {
        it('should escape regex special characters in glob patterns', () => {
            expect(matchesPattern('Notes (2026)/a.png', 'Notes (2026)/**')).toBe(true);
            expect(matchesPattern('v1.0/a.png', 'v1.0/**')).toBe(true);
            expect(matchesPattern('v1X0/a.png', 'v1.0/**')).toBe(false);
            expect(matchesPattern('[Inbox]/a.png', '[Inbox]/**')).toBe(true);
            expect(matchesPattern('dir+1/$foo/a.png', 'dir+1/$foo/*')).toBe(true);
        });

        it('should not throw on unbalanced brackets or parentheses', () => {
            expect(() => matchesPattern('[unclosed/a.png', '[unclosed/**')).not.toThrow();
            expect(matchesPattern('[unclosed/a.png', '[unclosed/**')).toBe(true);
        });
    });
});
