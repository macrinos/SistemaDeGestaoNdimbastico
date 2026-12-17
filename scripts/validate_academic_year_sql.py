#!/usr/bin/env python3
"""Offline SQL validation for the academic-year migration set.

This validates PostgreSQL grammar and high-risk schema invariants without
connecting to Supabase or any persistent database.
"""
from pathlib import Path
import sys
from pglast import parse_sql
import re

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = sorted((ROOT / "supabase" / "migrations").glob("*.sql"))
TESTS = sorted((ROOT / "supabase" / "tests").glob("*.sql"))

def fail(message: str) -> None:
    print(f"FAIL: {message}")
    raise SystemExit(1)

def main() -> None:
    if not MIGRATIONS:
        fail("No migration files found.")
    errors = []
    for path in [*MIGRATIONS, *TESTS]:
        source = path.read_text(encoding="utf-8")
        try:
            parse_sql(source)
        except Exception as exc:  # parser includes line/column in its message
            errors.append(f"{path.relative_to(ROOT)}: {exc}")
    if errors:
        for error in errors:
            print(error)
        fail(f"{len(errors)} SQL file(s) failed PostgreSQL grammar parsing.")

    core = (ROOT / "supabase/migrations/20261213200000_academic_history_core.sql").read_text(encoding="utf-8")
    operational = (ROOT / "supabase/migrations/20261217100000_operational_year_import.sql").read_text(encoding="utf-8")
    reopen = (ROOT / "supabase/migrations/20261214250000_reopen_academic_year_closure.sql").read_text(encoding="utf-8")
    manual = (ROOT / "supabase/migrations/20261215195000_manual_academic_history_term_edits.sql").read_text(encoding="utf-8")

    core_compact = re.sub(r"\s+", "", core.lower())
    operational_compact = re.sub(r"\s+", "", operational.lower())
    checks = {
        "stable academic identity table": "academic_history_students" in core,
        "annual identity link uniqueness": "academic_history_student_links" in core and "academic_history_student_links_current_unique" in core_compact and "current_student_id,current_school_year" in core_compact,
        "annual enrollment uniqueness": "academic_history_enrollments" in core and "academic_history_enrollments_student_class_year_unique" in core_compact and "academic_student_id,class_code,school_year" in core_compact,
        "operational import remains transactional RPC": "sge_commit_operational_year_import" in operational_compact,
        "operational import has rollback RPC": "sge_rollback_operational_year_import" in operational_compact,
        "remote-year reopen guard is explicitly present for review": "v_active_year" in reopen and "reopen_academic_year_closure" in reopen,
        "manual term edits remain server-side": "save_manual_academic_history_term" in manual,
    }
    for label, passed in checks.items():
        print(f"{'PASS' if passed else 'FAIL'}: {label}")
    if not all(checks.values()):
        fail("One or more academic-year structural invariants are missing.")

    print(f"PASS: PostgreSQL grammar parsed {len(MIGRATIONS)} migrations and {len(TESTS)} SQL regression tests.")
    print("NOTE: This is a syntax/structure gate, not a live PostgreSQL integration test.")

if __name__ == "__main__":
    main()
