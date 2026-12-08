"""Export QuizBowl review dates and note IDs from a local Anki collection."""

import argparse
from contextlib import closing
from datetime import UTC, datetime
import json
from pathlib import Path
import re
import sqlite3


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("collection", type=Path, help="Your Anki collection.anki2 file")
    parser.add_argument("output", type=Path, help="A new JSON file for review import")
    parser.add_argument("--since", help="Earliest review date (YYYY-MM-DD, UTC)")
    args = parser.parse_args()
    since = datetime.fromisoformat(args.since).replace(tzinfo=UTC) if args.since else None
    minimum = int(since.timestamp() * 1000) if since else 0
    with closing(sqlite3.connect(args.collection.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        rows = db.execute(
            """SELECT notes.guid, revlog.id FROM revlog
            JOIN cards ON cards.id = revlog.cid JOIN notes ON notes.id = cards.nid
            WHERE substr(notes.guid, 1, 4) = 'qb1-' AND revlog.id >= ? AND revlog.ease BETWEEN 1 AND 4
            ORDER BY revlog.id""",
            (minimum,),
        )
        reviews = [
            {"noteId": guid, "reviewedAt": timestamp}
            for guid, timestamp in rows
            if re.fullmatch(r"qb1-[0-9a-f]{64}", guid)
        ]
    with args.output.open("x", encoding="utf-8") as output:
        json.dump({"format": "quizbowl-anki-reviews-v1", "reviews": reviews}, output, separators=(",", ":"))


if __name__ == "__main__":
    main()
