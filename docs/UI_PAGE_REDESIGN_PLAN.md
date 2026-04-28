# UI Page Redesign — Airtable & n8n Patterns

**Date:** April 28, 2026  
**Objective:** Redesign web UI pages to match Airtable and n8n patterns for intuitive, non-technical user experience.

---

## Terminology Updates

### Global Term Mappings
| Current | New | Reasoning |
|---------|-----|-----------|
| Workflows | Automations | Clear action-oriented naming |
| Collections | Tables | Aligns with spreadsheet mental model (Airtable) |
| Trigger | Starts when | User-friendly conditional language |
| Run history | Activity | Simpler, more accessible term |
| Version builder | Versions editor | Shorter, clearer |
| Secrets | Integrations | Indicates connections, not just credentials |
| Publish | Activate | Action-oriented, aligns with on/off toggle |
| Status: published | Status: active | Consistent with activation model |

---

## Page Redesigns

### 1. HOME / DASHBOARD
**Current State:** Basic stats view  
**New State:** Quick overview + quick actions

**Layout:**
```
┌─────────────────────────────────────────┐
│ Welcome back, [User]                    │
├─────────────────────────────────────────┤
│                                         │
│ ┌──────────────────────────────────┐   │
│ │ What happened today              │   │
│ │ • 12 automations run             │   │
│ │ • 8 succeeded, 3 failed          │   │
│ │ • 245 messages sent              │   │
│ └──────────────────────────────────┘   │
│                                         │
│ ┌──────────────────────────────────┐   │
│ │ Failed runs (last 24h)           │   │
│ │ [Show 3 most recent failures]    │   │
│ └──────────────────────────────────┘   │
│                                         │
│ Quick actions:                          │
│ [+ New automation] [+ New table]        │
│                                         │
└─────────────────────────────────────────┘
```

**Components:**
- Summary card with key metrics (runs, messages, tables)
- Failed runs alert card with drill-down link
- Quick action buttons above fold

**Files to Create/Update:**
- `apps/web/src/features/dashboard/ui/dashboard-summary.tsx` (new)
- `apps/web/src/features/dashboard/ui/failed-runs-alert.tsx` (new)
- `apps/web/src/routes/dashboard.tsx` (update layout)

---

### 2. AUTOMATIONS PAGE (Currently Workflows)
**Current State:** List with basic filters  
**New State:** n8n-style card grid

**Layout:**
```
┌─────────────────────────────────────────────────┐
│ [Search...] [Filter] [Sort: Last run ▼]         │
├─────────────────────────────────────────────────┤
│                                                 │
│ ┌──────────────┐  ┌──────────────┐              │
│ │ Welcome       │  │ Send daily   │              │
│ │ automation    │  │ report       │              │
│ │ ───────────── │  │ ───────────── │              │
│ │ Draft ▪ 0/10  │  │ Active ▪ 2/10 │              │
│ │ Last run: 2h  │  │ Last run: now  │              │
│ │               │  │ Errors: 0      │              │
│ │ [▾ More] [X]  │  │ [▾ More] [X]   │              │
│ └──────────────┘  └──────────────┘              │
│                                                 │
│ [+ New automation]                              │
└─────────────────────────────────────────────────┘
```

**Card Elements:**
- Automation name + brief description
- Status badge: "Draft" | "Active" | "Paused"
- Last run timestamp
- Error count (if any) with red badge
- Hover actions: Edit, Run now, Duplicate, Delete
- Click card → open Builder

**Components:**
- `apps/web/src/features/automations/ui/automation-card.tsx` (new)
- `apps/web/src/features/automations/ui/automations-grid.tsx` (new)
- `apps/web/src/features/automations/ui/automations-list-page.tsx` (new)

**Files to Update:**
- `apps/web/src/routes/workflows/index.tsx` → `apps/web/src/routes/automations/index.tsx`
- Update sidebar link label
- Update navigation

---

### 3. AUTOMATION BUILDER (Currently Workflow Detail → Version Builder)
**Current State:** Form-based + JSON textarea  
**New State:** React Flow canvas with side panel

