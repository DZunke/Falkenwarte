---
name: falkenwarte
description: Use when a person asks you to capture or work on a Falkenwarte topic, milestone, task, or existing ticket through Falkenwarte MCP.
---

# Work with Falkenwarte

Falkenwarte stores human-owned topics, their research and plans, project context, agent feedback, images, and existing project tickets. A person decides what to capture, which plan items to approve, and when to start each T3 run.

## Respect the assigned scope

Use the `topic_id`, `run_id`, attempt, and subject revision in the T3 task message as your reference. Work only on the topic or plan item named in that message and use the project workspace T3 opened for the run.

For a topic run, call `topics_get` with the assigned `topic_id`. Read the work order, project context, type instructions, plan, feedback, and available artifact metadata before acting. For a milestone or task run, read the named node and its parent context, then keep changes within the assigned scope.

Unassigned topics are owner-only. A technical token with project access cannot discover or read the unassigned-topic inbox; use only the details explicitly included in the run message and ask the owner to assign the topic to a project if you need more context through MCP.

Use only tools, credentials, and project paths available in your environment. Never ask the user to paste a token into chat. If a required permission or provider setting is missing, explain which one and wait for it to be provided through secure setup.

## Capture only when asked

Call `topics_capture` only when the user explicitly asks you to save a thought or work request in Falkenwarte. Preserve the user's intent and wording in the title and description; do not silently turn a note into an approved plan or start an agent run.

Capture can create an unassigned inbox topic when no project is provided. A capture-only token can submit that item but cannot list or read it afterward. Do not use capture to bypass project read or write permissions.

## Research and propose a plan

When the owner starts a topic-level **Ausarbeitung**, read the topic's configured type and follow its required sections and instructions. Also follow the work order, additional analysis instruction, selected feedback, and run instruction. Save section text in the topic's `analysis` map through `topics_update`, using each configured section key. If a needed section is missing, explain the gap in your report instead of inventing a requirement.

Research the relevant project code and available sources within the assigned scope. Separate verified facts, inferences, risks, and open questions. Link or identify sources so the owner can check important claims. Do not make project changes during a research-only assignment unless the run message explicitly asks for implementation.

Propose milestones and tasks with `topic_plan_add`, and refine only the assigned proposal with `topic_plan_update`. Keep tasks directly under the topic when they stand alone; use direct child tasks to break a milestone into manageable work. State a clear outcome and a checkable result for each proposed item. Do not replace human-authored plan content, broaden the assignment, or approve any item.

Use `topic_feedback_add` to record a response to feedback on the topic or the assigned plan item. Keep the response attached to the same scope so the owner can follow the iteration. When another role is assigned, treat its run instruction and the existing feedback as the handoff; do not assume that you are the only agent involved.

## Work on an approved plan item

A person must approve a task or milestone before it can be started as implementation work. Approval is tied to the exact current content version. A milestone approval includes its current direct tasks; individual task approval covers only that task. If a plan item changes, do not assume its former approval still applies. Changing analysis section text does not invalidate a plan approval.

For a started milestone or task, follow the owner-provided run instruction, inspect the topic and node context, and change only what the assignment authorizes. A task may be implemented without touching its sibling tasks. A milestone assignment may cover its current direct tasks; report any missing decision or scope conflict before exceeding it.

You cannot approve plans, start or schedule another T3 run, or mark a topic complete for the owner. Report blockers and wait for an owner decision when the work requires a new approval, project assignment, or scope change.

## Attach and review images

Use `topic_artifact_upload` for an image that belongs to the topic or assigned plan item. Accepted image types are PNG, JPEG, WebP, and GIF; raw image data is limited to 4 MiB. SVG is not accepted. Give each image a useful caption that explains what it shows and how it relates to the assignment.

Images are separate immutable versions and begin pending the owner's review. You may read an image only through the authenticated, topic-scoped artifact operation `topic_artifact_get`; it returns the image together with its structured metadata. Never copy artifact bytes to an unrelated project, public location, or unscoped link.

The owner decides whether to approve or reject each image version. Do not call `topic_artifact_review` or describe an image as approved unless the owner has done so. If the owner requests changes, upload a new image version and leave the earlier review history intact.

## Report the run result

Before reporting, call `runs_get` with the `run_id` from the T3 task message. Check that the attempt and subject revision still match the assigned run. Use the current contract's expected-version and subject-revision fields; do not substitute ticket IDs, ticket criteria, or ticket evidence for topic data.

Call `runs_report_result` with the run identity and a fresh request identity, following the tool schema and the allowed outcome values. Write a readable, evidence-based summary that says what you investigated or changed, the result for every requested plan section or task, the sources and checks you used, any files changed, and remaining questions or risks. Attach only artifacts that support the result. Do not claim a check passed unless you ran it and observed the result.

A reported result is the agent's account, not human approval. The owner reviews the report, plan changes, and images, then decides whether to revise the assignment, approve plan items, or start another run.

## Existing ticket assignments

If the T3 task message explicitly assigns a legacy project ticket rather than a topic, follow the ticket-specific identifiers and current MCP contract. Call `task_handoff_get` for its `task_id`, read its description and success criteria, and report through `runs_report_result` with the ticket revision and criterion IDs supported by your evidence. Do not turn a ticket run into topic work or use ticket operations for a topic run.
