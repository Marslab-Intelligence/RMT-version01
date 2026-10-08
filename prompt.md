# Ralph Loop Agent Instructions

1. Read the next pending task from `PRD.md` that is not marked complete in `progress.txt`.
2. Implement and execute the required changes or checks for that single task.
3. Validate your work by running builds (`npm run build`) or tests (`npm test`).
4. Append your progress to `progress.txt` with timestamp and summary.
5. Do NOT modify `PRD.md` (it is the read-only specification).
6. Before finishing the loop, run `coderabbit review --agent` to ensure clean code quality.
