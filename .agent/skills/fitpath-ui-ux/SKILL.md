
---
name: fitpath-ui-ux
description: Use when designing, implementing, improving, or reviewing FitPath frontend UI/UX, responsive layouts, mobile experiences, accessibility, design systems, and frontend interactions.
---

# FitPath UI/UX Engineering Skill

## Product Context

FitPath is an AI-powered job-search assistant.

It helps users:
- Discover and aggregate job opportunities.
- Track applications and their statuses.
- Manage companies and job sources.
- Analyze job descriptions and matching.
- Use AI-assisted features to improve their job search.

The application should feel like a professional SaaS product, not a generic admin dashboard.

## Design Philosophy

- Prioritize clarity, simplicity, and usability.
- Create a modern, polished, trustworthy visual identity.
- Avoid generic AI-generated dashboard aesthetics.
- Avoid excessive gradients, unnecessary glassmorphism, and decorative elements.
- Use consistent spacing, typography, colors, borders, and shadows.
- Establish a reusable design system.
- Use meaningful empty states, loading states, error states, and success feedback.
- Keep information density appropriate for each screen.

## Mobile-First Responsive Design

Mobile responsiveness is a core requirement, not an afterthought.

Test and optimize for:
- Small phones: 320px–375px.
- Standard phones: 376px–430px.
- Tablets: 768px–1024px.
- Desktop: 1025px and above.

Requirements:
- No horizontal overflow.
- Navigation must work naturally on mobile.
- Use a mobile-friendly navigation pattern where appropriate.
- Tables should become mobile-friendly cards or controlled scrollable regions.
- Forms must be comfortable to use with touch input.
- Buttons and interactive targets should ideally be at least 44x44px.
- Use appropriate font sizes and spacing.
- Handle long job titles, company names, and descriptions gracefully.
- Respect mobile safe areas.
- Ensure dialogs and dropdowns fit mobile screens.
- Never hide essential functionality on mobile.

## UX Requirements

- Minimize unnecessary clicks.
- Make primary actions visually obvious.
- Maintain consistent navigation and page hierarchy.
- Provide clear feedback after user actions.
- Prevent accidental destructive actions.
- Use skeleton loading where appropriate.
- Design useful empty states that guide users toward their next action.
- Support keyboard navigation and visible focus states.
- Respect reduced-motion preferences.

## Implementation Rules

1. Inspect the existing frontend architecture before making changes.
2. Identify the current framework, styling solution, component library, and existing design tokens.
3. Reuse existing components where appropriate.
4. Do not introduce unnecessary dependencies.
5. Keep components reusable and maintainable.
6. Avoid duplicated styling and inconsistent one-off CSS.
7. Use semantic HTML and accessible controls.
8. Preserve all existing API contracts and backend functionality.
9. Never replace real application data with hardcoded mock data.
10. Do not rewrite backend functionality when the task is UI/UX improvement.

## Design Workflow

For every significant UI/UX improvement:

1. Inspect the existing application and its user flows.
2. Identify usability problems and visual inconsistencies.
3. Establish a consistent design direction.
4. Implement improvements incrementally.
5. Verify desktop, tablet, and mobile layouts.
6. Test all existing interactions.
7. Fix visual regressions, overflow, and accessibility issues.

## Quality Checklist

Before considering a page complete, verify:

- [ ] Looks professional on desktop.
- [ ] Works correctly on mobile.
- [ ] No horizontal overflow.
- [ ] All buttons and interactions work.
- [ ] Forms are mobile-friendly.
- [ ] Loading, empty, and error states exist.
- [ ] Typography and spacing are consistent.
- [ ] Accessibility and keyboard navigation are considered.
- [ ] Existing business logic remains intact.
- [ ] No unnecessary backend or API changes.
