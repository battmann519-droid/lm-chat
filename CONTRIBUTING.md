# Contributing to LM Chat

Thanks for your interest in contributing!

- Please open issues for bugs or feature requests.
- For code changes, open a pull request against `main` and include a short description, testing notes, and any security considerations.
- Keep tests fast and deterministic; this project includes a mock LM server for integration tests (`scripts/run-tests-with-mock.js`).

We use a one-time workspace consent model for dangerous tools (shell, node); contributions that alter this behavior should include security rationale and tests.
