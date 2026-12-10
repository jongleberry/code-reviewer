# Review scope

## Irreversible actions

Code Reviewer is an internal tool run by one owner. A change that permanently deletes or archives the tool's own data (archiving entries, dropping a table, deleting state) is acceptable when the pull request description states it as a trade-off: what is lost, why that is acceptable, and how an operator stops or limits it. Do not raise an `irreversible` hold for such a change. When the description does not state the trade-off, ask the author to state it; do not hold the review for it.
