---
name: falkenwarte
description: Use the Falkenwarte MCP tools to capture an idea, research a task, propose a plan or carry out an explicitly assigned task or subtree.
---

# Work with Falkenwarte

Use the Falkenwarte MCP server in the project workspace selected by T3. The owner chooses the role, approves the scope and starts each run.

## Read the assignment

Read `topics_get` with the `topic_id` from the run. Record the run ID, attempt number, frozen `subject_revision`, selected `node_id` and instruction. Read `plan.self` and `plan.nodes`, the selected feedback round, analysis sections and attachment metadata. Every task has a stable ID and can have children. `parent_id` describes membership. `depends_on` lists prerequisites. `blocked_by` includes inherited, unfinished prerequisites.

## Research or capture

When asked to save a thought, use `topics_capture` with its title, description and the requested project. Capture-only credentials can submit to the personal inbox without reading it. Use `topics_list` to find tasks in an authorized project.

For an analysis assignment, follow the type's instructions and research the requested questions. Cite the relevant file, section or source URL and the date when it matters. Store the results under the configured analysis keys with `topics_update`. Use `topic_plan_add` to propose tasks under a parent. Only split work when the pieces have independently checkable outcomes. Add real prerequisites with `topic_plan_update`. Keep the human's existing work and stay within the assigned scope.

Use `topic_feedback_add` for open questions or a response to a specific round of feedback. Attach mockups and other requested images with `topic_artifact_upload`. Send PNG, JPEG, WebP or GIF, the matching MIME type, base64 data and a caption describing what the owner should inspect. Each image is limited to 4 MiB. Use `topic_artifact_get` to read a submitted version.

## Carry out approved work

For implementation, start with an approved leaf inside the assigned branch whose `blocked_by` list is empty. Read its current version and use `topic_plan_update` to set `progress` to `in_progress`. Make and verify the requested change. Mark the leaf `done` when the result meets the assignment. For a branch, refresh the tree and repeat in prerequisite order. Parent progress is calculated from children. Leave incomplete leaves open or in progress and report the blocker. Plan approvals and new T3 runs belong to the owner.

Use the resource version as `expected_version` and the selected task's `content_version` as `expected_content_version` for a plan edit. Supply a fresh `client_request_id` for each new mutation. If another participant has changed the task, reload it and reconcile the edit with their work before submitting it again.

## Report a result

Read `runs_get` and submit `runs_report_result` for the assigned attempt using the frozen `subject_revision`. Include a stable `report_id` for retries. In the summary name the actual outcome, changed files or outputs and the checks you ran with their results. Use short paragraphs or a short list. Record remaining questions and any failed checks explicitly. Upload images separately and reference their captions or IDs. Register source or delivery URLs through the link tools when available.

Use only the access provided by the project and MCP token. If a permission or project binding is missing, identify it in the report. Keep token values and credentials out of task text, images and reports.
