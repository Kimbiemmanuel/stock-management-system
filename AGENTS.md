# Project-wide instructions for coding agents

- Read the relevant requirements, use cases, architecture documents, decisions, and service documentation before implementation.
- Follow the approved architecture and the assigned service boundary.
- Keep each service's business logic and data ownership independent.
- Never access or modify another service's database directly.
- Use documented, versioned API and event contracts for cross-service communication.
- Write tests for business logic and report exactly which checks were run and their results.
- Validate inputs and handle errors consistently with the conventions documented for the project.
- Never invent business rules, actors, permissions, workflows, or data fields. Record gaps as unresolved questions.
- Keep changes limited to the assigned task and preserve unrelated existing work.
- Report assumptions and unresolved decisions with every implementation handoff.
- Do not claim tests, type checks, linting, or builds pass unless they were actually executed successfully.
- Do not commit or push unless the user explicitly requests it.
