#!/usr/bin/env python3
"""Require complete browser evidence for every active QA scenario."""

import argparse
import json
import re
import sys
from pathlib import Path


ACCEPTANCE_ID = re.compile(r"A\d{2,}\Z")
SCENARIO_ID = re.compile(r"E\d{2,}\Z")


def read_json(path: Path) -> dict:
    try:
        value = json.loads(path.read_text())
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"Could not read valid JSON from {path}: {error}") from error
    if not isinstance(value, dict):
        raise ValueError(f"Expected a JSON object in {path}.")
    return value


def text(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def load_scenarios(path: Path) -> tuple[str, dict[str, dict]]:
    catalog = read_json(path)
    if catalog.get("status") != "active" or catalog.get("runtime_runner") != "playwright":
        raise ValueError("The scenario catalog must be active and use the Playwright runner.")
    version = catalog.get("format")
    scenarios = catalog.get("scenarios")
    if not text(version) or not isinstance(scenarios, list):
        raise ValueError("The active scenario catalog needs a format and a scenario list.")

    active: dict[str, dict] = {}
    for scenario in scenarios:
        if not isinstance(scenario, dict):
            raise ValueError("The scenario catalog contains a malformed scenario entry.")
        if scenario.get("status", "active") != "active":
            continue
        scenario_id = scenario.get("id")
        acceptance_ids = scenario.get("acceptance_ids")
        if not isinstance(scenario_id, str) or not SCENARIO_ID.fullmatch(scenario_id):
            raise ValueError("An active scenario has an invalid ID.")
        if scenario_id in active:
            raise ValueError(f"Scenario {scenario_id} occurs more than once in the catalog.")
        if not text(scenario.get("name")) or not isinstance(acceptance_ids, list) or not acceptance_ids:
            raise ValueError(f"Active scenario {scenario_id} needs a name and acceptance IDs.")
        if any(not isinstance(item, str) or not ACCEPTANCE_ID.fullmatch(item) for item in acceptance_ids):
            raise ValueError(f"Active scenario {scenario_id} contains an invalid acceptance ID.")
        if len(set(acceptance_ids)) != len(acceptance_ids):
            raise ValueError(f"Active scenario {scenario_id} repeats an acceptance ID.")
        active[scenario_id] = scenario

    if not active:
        raise ValueError("The active scenario catalog contains no browser scenarios.")
    return version, active


def validate_report(path: Path, catalog_version: str, commit: str, image: str) -> list[dict]:
    report = read_json(path)
    if report.get("format") != "falkenwarte.acceptance-evidence.v1":
        raise ValueError(f"{path} has an unsupported acceptance evidence format.")
    if report.get("overall_status") != "passed":
        raise ValueError(f"{path} does not report a passed browser run.")
    if report.get("fixture_version") != catalog_version:
        raise ValueError(f"{path} was not produced from the current scenario catalog.")
    if report.get("commit") != commit or report.get("image") != image:
        raise ValueError(f"{path} does not match the expected commit and image.")
    if report.get("browser") != "chromium":
        raise ValueError(f"{path} does not identify the Chromium browser run.")

    cases = report.get("cases")
    if not isinstance(cases, list) or not cases:
        raise ValueError(f"{path} contains no browser evidence cases.")
    for case in cases:
        if not isinstance(case, dict) or not ACCEPTANCE_ID.fullmatch(str(case.get("acceptance_id", ""))):
            raise ValueError(f"{path} contains a case without a valid acceptance ID.")
        observed = case.get("observed_outcome")
        if (
            case.get("status") != "passed"
            or case.get("coverage") != "complete"
            or not text(case.get("title"))
            or not text(case.get("expected_outcome"))
            or not isinstance(observed, list)
            or not observed
            or any(not text(item) for item in observed)
        ):
            raise ValueError(
                f"{path} has incomplete evidence for {case['acceptance_id']}: "
                "a passed case needs a title, expectation, observation, and complete coverage."
            )
    return cases


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("catalog", type=Path)
    parser.add_argument("report", type=Path, help="The main browser acceptance report.")
    parser.add_argument(
        "--supplemental-report",
        type=Path,
        action="append",
        default=[],
        help="Additional browser reports that contribute acceptance evidence.",
    )
    parser.add_argument("--commit", required=True)
    parser.add_argument("--image", required=True)
    args = parser.parse_args()

    if not text(args.commit) or not text(args.image):
        parser.error("--commit and --image must not be empty.")

    try:
        catalog_version, scenarios = load_scenarios(args.catalog)
        reports = [args.report, *args.supplemental_report]
        cases_by_report = [
            validate_report(path, catalog_version, args.commit, args.image)
            for path in reports
        ]
        evidence_ids = {
            case["acceptance_id"]
            for cases in cases_by_report
            for case in cases
        }
        missing = []
        for scenario_id, scenario in scenarios.items():
            absent = [item for item in scenario["acceptance_ids"] if item not in evidence_ids]
            if absent:
                missing.append(f"{scenario_id} ({scenario['name']}): {', '.join(absent)}")
        if missing:
            raise ValueError("Missing complete acceptance evidence for active scenarios: " + "; ".join(missing))
    except ValueError as error:
        print(f"E2E evidence check failed: {error}", file=sys.stderr)
        return 1

    scenario_count = len(scenarios)
    acceptance_count = len({item for scenario in scenarios.values() for item in scenario["acceptance_ids"]})
    report_count = len(reports)
    print(
        f"Verified complete Chromium evidence for {scenario_count} active scenarios, "
        f"{acceptance_count} acceptance IDs, and {report_count} reports."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