**Layout:**
```
┌────────────────────────────────────────────────────────────┐
│ [← Back] Automation name [✎ Edit] | [Run now] [On/Off]    │
├────────────────────────────────────────────────────────────┤
│ [View activity] (opens Activity filtered to this workflow) │
├────────────────────────────────────────────────────────────┤
│                                                            │
│ ┌───────────────────────────────┐  ┌──────────────────┐   │
│ │                               │  │ ✎ Step details   │   │
│ │  ┌────┐      ┌────┐      ┌──┐│  │ ───────────────  │   │
│ │  │ ► ◄├────→ │ AI ├────→ │  ││  │ Step name        │   │
│ │  └──┬─┘      └────┘      │  ││  │ ───────────────  │   │
│ │     │                    │  ││  │ [Config form    │   │
│ │     └────[+]────────────→│ S││  │  with fields]   │   │
│ │                          │  ││  │                 │   │
│ │                          └──┘│  │                 │   │
│ │                               │  │                 │   │
│ │ [+ Add step] [Mini map]       │  └─────────────────┘   │
│ └───────────────────────────────┘                         │
│                                                            │
│ [Save draft] [Activate version] [Version history]        │
└────────────────────────────────────────────────────────────┘
```

**Features:**
- **Canvas:** React Flow nodes with execution flow lines
- **Add Node:** Click `+` between nodes or at end → node type picker → node added
- **Right Panel:** Shows selected node properties, validation errors inline
- **Zoom/Pan:** Standard React Flow controls
- **Mini-map:** Quick navigation for complex automations
- **Status:** Show if active/draft with toggle
- **Activity access from detail:** `View activity` action on workflow detail opens Activity with a workflow filter applied
- **Recent activity preview:** optional compact panel on workflow detail showing last 5 runs with statuses and a `See all activity` CTA

**Available Node Types:**
- Start (trigger placeholder)
- Wait
- Filter / Condition
- Lookup rows (from table)
- Create row
- Update row
- Loop records
- Send email
- Send SMS
- Send WhatsApp message
- AI step (prompt)
- API call
- Log event
- End (optional)

**Components:**
- `apps/web/src/features/automations/ui/builder/builder-canvas.tsx` (new)
- `apps/web/src/features/automations/ui/builder/builder-node.tsx` (new)
- `apps/web/src/features/automations/ui/builder/builder-right-panel.tsx` (new)
- `apps/web/src/features/automations/ui/builder/workflow-activity-preview.tsx` (new, optional)
- `apps/web/src/features/automations/ui/builder/node-form-*.tsx` (per node type)
- `apps/web/src/features/automations/ui/builder/node-type-picker.tsx` (new)
- `apps/web/src/features/automations/lib/canvas-utils.ts` (new — zoom, node positioning)

**Files to Update:**
- `apps/web/src/routes/automations/$automationId.tsx` (route)
- `apps/web/src/features/automations/ui/workflow-detail.tsx` (add `View activity` deep link and optional preview block)
- Integrate React Flow: `npm i reactflow`

**Dependencies:**
```json
{
  "reactflow": "^11.10.0",
  "zustand": "^4.4.0"
}
```

---

### 4. TABLES PAGE (Currently Collections)
**Current State:** Simple list  
**New State:** Airtable-style split layout

**Layout:**
```
┌──────────────────┬──────────────────────────────────┐
│ [Search...]      │                                  │
│                  │                                  │
│ [+ New table]    │ Customers (22 records)           │
│                  │ [+ Row] [Filter] [Sort]          │
│ ✓ Customers      │ ───────────────────────────────  │
│   22 rows        │ │ ID │ Name │ Email │ Phone │    │
│                  │ ├─────────────────────────────┤  │
│ ✓ Emails         │ │ 1  │ John │ j@... │ 555-  │    │
│   18 rows        │ │ 2  │ Jane │ j@... │ 555-  │    │
│                  │ │ 3  │ Jack │ j@... │ 555-  │    │
│ ✓ Orders         │ │[+] │      │       │       │    │
│   142 rows       │ └─────────────────────────────┘  │
│                  │                                  │
│ [⋮] Delete       │ [Show more fields]               │
│ [⋮] Rename       │                                  │
│                  │                                  │
└──────────────────┴──────────────────────────────────┘
```

