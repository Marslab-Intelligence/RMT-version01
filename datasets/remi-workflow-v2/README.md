# Remi workflow training and application integration

## Application behavior

Ask Remi, the floating drawer and the CEO chat show an **Upload file** button. File review covers Excel, CSV, TSV, JSON, text, DOCX and text-based PDF. Remi reports the detected document type, table row count and recognized fields. Ask “Summarize this file” or “Did you save this file?” in the same chat to revisit the review or receipt. Workspace and department admins can open the renewal import preview and approve it. Other roles see a read-only review.

Remi can run up to four supported reports in a turn. It uses the account’s live workspace permissions for each read. Supported reports include renewals due, renewal risk, unpaid invoices, expired renewals, anomalies and selected executive reports. It can also find open renewals that are both high or critical risk and have an unpaid sent invoice on the same renewal. A combined reporting request with an unrecognized action asks for clarification on that part. Existing approvals still apply to operational changes.

Try “Show renewals due this week and unpaid invoices, then export the combined report as Excel.” The workbook contains both summaries and the detail rows returned by each report. The same example is available through `/combined`. File review currently reports what the parser recognizes. General document question answering, OCR and arbitrary multi-step actions are outside this release.

## Training

The first Qwen3-0.6B LoRA continuation processed all 180 training examples from the [first dataset](../remi-workflow-v1). The second continuation processed all 426 examples in the expanded corpus, which includes the first set and 246 added examples. Both ran for one epoch locally. The expanded set includes ordered report requests, export instructions, approval and receipt checks, clarification and 30 multi-turn conversations. The runner uses the model chat template and masks tokens outside the final assistant answer. Training and evaluation used synthetic prompts and no workspace database or tool calls.

| Independent evaluation | Starting adapter | Candidate |
| --- | ---: | ---: |
| First round, exact ordered plans | 0/12 | 4/12 |
| Second round, exact ordered plans on fresh prompts | 4/12 | 10/12 |
| Second round, valid JSON on the same fresh prompts | 12/12 | 12/12 |

The second candidate omitted an Excel step in one case and chose the wrong plan for a request that needed clarification in another. The 12-case evaluation does not measure production performance. The checkpoint stays offline. The application uses a bounded report planner and the existing live model for its ordinary chat path. Production training remains pending under the decision to keep serving online.

[Training configuration](config.json) · [Dataset preparation](../../scripts/prepare-remi-workflow-sft.py) · [Training runner](../../scripts/train-remi-local-full.py) · [Evaluation runner](../../scripts/evaluate-remi-workflow.py) · [Final run manifest](../../ml/checkpoints/remi-workflow-v2-local/run-manifest.json) · [Independent results](../../ml/checkpoints/remi-workflow-v2-local/independent-evaluation.json)

## Verification

The application build and all 439 tests passed. Chromium verification on a disposable database covered mobile team-member upload, CEO read-only review, attachment follow-ups, admin import preview, the renewal-risk and invoice overlap report, and a downloaded workbook containing both requested reports. The application changes have yet to be deployed.

## Repeat the local runs

Use the repository Python environment with CUDA-enabled PyTorch, PEFT and Transformers, and the starting adapter named in the configuration.

```bash
python scripts/prepare-remi-workflow-sft.py
python scripts/train-remi-local-full.py --config datasets/remi-workflow-v1/config.json \
  --dataset datasets/remi-workflow-v1 --output ml/checkpoints/remi-workflow-v1-reproduction
python scripts/evaluate-remi-workflow.py --run ml/checkpoints/remi-workflow-v1-reproduction
python scripts/prepare-remi-workflow-sft.py --expanded
python scripts/train-remi-local-full.py --config datasets/remi-workflow-v2/config.json \
  --adapter ml/checkpoints/remi-workflow-v1-reproduction/adapter \
  --dataset datasets/remi-workflow-v2 --output ml/checkpoints/remi-workflow-v2-reproduction
python scripts/evaluate-remi-workflow.py --dataset datasets/remi-workflow-v2 \
  --run ml/checkpoints/remi-workflow-v2-reproduction
```
