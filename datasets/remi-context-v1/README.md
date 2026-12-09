# Remi contextual requests v1

This dataset teaches Remi to decide what the user wants done and which prior reply supplies the inputs. It contains 97 synthetic conversations. The training split has 56 examples, validation has 17, and the held-out test has 24. Each split covers 10 actions. Held-out prompts and prior reply content differ from the training split. The splits intentionally cover the same categories of work.

The examples include abbreviated requests, misspellings, Hinglish, earlier replies, competing references, follow-up revisions, requests for fresh data, comparisons, arithmetic, summaries, drafting and approval. They also include closely related questions that call for explanation or clarification, such as asking how to sort in Excel or requesting a file without supplying any content.

| Latest user message | Relevant context | Expected decision |
| --- | --- | --- |
| `give in in excel format` | Remi just showed the daily snapshot | Export the saved figures to XLSX |
| `give in excel format` | A new chat | Ask which report or data belongs in the file |
| `second report in .xlsx please` | September and October reports, then unrelated notes | Export the October report |
| `not the old figures, check the latest` | Yesterday’s snapshot | Retrieve today’s figures |
| `send this to Finance as PDF` | A saved workbook | Prepare a PDF and require approval before delivery |

## Format and use

Each JSONL row contains a stable `id`, a scenario `family`, a `messages` array and `masked_assistant_indices`. Earlier assistant replies provide context under source IDs such as `[daily]`. Only the final assistant turn carries a supervised target. That turn is a JSON decision with an action, the cited source IDs and a concise instruction or clarification. An export decision also specifies a format. The fixtures describe available capabilities and permissions. These decisions are labels for what to do next, and any resulting tool action still needs to run through the application's handlers and permission checks.

Run the structural and deterministic chat checks from the repository root.

```sh
node scripts/validate-remi-context-dataset.mjs
```

The validator checks the split inventory, prompt uniqueness, distinct historical replies across splits, assistant masks, valid source references and the tagged chat-routing expectations. A `null` runtime expectation means the export matcher should leave the prompt to its ordinary handling. A row without a runtime expectation is a decision example for offline model evaluation.

Use `train.jsonl` and `validation.jsonl` with the existing Qwen training workflow and keep `test.jsonl` held out. The trainer’s tokenizer audit can also inspect the held-out rows via its `--tool-eval` input. A model evaluation should check the chosen action, requested format, source reference, filters and approval decision. The structural validator produces no model-quality score. This revision has not been run through the pinned Qwen tokenizer or used for model training.

[Qwen training runbook](../../docs/remi-qwen-sft-runbook.md)
