# Safety Review of Core Move/Deletion Logic

## Critical Safety Mechanisms Found

### 1. Path Traversal Protection
**Location**: `settings.ts:69`
- Naming rule validation blocks ".." sequences
- **ISSUE**: Only validates on UI change, not on settings load
- **RISK**: If settings file is manually edited, ".." could bypass validation

### 2. Image Bed Boundary Checks
**Location**: `organizer.ts:27-28, 209-210`
- `organizeFile()`: Skips files already in image bed
- `clearUnusedFiles()`: Double-checks files are within image bed before deletion
- Uses `startsWith(imageBedPath + "/")` to prevent prefix matching issues

### 3. Safety Buffer for Deletions
**Location**: `organizer.ts:11, 213`
- 60-second buffer prevents deletion of recently modified files
- Protects against race conditions during active editing

### 4. Root Folder Protection
**Location**: `organizer.ts:331`
- `removeEmptyFolders()` never deletes the root image bed folder
- Uses explicit path comparison after normalization

### 5. Trash vs Permanent Delete
**Location**: `organizer.ts:216, 332`
- All deletions use `vault.trash(file, true)` - files are recoverable
- Good safety practice

## Identified Issues

### CRITICAL: Missing imageBedPath Validation
**Location**: `settings.ts:47-58`
- No validation on imageBedPath setting
- User could set path to "../../../sensitive" or absolute paths
- Could lead to files being moved outside vault or to sensitive locations

### MEDIUM: Path Traversal in Loaded Settings
**Location**: `settings.ts:69-71`
- Validation only runs on UI change, not on settings load
- Malicious/corrupted settings file could contain ".." in namingRule

### LOW: Race Condition Window
**Location**: `organizer.ts:153-228`
- Between scanning for used files and deletion, links could be added
- Safety buffer mitigates but doesn't eliminate risk
- Consider adding confirmation dialog for large deletions
