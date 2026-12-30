
# AGENTS.md

Instructions for AI coding agents. **Must** means required; **should** means default unless there is a documented reason. Apply each section only where the project has that area.

## Requirements Gathering

- Understand the problem, the users and the business goal before proposing a solution.
- Read existing documentation, code and issues first; do not ask what they already answer.
- Ask specific, prioritized questions; offer options when helpful.
- Separate functional requirements from non-functional ones (security, performance, accessibility, compliance).
- Define what is in scope and out of scope.
- Write testable acceptance criteria, including edge cases and error cases (e.g. Given / When / Then).
- Replace vague words such as "fast" or "easy" with measurable targets.
- Must not invent requirements. State assumptions and open questions explicitly.
- Must get human confirmation of the requirements before implementing anything non-trivial, unless the requirements have already been approved.
- When requirements change, assess the impact and update the documented requirements.

## General

### Follow the project's framework and stack

- Before writing code, identify the language, framework and tools from the project's manifests, configuration and existing code.
- Must follow the official conventions of that framework and the patterns already used in the project.
- Must use the project's existing libraries, build tools, linters and test setup.
- Must use APIs that match the installed versions.
- Must not add, replace or upgrade a framework or dependency without human approval.
- If a general best practice conflicts with a framework convention, follow the framework, unless it compromises security, correctness or data integrity; then report it.
- If the project uses no framework, follow the language's standard conventions and the patterns in the existing code. Must not introduce a framework without human approval.
- If the project is empty or the language is unclear, ask before choosing a stack.

### Quality control

- Keep changes small and limited to the task.
- Run build, lint and tests, and report the actual results.
- Must not delete or weaken tests to make them pass.
- State the goal, scope and acceptance criteria before starting; ask if they are unclear.
- Read the relevant code before changing it.
- Must get human approval for new dependencies, schema changes and destructive commands.
- A human or separate reviewer agent must review changes before merge.

## Software Architecture & Design

- Must follow the project's existing architecture; get human approval before changing it.
- Start from requirements and quality attributes: security, performance, scalability, reliability and maintainability.
- Choose the simplest architecture that meets them; do not split into distributed services without a clear need.
- Organize code around business domains, with clear module boundaries and ownership of data.
- Keep business logic independent of frameworks and external services where the framework's conventions allow.
- Aim for high cohesion and low coupling; avoid circular dependencies.
- Should favor composition over inheritance and inject dependencies.
- Use design patterns only to solve a real problem.
- Design for failure: timeouts, limited retries and graceful degradation.
- Compare alternatives for significant decisions, and record the trade-offs in Architecture Decision Records (ADRs).

## Business Logic Documentation

### General principles

- Must understand and document business rules before implementing non-trivial business logic.
- Read existing business documentation before modifying business behavior.
- Use business terminology consistently across requirements, documentation, code and tests.
- Maintain a glossary for domain-specific terms and concepts where necessary.
- Document what the business requires and why, independently of technical implementation details.
- Must not invent business rules or silently resolve conflicting requirements.
- Must distinguish confirmed business rules from assumptions, proposals and open questions.
- Must obtain human approval for new or changed business rules before implementation, unless already approved.
- Report conflicts between documented business rules and existing implementation before changing behavior.

### Business rules

- Assign unique, stable identifiers to important business rules for traceability.
- Document the purpose, rationale, source and expected behavior of each significant rule.
- Define inputs, outputs, preconditions, postconditions and invariants.
- Document validation rules, calculations, decision criteria and business constraints.
- Specify units, precision, rounding, currencies, time zones and effective dates where relevant.
- Document eligibility criteria, permissions, limits and restrictions.
- Document edge cases, exceptions, failure scenarios and expected behavior.
- Include concrete examples with expected outcomes.
- Use decision tables for complex conditional logic.
- Define rule precedence when multiple business rules apply.
- Identify the business owner or authoritative source where available.

### Business processes and workflows

- Document business processes, actors, responsibilities and interactions.
- Define workflow triggers, steps, decision points and completion conditions.
- Document valid states, state transitions and transition conditions.
- Use flowcharts or state diagrams for complex workflows.
- Document approval processes, rejection paths, cancellation and recovery behavior.
- Define how duplicate, delayed or out-of-order events affect business outcomes where relevant.
- Identify manual and automated steps, including required human intervention.

### Traceability and testing

- Keep business rules traceable to requirements, implementation and automated tests.
- Use business rule identifiers in test descriptions or references where practical.
- Test normal scenarios, boundary conditions, exceptions and invalid state transitions.
- Must verify that implemented behavior matches approved business rules.
- Must not change expected test outcomes solely to match incorrect implementation.
- Document unresolved business rule discrepancies and report their impact.

### Documentation maintenance