**Left Panel (20-25%):**
- List of tables with row counts
- Search/filter tables
- "+ New table" button
- Right-click context menu: Rename, Delete, Duplicate

**Right Panel (75-80%):**
- Table name + record count
- Spreadsheet-style grid
- Inline cell editing
- Add row button at bottom
- Quick add column button
- Row actions (copy, delete) on hover

**Components:**
- `apps/web/src/features/tables/ui/tables-list.tsx` (new — left panel)
- `apps/web/src/features/tables/ui/tables-spreadsheet.tsx` (new — right panel)
- `apps/web/src/features/tables/ui/table-cell-editor.tsx` (new)
- `apps/web/src/features/tables/ui/table-row.tsx` (new)
- `apps/web/src/features/tables/ui/table-header.tsx` (new)
- `apps/web/src/features/tables/model/use-tables.ts` (new)
- `apps/web/src/features/tables/model/use-table-data.ts` (new)

**Files to Update:**
- `apps/web/src/routes/collections/index.tsx` → `apps/web/src/routes/tables/index.tsx`
- Sidebar link label
- Navigation routing

**Libraries:**
- `@tanstack/react-table` (for column management, sorting, filtering)

---

### 5. INTEGRATIONS PAGE (Currently Secrets)
**Current State:** Simple form list  
**New State:** Card-based integration picker + credential manager

**Layout:**
```
┌──────────────────────────────────────────┐
│ [+ New integration]                      │
├──────────────────────────────────────────┤
│                                          │
│ ┌─────────────────┐ ┌─────────────────┐ │
│ │ 🔗 Stripe       │ │ 🔗 Sendgrid     │ │
│ │ Connected ✓     │ │ Not connected   │ │
│ │ (5 keys)        │ │                 │ │
│ │ [Manage]        │ │ [Connect]       │ │
│ └─────────────────┘ └─────────────────┘ │
│                                          │
│ ┌─────────────────┐ ┌─────────────────┐ │
│ │ 🔗 Twilio       │ │ 🔗 Google Sheets│ │
│ │ Connected ✓     │ │ Connected ✓     │ │
│ │ (2 keys)        │ │ (1 key)         │ │
│ │ [Manage]        │ │ [Manage]        │ │
│ └─────────────────┘ └─────────────────┘ │
│                                          │
└──────────────────────────────────────────┘
```

**Features:**
- Integration provider cards
- Status indicator (Connected/Not connected)
- Count of stored keys
- Click card or [Manage] → modal with credentials editor
- [+ New integration] → picker of available providers

**Components:**
- `apps/web/src/features/integrations/ui/integration-card.tsx` (new)
- `apps/web/src/features/integrations/ui/integrations-grid.tsx` (new)
- `apps/web/src/features/integrations/ui/integration-modal.tsx` (new)
- `apps/web/src/features/integrations/model/use-integrations.ts` (new)

**Files to Update:**
- `apps/web/src/routes/secrets/index.tsx` → `apps/web/src/routes/integrations/index.tsx`
- `apps/web/src/features/secrets/` → `apps/web/src/features/integrations/`

---

### 6. ACTIVITY PAGE (Currently Runs)
**Current State:** Table with filters  
**New State:** Timeline with expandable run cards

**Layout:**
```
┌────────────────────────────────────────┐
│ [Automation ▼] [Status ▼] [Last 7d]    │
├────────────────────────────────────────┤
│ Filter active: Automation = Welcome    │
├────────────────────────────────────────┤
│                                        │
│ Today                                  │
│ ├─ ✓ Welcome · 2:45 PM                │
│ │  └─ [3 steps] Duration: 120ms       │
│ │     Output: "Email sent"            │
│ │     [View trace] [Retry]            │
│ │                                     │
│ ├─ ✓ Daily digest · 1:30 PM          │
│ │  └─ [2 steps] Duration: 450ms       │
│ │                                     │
│ ├─ ✗ Sync data · 12:15 PM            │
│ │  └─ Step 2 failed: "Timeout"        │
│ │     [View trace] [Debug] [Retry]    │
│                                        │
│ Yesterday                              │
│ ├─ ✓ Send alerts · 8:30 PM           │
│ │  └─ [4 steps] Duration: 300ms       │
│                                        │
└────────────────────────────────────────┘
```

