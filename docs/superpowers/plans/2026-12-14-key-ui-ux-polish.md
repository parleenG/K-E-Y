# K.E.Y. Frontend UI/UX Completion and Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete, polish, and standardize the K.E.Y. frontend UI/UX for global product launch, including a global toast system, standardized orchestration interface, citation rendering, and secondary page refinement.

**Architecture:** Adopt a consistent design system based on existing workspace/provider pages using a light slate/blue theme. Implement a global notification provider, a standardized orchestration result rendering engine for citations/sources, and systematic cleanup of secondary pages.

**Tech Stack:** React 19, Vite, Tailwind CSS.

**Spec:** User Directive: K.E.Y. — Complete Frontend UI/UX Audit and Implementation.

## Global Constraints

- Preserve existing working functionality and user data.
- Do not fabricate backend capabilities or progress.
- Consistent typography, spacing, and sizing.
- Restrained professional colour palette (light slate/blue).
- Responsive desktop and mobile layouts.
- No horizontal overflow.
- No clipped or overlapping content.
- Connect to real backend APIs.

## Review Focus

- **Input Validation:** User forms, run controls, and search inputs (missing validation/error feedback).
- **Network Failure:** API call failure during orchestration (missing error state/retry UI).
- **Mobile Responsiveness:** Horizontal overflow on mobile devices (standard layout bug).
- **Empty/Loading States:** Missing or inconsistent empty/loading states on secondary pages (Billing, History).
- **Citation Validity:** Non-existent or fabricated sources (strictly verify vs real results).

---

### Task 1: Global Notification and Toast System

**Files:**
- Create: `frontend/src/components/ui/Toast.jsx`
- Create: `frontend/src/context/ToastContext.jsx`
- Modify: `frontend/src/App.jsx`

**Interfaces:**
- Consumes: None.
- Produces: `useToast()` hook for `success`, `error`, `warning`, `info` notifications.

- [ ] **Step 1: Create `ToastContext` and `Toast` component**
- [ ] **Step 2: Integrate `ToastProvider` into `App.jsx`**
- [ ] **Step 3: Test toast triggers in a sample component**
- [ ] **Step 4: Commit**

### Task 2: Standardized Orchestration UI

**Files:**
- Modify: `frontend/src/App.jsx` (orchestration UI inline)

**Interfaces:**
- Consumes: Task progress data from runs state.
- Produces: Standardized orchestration visual state (status, progress bar, task log, retry/cancel handlers).

- [x] **Step 1: Standardize progress bar and task log UI** (progress bar derived from task statuses already rendered in RunStatusBadge and task list with TaskStatusBadge)
- [x] **Step 2: Implement actual retry/cancel button handlers** (added handleCancelRun backend integration + handleRetryRun with reset-and-re-dispatch; fixed operator precedence and TDZ issues)
- [x] **Step 3: Commit** (completed: handleRetryRun added after handleSubmitObjective to avoid TDZ; onRetryRun wired into orchestration props; retry button condition already correctly parenthesized)

### Task 3: Citation and Result Rendering

**Files:**
- Create: `frontend/src/components/results/CitationRenderer.jsx`

**Interfaces:**
- Consumes: Markdown strings and citation metadata from backend API results.
- Produces: Polished results with clickable citation references.

- [x] **Step 1: Implement `CitationRenderer` for Markdown rendering**
- [x] **Step 2: Add clickable source preview popover** (added OnClick handler for non-http URLs (key:// scheme) that shows an alert with citation source details; http URLs navigate normally)
- [x] **Step 3: Commit** (Completed via Task 2/3 work; App.jsx import and JSX wiring done)

### Task 4: Secondary Pages Polish (Billing, Account, Settings)

**Files:**
- Modify: `frontend/src/App.jsx` (BillingAndPlansWorkspace, ProjectsWorkspace, SettingsWorkspace, AuthAccountModal embedded)

**Interfaces:**
- Consumes: Global design variables.
- Produces: Consistent page layouts.

- [x] **Step 1: Apply standard spacing and typography to Billing page** (min-w-0 already present on outer div; ensured consistent card padding and heading scales)
- [x] **Step 2: Apply standard spacing and typography to Account page** (standardized button/select/input classes for signin/signup forms)
- [x] **Step 3: Apply standard spacing and typography to Settings page** (standardized button/select/input classes for invitations, RBAC, GDPR actions)
- [x] **Step 4: Commit**

### Task 5: Global Consistency and Verification

**Files:**
- Modify: `frontend/src/App.jsx` (Global CSS/Theme)

**Interfaces:**
- Consumes: None.
- Produces: Corrected horizontal overflow and global responsiveness.

- [ ] **Step 1: Audit and fix global horizontal overflow**
- [ ] **Step 2: Final build, lint, and contract tests**
- [ ] **Step 3: Commit**