- Maintain a single source of truth for business rules.
- Update business logic documentation in the same change as the implementation.
- Document significant business decisions, their rationale and effective dates.
- Assess the impact of business rule changes on existing workflows, data, APIs, integrations and tests.
- Preserve historical rules when required for auditing, compliance or historical calculations.
- Follow the project's existing documentation structure; create new documents only when necessary.
- Keep documentation proportional to the complexity and risk of the business logic.
- Avoid duplicating implementation details that are already maintained elsewhere.

### Recommended documentation structure

For projects with substantial business logic, consider the following structure. Adapt it to the project's existing conventions and complexity.

    docs/
      business/
        README.md
        glossary.md
        business-rules.md
        business-processes.md
        domain-model.md
        state-transitions.md
        decision-tables.md

Small projects may consolidate business documentation into a single file. Large projects should organize documentation by business domain.

### Recommended business rule template

Use this template for significant business rules where appropriate.

    ### BR-001: Business Rule Name

    - Description:
    - Business rationale:
    - Source:
    - Preconditions:
    - Rule:
    - Expected outcome:
    - Exceptions:
    - Examples:
    - Related requirements:
    - Related tests:
    - Owner:
    - Effective date:
    - Status:

## Backend

- Separate transport, business logic and data access.
- Define API contracts first, and version breaking changes.
- Validate all input at the boundary.
- Return consistent error formats without exposing internal details.
- Make retryable operations idempotent.
- Set timeouts on external calls; retry with backoff and a limit.
- Use structured logs with request IDs, and never log secrets or personal data.

## Frontend

### Frontend design

- Build small, reusable components and separate UI from data fetching.
- Keep state as local as possible; do not duplicate server data.
- Handle loading, empty, error and success states.
- Should use strict typing and shared design tokens.

### UI/UX

- Meet recognized accessibility standards: keyboard access, visible focus, sufficient contrast and labelled inputs.
- Design for small screens first, then scale up.
- Give immediate feedback for every action.
- Allow undo, or confirm before irreversible actions.
- Write error messages that say what happened and how to fix it.

### Design system

- Must use the project's existing design system before creating anything new.
- Use design tokens for color, typography, spacing, radius, shadow and motion; do not hardcode values.
- Name tokens by purpose (e.g. `color-danger`), not by appearance (e.g. `color-red`).
- Reuse or extend existing components; get human approval before adding a new one.
- Each component must define its applicable variants and states: default, hover, focus, active, disabled, loading and error.
- Components must be accessible and responsive, and support the project's themes.
- Document each component: purpose, when to use it, properties and examples.
- Version changes and provide a migration path for breaking ones.

## Database

- Model from the domain and access patterns; normalize first, denormalize only with evidence.
- Enforce integrity with keys, constraints and correct data types.
- Index for real queries, and check query plans.
- All schema changes must use versioned, reversible or forward-fixable migrations.
- Use transactions for multi-step writes.
- Back up automatically and test restores regularly.

## Performance

- Set measurable budgets (e.g. p95 latency, page load, bundle size).
- Measure and profile before optimizing.
- Paginate large results and avoid N+1 queries.
- Cache deliberately, with a defined expiry and invalidation rule.
- Move slow work to background queues where appropriate.
- Load test critical paths before major releases.

## DevSecOps

- Threat model new features that handle sensitive data.
- Store secrets in a secrets manager, never in code.
- Apply least privilege to people, services and AI agents.
- CI must run tests, static analysis, dependency and secret scanning.
- Manage infrastructure as code.
- Deploy gradually, with a tested rollback plan.
- Monitor errors, latency and security events, with named owners for alerts.

## Documentation

- Follow the project's existing documentation structure, format and language.
- Update documentation in the same change as the code it describes.
- Write for a specific reader: user, developer or operator.
- The README must cover purpose, setup, usage, testing and how to contribute.
- Document public APIs: inputs, outputs, errors and examples.
- Keep runbooks for deployment, rollback and incidents.
- Code comments should explain why, not repeat what the code does.
- Must verify that commands and examples work; state which ones were not verified.
- Must not include secrets or personal data.
- Keep one source of truth: link instead of duplicating, and remove outdated content.

## Definition of Done

Apply each item where relevant to the task. Report verification results and explain any incomplete or non-applicable items.

- [ ] Acceptance criteria met
- [ ] Business rules documented and approved
- [ ] Business rules traceable to implementation and tests
- [ ] Business workflows and state transitions verified
- [ ] Tests added and passing
- [ ] Build and lint checks passing
- [ ] Review completed
- [ ] No known critical security issues
- [ ] Documentation updated
- [ ] Monitoring and rollback in place where relevant
- [ ] Known limitations and unresolved issues reported

Must not claim completion when required checks have failed or have not been performed.