**Features:**
- Timeline grouped by date
- Expandable run cards
- Status badge (✓ ✗ ⏳) with color
- Quick actions on hover: View trace, Retry, Debug
- Detailed run info: step count, duration, output preview
- Deep link to run detail page
- Supports URL-driven filters (workflow/automation id, status, date range)
- When opened from workflow detail, the workflow filter is pre-applied and visible as a filter chip
- `Clear workflow filter` action returns to full Activity view

**Components:**
- `apps/web/src/features/activity/ui/activity-timeline.tsx` (new)
- `apps/web/src/features/activity/ui/activity-run-card.tsx` (new)
- `apps/web/src/features/activity/model/use-activity.ts` (new)
- `apps/web/src/features/activity/lib/activity-filters.ts` (new, URL filter parse/serialize)

**Files to Update:**
- `apps/web/src/routes/activity/index.tsx` (read URL search params and apply initial filter state)
- `apps/web/src/routes/automations/$automationId.tsx` (link to `/activity?automationId=<id>`)
- Rename "Runs" to "Activity" in navigation

---

## Component Library Updates

### New HeroUI Components Usage
- **Card** — Used for automation cards, integration cards
- **Table** — Used for spreadsheet editor (consider TanStack Table)
- **Modal** — Used for integration credential modal
- **Tabs** — Used in node forms for multi-section configuration
- **Button** — Icon buttons for add, delete, edit actions
- **Input** — Inline cell editing
- **Select** — Dropdown for node type picker, table selector
- **Tooltip** — Hover hints on card actions
- **Badge** — Status labels (Active, Draft, Error count)

### Third-Party Packages to Add
```json
{
  "reactflow": "^11.10.0",
  "@tanstack/react-table": "^8.11.0",
  "zustand": "^4.4.0",
  "react-grid-layout": "^1.4.4"
}
```

---

## File Structure After Redesign

```
apps/web/src/
├── features/
│   ├── automations/                    (NEW — was workflows)
│   │   ├── ui/
│   │   │   ├── automation-card.tsx
│   │   │   ├── automations-grid.tsx
│   │   │   ├── automations-list-page.tsx
│   │   │   ├── builder/
│   │   │   │   ├── builder-canvas.tsx
│   │   │   │   ├── builder-node.tsx
│   │   │   │   ├── builder-right-panel.tsx
│   │   │   │   ├── node-form-ai-step.tsx
│   │   │   │   ├── node-form-send-email.tsx
│   │   │   │   ├── node-form-loop.tsx
│   │   │   │   └── [... other node forms]
│   │   │   └── builder-page.tsx
│   │   ├── lib/
│   │   │   └── canvas-utils.ts
│   │   └── model/
│   │       ├── use-automations.ts
│   │       └── use-automation.ts
│   ├── tables/                         (NEW — was collections)
│   │   ├── ui/
│   │   │   ├── tables-list.tsx
│   │   │   ├── tables-spreadsheet.tsx
│   │   │   ├── table-cell-editor.tsx
│   │   │   ├── table-row.tsx
│   │   │   └── tables-page.tsx
│   │   ├── model/
│   │   │   ├── use-tables.ts
│   │   │   └── use-table-data.ts
│   │   └── lib/
│   │       └── table-utils.ts
│   ├── integrations/                  (NEW — was secrets)
│   │   ├── ui/
│   │   │   ├── integration-card.tsx
│   │   │   ├── integrations-grid.tsx
│   │   │   ├── integration-modal.tsx
│   │   │   └── integrations-page.tsx
│   │   └── model/
│   │       └── use-integrations.ts
│   ├── activity/                       (NEW — was workflows > runs)
│   │   ├── ui/
│   │   │   ├── activity-timeline.tsx
│   │   │   ├── activity-run-card.tsx
│   │   │   └── activity-page.tsx
│   │   └── model/
│   │       └── use-activity.ts
│   ├── dashboard/
│   │   ├── ui/
│   │   │   ├── dashboard-summary.tsx   (UPDATE)
│   │   │   ├── failed-runs-alert.tsx   (NEW)
│   │   │   └── dashboard-page.tsx      (UPDATE)
│   │   └── model/
│   │       └── use-dashboard.ts        (UPDATE)
│   └── [... existing features ...]
├── routes/
│   ├── automations/                    (NEW)
│   │   ├── index.tsx
│   │   ├── $automationId.tsx
│   │   └── new.tsx
│   ├── tables/                         (NEW)
│   │   ├── index.tsx
│   │   ├── $tableId.tsx
│   │   └── new.tsx
│   ├── integrations/                   (NEW)
│   │   └── index.tsx
│   ├── activity/                       (NEW)
│   │   ├── index.tsx
│   │   └── $runId.tsx
│   ├── dashboard.tsx                   (UPDATE)
│   └── [... existing routes ...]
```

