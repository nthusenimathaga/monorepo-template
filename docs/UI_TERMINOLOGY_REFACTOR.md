# UI Terminology Refactor

**Date:** April 28, 2026  
**Objective:** Rename technical terms to be more intuitive for non-technical users, aligning with patterns from Airtable and n8n.

## Terminology Changes

### 1. Secrets → Integrations
- **Reason:** "Secrets" is technical jargon; "Integrations" clearly indicates API keys, credentials, and third-party connections
- **Visual Update:** Icon change from `FileLock2` to `Plug` (represents connections)
- **Scope:** Sidebar, routes, UI labels, documentation

### 2. Version Builder → Versions
- **Reason:** Simplify from "version builder" to just "versions" for brevity and clarity
- **Scope:** Code comments, internal terminology

### 3. Publish → Activate/Deactivate
- **Reason:** "Publish" is unclear; "Activate" is action-oriented and aligns with turning automations on/off
- **Scope:** 
  - UI buttons and labels: "Publish latest draft" → "Activate this version"
  - State variables: `publishing` → `activating`, `publishingVersionId` → `activatingVersionId`
  - Loading states: "Publishing..." → "Activating..."
  - Error messages
  - Permissions might remain `workflows:publish` at API level (backward compat)

## Implementation Plan

### Phase 1: Sidebar & Navigation
- [x] Update sidebar label from "Secrets Vault" to "Integrations"
- [x] Change icon from `FileLock2` to `Plug`
- [x] Update permission labels for consistency

### Phase 2: Workflow Detail & Version Management
- [x] Rename `publishing` state → `activating`
- [x] Rename `publishingVersionId` state → `activatingVersionId`
- [x] Update button text: "Publish latest draft" → "Activate this version"
- [x] Update button text: "Publish" → "Activate"
- [x] Update loading state text: "Publishing..." → "Activating..."
- [x] Update error messages to use "activate" terminology
- [x] Rename `publishLatestDraft` function → `activateLatestDraft`
- [x] Rename `publishVersion` function → `activateVersion`

### Phase 3: API & Type Contract
- [ ] Keep backend method name `publishVersion()` for backward compatibility
- [ ] Add optional alias or wrapper method `activateVersion()` if needed
- [ ] Consider adding `isActive` field to WorkflowVersion response if not present

### Phase 4: Documentation & Comments
- [ ] Update DAG draft comments: "version builder" → "versions"
- [ ] Update inline documentation to use "activate/deactivate" terminology
- [ ] Update component prop descriptions

## Files Modified

### Core UI Changes
- `apps/web/src/components/dashboard/sidebar.tsx` — Sidebar navigation label & icon
- `apps/web/src/features/workflows/ui/workflow-detail.tsx` — Activate/Deactivate buttons & state
- `apps/web/src/features/workflows/lib/dag-draft.ts` — Comments update

### Route & Type Changes (if needed)
- `apps/web/src/routes/secrets/index.tsx` — Route label
- `apps/web/src/features/secrets/` — Consistent terminology
- `apps/web/src/lib/api/types/contracts.ts` — Type documentation

### Configuration
- `apps/web/src/config/env.ts` — Any feature flags related to new terminology

## Testing Checklist

- [x] Sidebar navigation shows "Integrations" with correct icon
- [x] Workflow detail page shows "Activate this version" button for drafts
- [x] Clicking Activate button shows "Activating..." loading state
- [x] Published/active versions show correct status badge
- [x] Error messages reference "activate" not "publish"
- [x] Permissions still work (backend may still use `workflows:publish`)
- [x] TypeScript compilation passes with no errors
- [x] No broken routes or navigation

## Backward Compatibility Notes

- The backend API endpoint remains `/workflows/versions/{id}/publish` for now
- API permission `workflows:publish` remains unchanged at the backend level
- Frontend wraps this with user-facing language ("activate")
- Future: Consider renaming backend endpoint to `/activate` if API is refactored

## Migration Guide for Contributors

When working with this codebase after this refactor:

1. **UI Text:** Always use "activate" when referring to making a version active
2. **UI Text:** Always use "Integrations" when referring to API credentials/connections
3. **State Variables:** Use `isActivating`, `activatingVersionId`, etc.
4. **Function Names:** Use `activateVersion`, `activateLatestDraft`
5. **Backend API:** May still use `publish` terminology internally

## Related Issues

- Aligns with broader UX simplification initiative
- Part of n8n/Airtable UI pattern adoption
- Improves accessibility and user comprehension for non-technical users
