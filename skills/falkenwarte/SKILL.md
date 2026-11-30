---
name: falkenwarte
description: Use when a person starts a T3 task from a Falkenwarte ticket, or explicitly asks you to read or create a Falkenwarte ticket.
---

# Work on a Falkenwarte ticket

Falkenwarte manages projects and tickets. T3 provides the agent and its workspace. A person chooses the agent and explicitly starts each run from the ticket. You cannot start or schedule runs yourself.

## Read the assigned task

Use the `task_id`, `run_id`, and attempt from the T3 task message as your reference. Follow the target project's instructions and work in the project workspace that T3 opened.

Call `task_handoff_get` for the given `task_id`. Read the ticket description, success criteria, registered links, and any context from the explicitly named previous run. Do not guess missing details or replace the assigned ticket with another one.

Use only tools, credentials, and project paths available in your environment. Never ask the user to paste a token into chat. If a required permission or provider setting is missing, explain which one and wait for it to be provided through the secure setup.

## Ask for input when blocked

Ask the user through the active T3 conversation if the answer can unblock the work. Otherwise include the question in `open_questions` and report `blocked`. Do not decide for the ticket owner.

Create a Falkenwarte ticket only when the user explicitly asks you to do so. `tasks_create` creates a normal project ticket immediately at the project's default status. It does not classify the ticket or start an agent. Include the returned `task_id` in your response.

## Report completed work

Before reporting, call `runs_get` with the given `run_id`. Check that the returned attempt and ticket revision match the start message. Use the current run version as `expected_version`.

Call `runs_report_result` with the run and attempt identity, ticket revision, current expected version, a fresh `report_id`, a fresh `client_request_id`, your outcome, a clear summary, artifacts, and open questions. Each artifact needs a `kind`, `label`, and actual `text` or registered `link_ids`.

Write the summary for the person who will review the ticket. State what changed, why it was needed, and how you checked it. Cover each success criterion. Name exact versions, commands, and observed results. If you skipped a check, say why. Keep the report easy to read with short paragraphs and one check result per artifact line.

For each artifact, include only the `criterion_ids` it actually supports. An installation report can support an installation criterion, while a test report can support the test criterion. If a criterion remains unchecked, name it in the summary and leave it unassigned.

Choose `reported_success` only when the assigned work is complete. Choose `needs_changes`, `blocked`, or `failed` when the evidence calls for it. Do not claim a test passed unless you ran it and observed the result. A reported result is the agent's statement; the owner reviews it and decides whether the ticket is complete.

If the response is lost, repeat the same report with the identical payload, `report_id`, and `client_request_id`. On `412 version_conflict`, call `runs_get` again and continue only if the run, attempt, and task revision still match. Use the current version and a new request ID for a changed report.