---

## Implementation Phases

### Phase 1: Foundation (1 week)
- [x] Rename sidebar navigation labels
- [x] Update route structure (`/workflows` → `/automations`, `/collections` → `/tables`, `/secrets` → `/integrations`)
- [x] Create page shells for new layouts
- [x] Update component imports and file structure

### Phase 2: Automations List (1 week)
- [x] Build automation card component
- [x] Create grid layout
- [x] Add status badges, error counts, last-run timestamps
- [x] Implement hover actions
- [x] Wire up data fetching

### Phase 3: Tables/Spreadsheet (1.5 weeks)
- [x] Left panel: table list
- [x] Right panel: spreadsheet grid using TanStack Table
- [x] Inline cell editing
- [x] Add row/column UI
- [x] Row/column context menus

### Phase 4: Builder Canvas (2 weeks)
- [x] Install and configure React Flow
- [x] Create builder canvas layout
- [x] Build node components
- [x] Implement right-side property panel
- [x] Add node type picker & add node flow
- [x] Integrate existing step forms

### Phase 5: Integrations & Activity (1 week)
- [ ] Build integration cards
- [ ] Create integration modal
- [ ] Wire up credential management
- [ ] Build activity timeline
- [ ] Implement run card expand/collapse
- [ ] Add workflow-detail `View activity` CTA
- [ ] Implement URL-driven activity filters (`automationId`, `status`, `from`, `to`)
- [ ] Add workflow-scoped activity preview block in workflow detail (optional)

### Phase 6: Dashboard & Polish (1 week)
- [ ] Create dashboard summary cards
- [ ] Add failed runs alert
- [ ] Breadcrumb navigation across pages
- [ ] Empty states for all pages
- [ ] Loading skeletons
- [ ] Error boundaries

---

## Testing Checklist

### Functional Tests
- [ ] Navigation between all pages works
- [ ] Automation cards display correct status/counts
- [ ] React Flow canvas renders without errors
- [ ] Adding a node to canvas works
- [ ] Right panel opens/closes on node selection
- [ ] Spreadsheet grid renders table data
- [ ] Inline cell editing works
- [ ] Integration modal opens/closes
- [ ] Activity timeline groups by date correctly
- [ ] Clicking `View activity` from workflow detail opens Activity with workflow filter pre-applied
- [ ] Activity URL filter persists on refresh and can be shared
- [ ] `Clear workflow filter` returns to full activity list

### UX Tests
- [ ] Search/filter works on all list pages
- [ ] Hover states visible and intuitive
- [ ] Loading states show spinner
- [ ] Empty states are clear
- [ ] Error messages are helpful
- [ ] Mobile responsiveness (if applicable)

### Accessibility Tests
- [ ] Tab navigation works
- [ ] Screen reader announces status badges
- [ ] Color contrast meets WCAG standards
- [ ] Keyboard shortcuts available (e.g., Escape to close)

---

## Notes

- **Backward Compatibility:** Old URLs (`/workflows`, `/collections`, `/secrets`) should redirect to new URLs
- **Feature Flags:** Consider gating new UI behind a feature flag during rollout
- **Analytics:** Track which page users visit to measure adoption
- **Help Tooltips:** Add contextual help hints for new builder canvas
- **Onboarding:** Update getting-started flow to show new terminology

