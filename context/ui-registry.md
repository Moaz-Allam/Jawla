# UI registry

*Component inventory. Check here before creating any component; add a row after creating one. A
near-duplicate of a listed component is a bug.*

| Component | Path | Purpose | Variants | Added (position) |
|---|---|---|---|---|
| `Button`, `buttonClasses` | `src/components/ui/button.tsx` | Every button, and links styled as buttons; hover, focus, disabled, loading (`pending`) states; 44px min height | primary, secondary, destructive | 01 |
| `Field`, `TextAreaField`, `SelectField` | `src/components/ui/field.tsx` | Labelled controls with persistent label, hint, and error tied via `aria-describedby` / `aria-invalid` | input, textarea, select | 01 |
| `Notice` | `src/components/ui/notice.tsx` | Inline feedback after an action (`role="alert"` for errors, `status` otherwise) | error, success, info | 01 |
| `StatusBadge` | `src/components/ui/status-badge.tsx` | Small text status pill (colour never alone) | success, danger, warning, neutral | 01 |
| `useFormAction` | `src/components/ui/use-form-action.ts` | Submit a server action from onSubmit so React 19 doesn't clear input after an error; returns `ready` for the hydration guard | — | 01 |
| `useHydrated` | `src/components/ui/use-hydrated.ts` | False until React hydrates; keep submit buttons disabled until then | — | 01 |
| `LocaleSwitch` | `src/components/locale-switch.tsx` | EN ⇄ AR link for the current page, labelled in the other language | — | 01 |
| `StaffFrame` | `src/components/staff/staff-frame.tsx` | Header (brand, "Staff area", language) + footer for login, access disabled, password pages | — | 01 |
| `SignOutButton` | `src/components/staff/sign-out-button.tsx` | Sign out form, returns to the login page in the given language | Button variants | 01 |
| `StaffPrivacy` | `src/components/staff/staff-privacy.tsx` | Stops PostHog and Sentry recording on staff pages (AC-16) | — | 01 |
| `Pagination` | `src/components/admin/pagination.tsx` | Numbered admin list pages (50 per page) with range summary | — | 01 |
| `AccessToggleForm` | `src/app/[locale]/(staff)/admin/access-toggle-form.tsx` | Disable (reason + confirm) / enable for agencies and staff | — | 01 |
| `TemporaryPassword` | `src/app/[locale]/(staff)/admin/staff/temporary-password.tsx` | Shows a temporary password once, masked from replay and analytics, with copy | — | 01 |
