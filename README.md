# KEY

KEY is the independent next-generation codebase for the RavenX OS product vision.

## Repository boundaries

- This repository is separate from the original `parleenG/ravenx-os` repository.
- Do not copy changes back into the original RavenX repository.
- Keep KEY's backend, frontend, environment configuration, secrets, and development history independent.

## Current source baseline

The `source/gemini-frontend-source.txt` file contains the Gemini-generated frontend source snapshot supplied for this project. It is preserved as a source artifact, not yet represented as a complete runnable frontend application.

The supplied material currently does not include a verified package manifest, complete frontend directory, or backend implementation. These must be added and tested as separate work.

## Development principles

- Preserve existing product functionality while integrating.
- Never commit API keys, credentials, private keys, or populated environment files.
- Use environment variable examples with placeholders only.
- Verify API contracts between frontend and backend.
- Prefer small, testable changes and document incomplete or unverified behavior.
