# Remi everyday RMT and renewal training v1

| Split | Conversations | Tool traces |
| --- | ---: | ---: |
| Train | 370 | 30 |
| Validation | 80 | 6 |
| Held-out test | 98 | 8 |

This corpus teaches normal chat answers, application guidance and renewal reasoning. Application instructions draw from the repository’s RMT manual. Scenarios use synthetic figures, dates, workspaces and invoices. The tool traces come from the earlier verified registry capture against synthetic fixtures.

- **Daily work** includes concise updates, summaries, English and Hinglish questions, customer drafts, and handoffs.
- **RMT guidance** includes creating and updating renewals, CSV import/export, quote review, reminders, delivery logs, recovery, invoice matching, finance sync, and role visibility.
- **Renewal reasoning** includes date windows, risk tiers and values, invoice balances, license gaps, corrections, permissions, and the distinction between a planned action and a verified outcome.

The builder computes numerical and date targets from reproducible fixtures. It validates unique latest prompts across splits and checks that the manual section IDs exist. Some scenarios share task templates with different values across splits. The held-out split also has 30 independently authored application, everyday and grounding cases plus the eight existing registry regression cases. The [manifest](manifest.json) records counts and SHA-256 digests.

```sh
python3 scripts/prepare-remi-rmt-sft.py \
  --registry-replay ml/remi-sft-20261204/verified-tool-contract-v3
```

The Qwen3.6 tokenizer audit on the pinned DGX template accepted every row at a 1,280-token limit. The maximum lengths were 960 for train, 1,096 for validation, and 1,097 for test. Historical correction turns are masked and recorded in the audit.

For a small local check, the local trainer continues from the existing Qwen3-0.6B Remi adapter and saves a separate candidate. It trains on answer tokens only, excludes tool traces because this checkpoint uses a different tool template, and records before-and-after losses and grounded generation probes. The production Qwen3.6 adapter requires its own training and evaluation.

```sh
.venv/bin/python scripts/train-remi-local-rmt.py --steps 96 \
  --output ml/checkpoints/remi-rmt-v1-local-next
```

## Local pilot result

The 7 December 2026 run used 96 training conversations with one optimisation step per conversation. On the same evaluation examples before and after training, answer-token loss dropped from 3.77 to 1.74 on 20 validation examples and from 2.51 to 1.16 on 25 held-out examples.

On five generated-answer spot checks, the candidate calculated the invoice balance correctly but still added an out-of-window renewal, misstated the remaining tasks, gave an incomplete receipt answer, and missed the exact route to the quotation preview. The tested application build answers that preview question from the RMT manual. The candidate stays outside production.

[Run manifest](../../ml/checkpoints/remi-rmt-v1-local/run-manifest.json) · [Baseline replies](../../ml/checkpoints/remi-rmt-v1-local/baseline-probes.json) · [Candidate replies](../../ml/checkpoints/remi-rmt-v1-local/candidate-probes.json)

[Shared workflow guidance](../../server/services/nlq/rmtWorkflows.json) · [Production training runbook](../../docs/remi-qwen-sft-runbook.md)
